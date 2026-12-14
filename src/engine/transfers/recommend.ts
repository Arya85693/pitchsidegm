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
 * A young starter who is still improving isn't a weakness to replace: the scout backs him and
 * looks at the units around him instead (a young keeper behind a leaky defence needs better
 * defenders). Only once his progress stalls does he count against the unit.
 * For each need it lists players who would improve the unit and whom the club can afford: the
 * selling club's asking price within the transfer budget, the player's wage demand within the
 * wage budget, nobody the rules or the player himself would block. It always names someone:
 * players just over the budget (to sell first, or to wait for), and players not for sale now
 * whose contracts are running down. It only reads the world.
 */
import { FORMATIONS } from "../match/formations";
import { weeklyWageBill } from "../finance";
import { ageOn, ratingInPosition } from "../ratings";
import { COVER_NAME, DEPTH_TUNING, depthIssues } from "../depth";
import { injuryRecord } from "../injuries";
import { systemFit } from "../managers";
import { leagueTable } from "../season";
import type { Club, Player, Position } from "../types";
import type { GameWorld } from "../world";
import { negotiationTerms, seasonEndYear, termsCache, windowStatus } from "./market";
import { isExternalClub } from "../world";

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
  /** A starter this age or younger with this much growth left, still improving, is backed rather than replaced. */
  youngAge: 23,
  youngRoom: 3,
  /** A perfect fit with your tactics counts like this many rating points (managers.ts systemFit). */
  fitRating: 1.5,
  /** Nobody is suggested below this fit (OK or better: managers.ts fitLabel). */
  minFit: -0.15,
  /** Over-budget targets: asking price up to this multiple of the budget (or the budget plus `stretchPlus`), and how many to show. */
  stretchBudget: 4,
  stretchPlus: 25_000_000,
  maxStretch: 3,
  maxLater: 2,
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
  /** How well his attributes suit your tactics, -1 to 1 (the scout's estimate, without chemistry). */
  fit: number;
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
  /** Players who would help but cost more than the budget allows: sell first, or wait for. */
  stretch: Target[];
  /** Players who would help but aren't for sale now, with contracts running down. */
  later: Target[];
  /** Young starters in this unit the scout is backing. */
  backing?: string;
  /** A depth need (depth.ts): cover for a place, a closer backup, or an experienced head. */
  role?: "cover" | "backup" | "veteran";
  /** Only players who can play one of these positions. */
  positions?: Position[];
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
  /** Young starters the scout backs rather than replaces. */
  backing: string[];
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
    if (!squad || squad.length < 15 || isExternalClub(world, club.id)) continue;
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

/**
 * A young starter still improving: young, with room to grow, and not stalled (he gained at
 * least a point last summer; in a first season, his room to grow is enough).
 */
export function stillImproving(p: Player, age: number, rating: number): boolean {
  const t = RECOMMEND_TUNING;
  if (age > t.youngAge || p.potential < rating + t.youngRoom) return false;
  const h = p.history ?? [];
  if (h.length >= 2) return h[h.length - 1].overall - h[h.length - 2].overall >= 1;
  return true;
}

/** A young starter who has stopped improving. */
function stalled(p: Player, age: number, rating: number): boolean {
  return age <= RECOMMEND_TUNING.youngAge && !stillImproving(p, age, rating);
}

