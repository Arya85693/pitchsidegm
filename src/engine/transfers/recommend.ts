/**
 * The chief scout's recommendations: where the squad needs a signing and whom to sign.
 *
 * The squad is read unit by unit (keepers, centre-backs, full-backs, central midfield, attacking
 * midfield, wingers, strikers) against the formation the manager uses:
 *   - depth: fit senior players for each place in the team, with cover;
 *   - quality: how far the weakest starter in the unit sits below the rest of the team, judged
 *     against what is normal for that unit across every club;
 *   - how the team is playing: goals conceded or scored against the rest of the league, and
 *     starters whose match ratings this season are well below the team's;
 *   - what is coming: starters ageing, out of contract this season or wanting to leave.
 * For each need it lists players who would improve the unit and whom the club can afford: the
 * selling club's asking price within the transfer budget, the player's wage demand within the
 * wage budget, nobody the rules or the player himself would block. It only reads the world.
 */
import { FORMATIONS } from "../match/formations";
import { weeklyWageBill } from "../finance";
import { ageOn, ratingInPosition } from "../ratings";
import { leagueTable } from "../season";
import type { Club, Player, Position } from "../types";
import type { GameWorld } from "../world";
import { negotiationTerms, seasonEndYear, termsCache, windowStatus } from "./market";

export const RECOMMEND_TUNING = {
  /** Injured players out this many days or more don't count as cover. */
  longInjuryDays: 42,
  /** Starters' league ratings this far below the team's (with enough matches) are out of form. */
  formGap: 0.4,
  formApps: 5,
  /** Ages from which a starter needs a successor (keepers later). */
  successionAge: 31,
  successionAgeGK: 34,
  /** League rank in the worst share of the table for goals conceded or scored. */
  weakThird: 0.6,
  /** Scores: a need is shown from `minScore`, urgent from `urgentScore`. */
  minScore: 0.9,
  urgentScore: 2.2,
  maxNeeds: 4,
  maxTargets: 4,
  /** Candidates checked in full (asking price, wages, the rules) per need. */
  shortlist: 25,
  maxAge: 33,
} as const;

export type Unit = "GK" | "CB" | "FB" | "CM" | "AM" | "W" | "ST";

export const UNIT_POSITIONS: Record<Unit, Position[]> = {
  GK: ["GK"],
  CB: ["CB"],
  FB: ["RB", "LB", "RWB", "LWB"],
  CM: ["DM", "CM"],
  AM: ["AM"],
  W: ["RW", "LW", "RM", "LM"],
  ST: ["ST"],
};

export const UNIT_NAME: Record<Unit, string> = {
  GK: "Goalkeeper", CB: "Centre-back", FB: "Full-back", CM: "Central midfield",
  AM: "Attacking midfield", W: "Winger", ST: "Striker",
};

const UNITS = Object.keys(UNIT_POSITIONS) as Unit[];
const UNIT_OF = Object.fromEntries(UNITS.flatMap((u) => UNIT_POSITIONS[u].map((p) => [p, u]))) as Record<Position, Unit>;
const DEFENSIVE: Unit[] = ["GK", "CB", "FB", "CM"];
const ATTACKING: Unit[] = ["AM", "W", "ST"];

export interface Target {
  playerId: string;
  /** His rating in the unit's best position for him. */
  rating: number;
  age: number;
  asking: number;
  wage: number;
  /** One line on why he fits. */
  why: string;
}

export interface Need {
  unit: Unit;
  urgency: 1 | 2 | 3;
  title: string;
  /** The reasons, most important first. */
  reasons: string[];
  /** Rating a signing should reach to help. */
  target: number;
  targets: Target[];
  /** When nobody fits the budget: the cheapest player who would help, for context. */
  outOfReach?: { playerId: string; asking: number; wage: number };
}

/** A need while it is being worked out: its score, and whether it is for a young successor. */
interface Draft extends Need {
  score: number;
  youngOnly: boolean;
}

export interface Recommendations {
  needs: Need[];
  budget: { fee: number; wageRoom: number };
  window: { open: boolean; label: string };
}

/** A player's rating in the best position of a unit that he plays. */
function unitRating(p: Player, unit: Unit, any = false): number {
  let best = 0;
  for (const pos of UNIT_POSITIONS[unit]) {
    if (!any && !p.positions.includes(pos)) continue;
    best = Math.max(best, ratingInPosition(p, pos));
  }
  return best;
}

function startersPerUnit(club: Club): Record<Unit, number> {
  const out = Object.fromEntries(UNITS.map((u) => [u, 0])) as Record<Unit, number>;
  for (const slot of FORMATIONS[club.tactics.formation] ?? FORMATIONS["4-3-3"]) out[UNIT_OF[slot.pos]] += 1;
  return out;
}

interface UnitShape {
  starters: number;
  /** Fit players for the unit, best first: primary position counts 1, a secondary one 0.5. */
  ranked: { p: Player; rating: number; primary: boolean }[];
  depth: number;
  weakest: number;
}

interface Shape {
  level: number;
  units: Record<Unit, UnitShape>;
}

function shapeOf(world: GameWorld, club: Club, squad: Player[]): Shape {
  const t = RECOMMEND_TUNING;
  const per = startersPerUnit(club);
  const date = world.meta.date;
  const out = (p: Player) => !!p.injury && (Date.parse(p.injury.until) - Date.parse(date)) / 86_400_000 >= t.longInjuryDays;
  const units = {} as Record<Unit, UnitShape>;
  const xi: number[] = [];
  for (const u of UNITS) {
    const ranked = squad
      .filter((p) => !out(p) && p.positions.some((pos) => UNIT_OF[pos] === u))
      .map((p) => ({ p, rating: unitRating(p, u), primary: UNIT_OF[p.positions[0]] === u }))
      .sort((a, b) => b.rating - a.rating);
    const depth = ranked.reduce((n, r) => n + (r.primary ? 1 : 0.5), 0);
    const n = per[u];
    const weakest = n ? ranked[n - 1]?.rating ?? 40 : 0;
    for (let i = 0; i < n; i++) xi.push(ranked[i]?.rating ?? 40);
    units[u] = { starters: n, ranked, depth, weakest };
  }
  const level = xi.length ? xi.reduce((a, b) => a + b, 0) / xi.length : 60;
  return { level, units };
}

type Norms = Record<Unit, { mean: number; sd: number }>;
const normsCache = new WeakMap<GameWorld, { date: string; norms: Norms }>();

/** How far each unit's weakest starter usually sits below the team, and how much that varies
 *  (worked out once a day). */
function unitNorms(world: GameWorld): Norms {
  const hit = normsCache.get(world);
  if (hit && hit.date === world.meta.date) return hit.norms;
  const norms = computeNorms(world);
  normsCache.set(world, { date: world.meta.date, norms });
  return norms;
}

function computeNorms(world: GameWorld): Norms {
  const byClub = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId) continue;
    let s = byClub.get(p.clubId);
    if (!s) byClub.set(p.clubId, (s = []));
    s.push(p);
  }
  const gaps = Object.fromEntries(UNITS.map((u) => [u, [] as number[]])) as Record<Unit, number[]>;
  for (const club of Object.values(world.clubs)) {
    const squad = byClub.get(club.id);
    if (!squad || squad.length < 15) continue;
    const s = shapeOf(world, club, squad);
    for (const u of UNITS) if (s.units[u].starters) gaps[u].push(s.level - s.units[u].weakest);
  }
  const out = {} as Record<Unit, { mean: number; sd: number }>;
  for (const u of UNITS) {
    const g = gaps[u];
    const mean = g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0;
    const sd = g.length ? Math.sqrt(g.reduce((n, x) => n + (x - mean) ** 2, 0) / g.length) : 3;
    out[u] = { mean, sd: Math.max(1.5, sd) };
  }
  return out;
}

const surname = (p: Player) => p.name.split(" ").slice(-1)[0] || p.name;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** Average league match rating this season, with the number of matches. */
function form(p: Player, season: string, leagueId: string): { avg: number; apps: number } {
  const s = p.stats.find((x) => x.season === season && x.competitionId === leagueId);
  return s && s.apps ? { avg: s.ratingSum / s.apps, apps: s.apps } : { avg: 0, apps: 0 };
}