/** Blocks no wait will lift: the league's rules, Athletic's policy. */
function signingBlocked(reason: string): boolean {
  return /squad list|non-EU|quota|Basque|minors|under 18|transfer ban/i.test(reason);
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

  // Young starters still improving, by unit: backed, not replaced.
  const backed = new Map<Unit, Player>();
  for (const u of UNITS) {
    const unit = shape.units[u];
    const weak = unit.starters ? unit.ranked[unit.starters - 1] : undefined;
    if (weak && stillImproving(weak.p, ageOn(weak.p.birthDate, date), weak.rating)) backed.set(u, weak.p);
  }
  const backedKeeper = backed.get("GK");

  const needs: Draft[] = [];
  for (const u of UNITS) {
    const unit = shape.units[u];
    if (!unit.starters) continue;
    const reasons: { text: string; weight: number }[] = [];
    const starters = unit.ranked.slice(0, unit.starters);
    const young = backed.get(u);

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
    // A young starter still improving is backed: the gap is expected to close.
    const lag = young ? 0 : (shape.level - unit.weakest - norms[u].mean) / norms[u].sd;
    if (lag > 0.6 && starters.length) {
      const weak = starters[starters.length - 1];
      const age = ageOn(weak.p.birthDate, date);
      reasons.push({
        weight: lag,
        text: stalled(weak.p, age, weak.rating)
          ? `${weak.p.name} (${Math.round(weak.rating)}, ${age}) has stopped improving and is ${Math.round(shape.level - weak.rating)} below the team's level.`
          : `${weak.p.name} (${Math.round(weak.rating)}) is ${Math.round(shape.level - weak.rating)} below the team's level, more than usual here.`,
      });
    }

    // How the team is playing. Goals conceded behind a young keeper still learning point at the defence in front of him.
    if (weakDefence && DEFENSIVE.includes(u) && u !== "CM" && !(u === "GK" && young)) {
      const help = backedKeeper && u !== "GK" ? ` Better defenders would help ${surname(backedKeeper)} grow.` : "";
      reasons.push({ weight: 0.8 + (help ? 0.4 : 0), text: `The team has conceded ${(row!.goalsAgainst / row!.played).toFixed(1)} a game, ${ordinal(concededRank)} in the league.${help}` });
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
    const backing = young ? `${young.name} (${Math.round(unitRating(young, u))}, ${ageOn(young.birthDate, date)}) is still improving: back him rather than replace him.` : undefined;
    needs.push({ unit: u, urgency, title, reasons: reasons.map((r) => r.text).slice(0, 3), target, targets: [], stretch: [], later: [], backing, score, youngOnly });
  }
  // Depth, place by place (depth.ts): a position only one player can play, a backup far below
  // the starter (a 77 keeper with a 62 behind him), a young squad with no old heads.
  for (const issue of depthIssues(club, squad, date)) {
    const role = issue.kind === "experience" ? "veteran" as const : issue.kind;
    const place = issue.group ? COVER_NAME[issue.group] : "";
    const title = issue.kind === "cover" ? `Cover at ${place}` : issue.kind === "backup" ? `A closer backup at ${place}` : "Experience for the bench";
    const unit = (issue.unit ?? "CM") as Unit;
    const same = issue.unit ? needs.find((n) => n.unit === issue.unit && !n.role && n.title.endsWith("more cover")) : undefined;
    if (same) needs.splice(needs.indexOf(same), 1);
    needs.push({
      unit, urgency: issue.kind === "cover" ? 3 : issue.kind === "backup" ? 2 : 1, title,
      reasons: [issue.text, ...(same?.reasons ?? [])].slice(0, 3), target: issue.target,
      targets: [], stretch: [], later: [], score: issue.score + 1, youngOnly: false, role,
      ...(issue.positions.length ? { positions: issue.positions } : {}),
    });
  }
  needs.sort((a, b) => b.urgency - a.urgency || b.score - a.score);
  const chosen = needs.slice(0, t.maxNeeds);

  // Targets for each need.
  const pool = Object.values(world.players).filter((p) => !p.retired && p.clubId !== clubId && p.loanFrom !== clubId);
  const taken = new Set<string>();
  const cache = termsCache(world);
  const stretchMax = Math.max(budget.fee * t.stretchBudget, budget.fee + t.stretchPlus);
  /** How good a signing would be: what he adds, his growth, his age, and his cost against the budget. */
  const worth = (gain: number, age: number, room: number, fee: number, wage: number) =>
    gain * 1.5 + (age <= 23 ? Math.max(0, room) * 0.3 : 0) - (age >= 30 ? (age - 29) * 1.5 : 0)
    - (budget.fee ? (6 * Math.min(2, fee / budget.fee)) : fee > 0 ? 12 : 0)
    - (budget.wageRoom ? (3 * wage) / budget.wageRoom : 0);
  /** A bench player is bought for value, the way the best-run clubs fill a squad: enough rating
   *  for the role, as little fee and wage as possible; an old head's years count for him. */
  const benchWorth = (over: number, age: number, fee: number, wage: number) =>
    Math.min(over, 4) * 0.8 + (age >= 30 ? Math.min(4, age - 29) * 0.3 : 0)
    - (budget.fee ? (12 * Math.min(2, fee / budget.fee)) : fee > 0 ? 20 : 0)
    - (budget.wageRoom ? (6 * wage) / budget.wageRoom : 0);
  for (const need of chosen) {
    const youngOnly = need.youngOnly;
    const unit = shape.units[need.unit];
    const role = need.role;
    const rate = (p: Player) => need.positions
      ? Math.max(...need.positions.filter((x) => p.positions.includes(x)).map((x) => ratingInPosition(p, x)))
      : role === "veteran" ? ratingInPosition(p, p.positions[0]) : unitRating(p, need.unit);
    const options = pool
      .filter((p) => !taken.has(p.id) && (need.positions ? p.positions.some((x) => need.positions!.includes(x)) : role === "veteran" || UNIT_OF[p.positions[0]] === need.unit))
      .map((p) => ({ p, rating: rate(p), age: ageOn(p.birthDate, date) }))
      .filter((o) => (role === "veteran" ? o.age >= DEPTH_TUNING.veteranAge && o.age <= 35 : o.age <= t.maxAge) && o.rating >= need.target - (youngOnly ? 6 : role ? 2 : 0))
      .filter((o) => !youngOnly || (o.age <= 24 && o.p.potential >= (unit.ranked[0]?.rating ?? need.target) - 2))
      // Quick price check before the full one: the market value against the budget, and the
      // likeliest value for money first.
      .filter((o) => !o.p.clubId || o.p.value <= stretchMax)
      // Fit counts from the start, so a player made for the system isn't cut before he is looked at.
      .map((o) => ({ ...o, fit: world.managers ? systemFit(world, o.p, clubId, false) : 0 }))
      // A poor fit for your system is never suggested.
      .filter((o) => o.fit > t.minFit)
      .map((o) => ({ ...o, sys: o.fit * t.fitRating }))
      .map((o) => ({ ...o, pre: role ? benchWorth(o.rating - need.target + o.sys, o.age, o.p.clubId ? o.p.value : 0, 0) : worth(o.rating - unit.weakest + o.sys, o.age, o.p.potential - o.rating, o.p.clubId ? o.p.value : 0, 0) }))
      .sort((a, b) => b.pre - a.pre)
      .slice(0, t.shortlist);
    const fits: (Target & { score: number })[] = [];
    const stretch: (Target & { score: number })[] = [];
    const later: (Target & { score: number })[] = [];
    for (const o of options) {
      const terms = negotiationTerms(world, o.p.id, clubId, cache);
      if (terms.refuses) continue;
      const fit = Math.round(o.fit * 100) / 100;
      // A player who suits the system is worth a little more than his rating says; one who is
      // often injured, less.
      const record = injuryRecord(o.p, date);
      const gain = o.rating - unit.weakest + fit * t.fitRating - record.penalty;
      const base = { playerId: o.p.id, rating: Math.round(o.rating), age: o.age, asking: terms.asking, wage: terms.wage, fit };
      if (terms.blocked) {
        // Not for sale now, but his contract is running down: cheaper next window, free after.
        const yearsLeft = o.p.contract.expires - endYear;
        if (o.p.clubId && yearsLeft <= 1 && !signingBlocked(terms.blocked)) {
          later.push({ ...base, why: yearsLeft <= 0 ? `Contract ends this summer: free then, or cheap in January.` : `Contract ends in ${o.p.contract.expires}: his club may sell next window.`, score: gain * 1.5 + o.rating * 0.1 });
        }
        continue;
      }
      const affordable = terms.asking <= budget.fee && terms.wage <= budget.wageRoom;
      if (!affordable) {
        const overFee = terms.asking - budget.fee;
        const overWage = terms.wage - budget.wageRoom;
        if (terms.asking <= stretchMax) {
          const why = overFee > 0
            ? `€${(overFee / 1e6).toFixed(1)}M over your budget: sell first, or offer instalments.`
            : `His wage is €${Math.round(overWage / 1000)}K a week over your wage room: move someone on first.`;
          stretch.push({ ...base, why, score: gain * 1.5 - Math.max(0, overFee) / Math.max(1, budget.fee || 1_000_000) * 3 });
        }
        continue;
      }
      const score = role ? benchWorth(o.rating - need.target + fit * t.fitRating - record.penalty, o.age, terms.asking, terms.wage) : worth(gain, o.age, o.p.potential - o.rating, terms.asking, terms.wage);
      const weakest = unit.ranked[unit.starters - 1];
      const plain = o.rating - unit.weakest;
      const fitNote = (fit >= 0.4 ? " Made for your system." : fit >= 0.15 ? " Suits your system." : fit <= -0.4 ? " Would struggle in your system." : fit <= -0.15 ? " Not a natural fit for your system." : "") + (record.label ? ` ${record.label}.` : "");
      const why = role
        ? (role === "veteran"
          ? `${o.age} and rated ${Math.round(o.rating)}: an old head for the bench${terms.asking ? "" : ", free"}.`
          : `Can play ${need.positions!.filter((x) => o.p.positions.includes(x)).join("/")} at ${Math.round(o.rating)}${terms.asking ? "" : ", a free agent"}.`) + fitNote
        : (!weakest
        ? `Would go straight into the team at ${Math.round(o.rating)}.`
        : plain >= 1
        ? `Would start ahead of ${surname(weakest.p)} (${Math.round(o.rating)} against ${Math.round(unit.weakest)}).`
        : youngOnly
          ? `${o.age} with room to grow (potential about ${o.p.potential}).`
          : `Solid cover at ${Math.round(o.rating)}${o.p.clubId ? "" : ", a free agent"}.`) + fitNote;
      fits.push({ ...base, why, score });
    }
    const strip = (list: (Target & { score: number })[], n: number) => list.sort((a, b) => b.score - a.score).slice(0, n).map(({ score: _s, ...x }) => x);
    need.targets = strip(fits, t.maxTargets);
    need.stretch = strip(stretch, need.targets.length >= t.maxTargets ? 0 : t.maxStretch);
    need.later = strip(later, t.maxLater);
    for (const x of [...need.targets, ...need.stretch, ...need.later]) taken.add(x.playerId);
  }

  return {
    needs: chosen.map(({ score: _s, youngOnly: _y, ...need }) => need),
    budget,
    window: windowStatus(date, club.country),
    backing: [...backed.entries()].map(([u, p]) => `${p.name} (${Math.round(unitRating(p, u))}, ${ageOn(p.birthDate, date)}) is still improving at ${UNIT_NAME[u].toLowerCase()}: back him rather than replace him.`),
  };
}