/** The chief scout's needs and targets for a club (the user's, by default). */
export function recommendSignings(world: GameWorld, clubId = world.meta.userClubId): Recommendations {
  const t = RECOMMEND_TUNING;
  const club = world.clubs[clubId];
  const date = world.meta.date;
  const season = world.meta.season;
  const squad = Object.values(world.players).filter((p) => !p.retired && p.clubId === clubId);
  const shape = shapeOf(world, club, squad);
  const norms = unitNorms(world);
  const endYear = seasonEndYear(world);
  const bill = weeklyWageBill(world, clubId);
  const budget = { fee: Math.max(0, club.finances.transferBudget), wageRoom: Math.max(0, Math.round(club.finances.wageBudget * 1.02 - bill)) };

  // How the team is playing: goals against and for, ranked within the league.
  const table = leagueTable(world, club.leagueId);
  const row = table.find((r) => r.clubId === clubId);
  const playedEnough = !!row && row.played >= 5;
  const rank = (key: "goalsFor" | "goalsAgainst", better: (a: number, b: number) => number) =>
    [...table].sort((a, b) => better(a[key] / Math.max(1, a.played), b[key] / Math.max(1, b.played))).findIndex((r) => r.clubId === clubId) + 1;
  const concededRank = playedEnough ? rank("goalsAgainst", (a, b) => a - b) : 0;
  const scoredRank = playedEnough ? rank("goalsFor", (a, b) => b - a) : 0;
  const weakDefence = playedEnough && concededRank > table.length * t.weakThird;
  const weakAttack = playedEnough && scoredRank > table.length * t.weakThird;

  // Starters' form against the team's.
  const starterForm = squad.filter((p) => p.positions[0] !== "GK").map((p) => ({ p, ...form(p, season, club.leagueId) })).filter((x) => x.apps >= t.formApps);
  const teamForm = starterForm.length ? starterForm.reduce((n, x) => n + x.avg, 0) / starterForm.length : 0;

  const needs: Draft[] = [];
  for (const u of UNITS) {
    const unit = shape.units[u];
    if (!unit.starters) continue;
    const reasons: { text: string; weight: number }[] = [];
    const starters = unit.ranked.slice(0, unit.starters);

    // Depth.
    const wanted = u === "GK" ? 3 : unit.starters + Math.max(1, Math.round(unit.starters * 0.8));
    const short = Math.max(0, wanted - unit.depth);
    if (short >= 1) {
      const fit = Math.floor(unit.depth);
      const places = `${unit.starters} ${unit.starters === 1 ? "place" : "places"}`;
      const hurt = squad.filter((p) => UNIT_OF[p.positions[0]] === u && !unit.ranked.some((r) => r.p.id === p.id) && p.injury);
      const out = hurt.length ? ` ${hurt.map((p) => `${p.name} is out until ${p.injury!.until.slice(8, 10)}/${p.injury!.until.slice(5, 7)}`).join(", ")}.` : "";
      reasons.push({
        weight: 1.2 * short,
        text: fit === 0
          ? `No fit player for ${places} in the team.${out}`
          : fit < unit.starters
            ? `Only ${fit} fit ${fit === 1 ? "player" : "players"} for ${places} in the team.${out}`
            : `${fit} fit ${fit === 1 ? "player" : "players"} for ${places}: one injury and you are short.${out}`,
      });
    }

    // Quality against what is normal for the unit.
    const lag = (shape.level - unit.weakest - norms[u].mean) / norms[u].sd;
    if (lag > 0.6 && starters.length) {
      const weak = starters[starters.length - 1];
      reasons.push({ weight: lag, text: `${weak.p.name} (${Math.round(weak.rating)}) is ${Math.round(shape.level - weak.rating)} below the team's level, more than usual here.` });
    }

    // How the team is playing.
    if (weakDefence && DEFENSIVE.includes(u) && u !== "CM") {
      reasons.push({ weight: 0.8, text: `The team has conceded ${(row!.goalsAgainst / row!.played).toFixed(1)} a game, ${ordinal(concededRank)} in the league.` });
    }
    if (weakAttack && ATTACKING.includes(u)) {
      reasons.push({ weight: 0.8, text: `The team scores ${(row!.goalsFor / row!.played).toFixed(1)} a game, ${ordinal(scoredRank)} in the league.` });
    }
    // Keepers' match ratings run on their own scale, so only outfield form is compared.
    for (const s of u === "GK" ? [] : starters) {
      const f = starterForm.find((x) => x.p.id === s.p.id);
      if (f && teamForm && f.avg < teamForm - t.formGap) {
        reasons.push({ weight: 0.6, text: `${s.p.name} averages ${f.avg.toFixed(2)} this season against the team's ${teamForm.toFixed(2)}.` });
      }
    }

    // What is coming.
    for (const s of starters) {
      const age = ageOn(s.p.birthDate, date);
      const old = u === "GK" ? t.successionAgeGK : t.successionAge;
      if (age >= old) reasons.push({ weight: 0.5 + 0.15 * (age - old), text: `${s.p.name} is ${age}: time to plan his successor.` });
      if (s.p.contract.expires <= endYear && !s.p.loanFrom) reasons.push({ weight: 0.6, text: `${s.p.name}'s contract ends this summer.` });
      if (s.p.loanFrom) reasons.push({ weight: 0.4, text: `${s.p.name} is only here on loan.` });
      if (s.p.transferStatus === "requested" || s.p.transferStatus === "listed") {
        reasons.push({ weight: 0.7, text: s.p.transferStatus === "requested" ? `${s.p.name} has asked to leave.` : `${s.p.name} is on the transfer list.` });
      }
    }

    const score = reasons.reduce((n, r) => n + r.weight, 0);
    if (score < t.minScore) continue;
    reasons.sort((a, b) => b.weight - a.weight);
    // A body for depth, a better player for quality, a younger one for succession.
    const qualityNeed = lag > 0.6 || reasons.some((r) => r.text.includes("averages") || r.text.includes("conceded") || r.text.includes("scores"));
    // Cover: a squad player a few points below the starters (a backup keeper further below).
    const cover = Math.min(unit.weakest - (u === "GK" ? 8 : 4), shape.level - (u === "GK" ? 10 : 6));
    const target = Math.round(qualityNeed ? Math.max(unit.weakest + 3, shape.level - norms[u].mean) : cover);
    const youngOnly = !qualityNeed && short < 1;
    const urgency: Need["urgency"] = score >= t.urgentScore || unit.depth < unit.starters ? 3 : score >= 1.5 ? 2 : 1;
    const title = short >= 1 && !qualityNeed
      ? `${UNIT_NAME[u]}: more cover`
      : youngOnly ? `${UNIT_NAME[u]}: a successor` : `${UNIT_NAME[u]}: an upgrade`;
    needs.push({ unit: u, urgency, title, reasons: reasons.map((r) => r.text).slice(0, 3), target, targets: [], score, youngOnly });
  }
  needs.sort((a, b) => b.urgency - a.urgency || b.score - a.score);
  const chosen = needs.slice(0, t.maxNeeds);

  // Targets for each need.
  const pool = Object.values(world.players).filter((p) => !p.retired && p.clubId !== clubId && p.loanFrom !== clubId);
  const taken = new Set<string>();
  const cache = termsCache(world);
  /** How good a signing would be: what he adds, his growth, his age, and his cost against the budget. */
  const worth = (gain: number, age: number, room: number, fee: number, wage: number) =>
    gain * 1.5 + (age <= 23 ? Math.max(0, room) * 0.3 : 0) - (age >= 30 ? (age - 29) * 1.5 : 0)
    - (budget.fee ? (6 * Math.min(2, fee / budget.fee)) : fee > 0 ? 12 : 0)
    - (budget.wageRoom ? (3 * wage) / budget.wageRoom : 0);
  for (const need of chosen) {
    const youngOnly = need.youngOnly;
    const unit = shape.units[need.unit];
    const options = pool
      .filter((p) => UNIT_OF[p.positions[0]] === need.unit && !taken.has(p.id))
      .map((p) => ({ p, rating: unitRating(p, need.unit), age: ageOn(p.birthDate, date) }))
      .filter((o) => o.age <= t.maxAge && o.rating >= need.target - (youngOnly ? 6 : 0))
      .filter((o) => !youngOnly || (o.age <= 24 && o.p.potential >= (unit.ranked[0]?.rating ?? need.target) - 2))
      // Quick price check before the full one: the market value against the budget, and the
      // likeliest value for money first.
      .filter((o) => !o.p.clubId || o.p.value <= budget.fee * 1.6)
      .map((o) => ({ ...o, pre: worth(o.rating - unit.weakest, o.age, o.p.potential - o.rating, o.p.clubId ? o.p.value : 0, 0) }))
      .sort((a, b) => b.pre - a.pre)
      .slice(0, t.shortlist);
    const fits: (Target & { score: number })[] = [];
    let cheapest: Need["outOfReach"];
    for (const o of options) {
      const terms = negotiationTerms(world, o.p.id, clubId, cache);
      if (terms.blocked || terms.refuses) continue;
      const affordable = terms.asking <= budget.fee && terms.wage <= budget.wageRoom;
      if (!affordable) {
        if (!cheapest || terms.asking < cheapest.asking) cheapest = { playerId: o.p.id, asking: terms.asking, wage: terms.wage };
        continue;
      }
      const gain = o.rating - unit.weakest;
      const score = worth(gain, o.age, o.p.potential - o.rating, terms.asking, terms.wage);
      const weakest = unit.ranked[unit.starters - 1];
      const why = !weakest
        ? `Would go straight into the team at ${Math.round(o.rating)}.`
        : gain >= 1
        ? `Would start ahead of ${surname(weakest.p)} (${Math.round(o.rating)} against ${Math.round(unit.weakest)}).`
        : youngOnly
          ? `${o.age} with room to grow (potential about ${o.p.potential}).`
          : `Solid cover at ${Math.round(o.rating)}${o.p.clubId ? "" : ", a free agent"}.`;
      fits.push({ playerId: o.p.id, rating: Math.round(o.rating), age: o.age, asking: terms.asking, wage: terms.wage, why, score });
    }
    fits.sort((a, b) => b.score - a.score);
    need.targets = fits.slice(0, t.maxTargets).map(({ score: _s, ...x }) => x);
    for (const x of need.targets) taken.add(x.playerId);
    if (!need.targets.length && cheapest) need.outOfReach = cheapest;
  }

  return {
    needs: chosen.map(({ score: _s, youngOnly: _y, ...need }) => need),
    budget,
    window: windowStatus(date),
  };
}
