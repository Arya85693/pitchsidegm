/**
 * Club academies: each club's youth squad of 15- to 20-year-olds, outside the first team.
 *
 * Every summer:
 * 1. Each prospect develops on the usual age curve, a little faster at a better academy.
 * 2. Computer-run clubs promote prospects who are good enough for the first-team squad (from 17),
 *    or who are real prospects (from 19), and let go of those with no future at the club.
 *    At 21 a prospect is promoted or released. Players released who are good enough for a
 *    second-tier squad become free agents, so smaller clubs can pick up big academies' cast-offs;
 *    the rest leave the game (lower divisions).
 * 3. A new intake joins at 15: two to five prospects, more and better at a stronger academy.
 *
 * The academy rating (about 35 to 85) comes from real records (pipeline/academy.py): how many of
 * today's top-flight players each club produced, and how good they are. The user runs their own
 * academy: they promote or release prospects themselves, and only the 21-year-olds are decided
 * for them.
 */
import { addDays, seasonStartYear } from "./calendar";
import {
  DEVELOPMENT_TUNING, academyNation, applyChange, clampTrait, freeShirtNumber, namePools, plannedChange,
  positionProfiles, reestimatePotential, uniqueName, type NamePools,
} from "./development";
import { postNews } from "./news";
import { ageOn, clampRating, overall, overallAt } from "./ratings";
import { createRng, hashSeed, int, next, normal, weightedIndex, type Rng } from "./rng";
import type { Attributes, Club, Player, Position } from "./types";
import { ATTRIBUTE_KEYS } from "./types";
import { modelValue, roundMoney } from "./value";
import type { GameWorld } from "./world";
import { newId } from "./world";

export const ACADEMY_TUNING = {
  /** Age (on 1 July) at which prospects join, and the last age they can stay. */
  intakeAge: 15,
  lastAge: 20,
  /** New prospects a year: 2 at an academy rated 35, one more for every 16.7 points (5 at 85). */
  intakeAt35: 2,
  intakePerPoint: 1 / 16.7,
  /** Potential of a new prospect: 46 + 0.36 per rating point (59 at rating 37, 77 at 85), spread 6.
   *  About 4 prospects a year across the game reach 85 and 22 reach 80. */
  potentialBase: 46,
  potentialPerPoint: 0.36,
  potentialSd: 6,
  /** At 15 a prospect is this far below his potential, give or take startGapSd: about the growth
   *  the age curve still holds, so a typical prospect reaches his ceiling at 23 to 25. Real
   *  top-flight 18-year-olds average 57 (top tenth 70); 19-year-olds 63 (76). */
  startGap: 30,
  startGapSd: 4,
  /** Coaching: yearly development added per rating point above 50 (about +0.35 a year at 85). */
  coachingPerPoint: 0.01,
  /** Promotion. The squad line is the overall of the club's 22nd best player: a prospect within
   *  readyMargin of it is ready (from 17); from 19, one within prospectMargin is promoted if his
   *  potential is at least prospectOver above it. */
  squadLineRank: 22,
  promoteFrom: 17,
  readyMargin: 2,
  prospectMargin: 6,
  prospectOver: 4,
  promoteMax: 3,
  maxKeepers: 3,
  /** From 17, a prospect whose potential is this far below the squad line has no future here. */
  releaseBelow: 5,
  /** Released prospects this good become free agents; the rest go to lower divisions. */
  freeAgentFloor: 55,
  /** Largest youth squad. */
  maxSize: 20,
  /** Share of each age group kept from one year to the next, for the academies a new save starts with. */
  startKeep: 0.8,
};

/** A club's academy rating: from real records, or estimated from reputation for older saves. */
export function academyRating(club: Club): number {
  return club.academy?.rating ?? Math.round(30 + club.reputation * 0.35);
}

export function intakeSize(rating: number, rng: Rng): number {
  const t = ACADEMY_TUNING;
  const mean = t.intakeAt35 + Math.max(0, rating - 35) * t.intakePerPoint;
  return Math.floor(mean) + (next(rng) < mean - Math.floor(mean) ? 1 : 0);
}

/** The prospects of a club's academy (or of every club), youngest last. */
export function prospectsOf(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.prospects ?? {}).filter((p) => p.clubId === clubId);
}

/** The overall a prospect must reach to be one of the club's squad players. */
export function squadLine(squad: Player[]): number {
  const ovrs = squad.map(overall).sort((a, b) => b - a);
  if (!ovrs.length) return 50;
  return ovrs[Math.min(ovrs.length, ACADEMY_TUNING.squadLineRank) - 1];
}

interface Context {
  profiles: Record<string, Attributes>;
  pools: NamePools;
  taken: Set<string>;
}

function context(world: GameWorld): Context {
  const active = Object.values(world.players).filter((p) => !p.retired);
  return { profiles: positionProfiles(active), pools: namePools(active), taken: new Set(active.map((p) => p.name)) };
}

// Positions of a new intake: roughly the shape of a squad.
const INTAKE_POSITIONS: Position[] = ["GK", "CB", "CB", "RB", "LB", "DM", "CM", "CM", "AM", "RW", "LW", "ST", "ST"];
const INTAKE_WEIGHTS = INTAKE_POSITIONS.map((p) => (p === "GK" ? 0.7 : 1));

/** A new 15-year-old (or older, for the academies a save starts with) at this club's academy. */
export function newProspect(world: GameWorld, club: Club, ctx: Context, rng: Rng, summer: string, age = ACADEMY_TUNING.intakeAge): Player {
  const t = ACADEMY_TUNING;
  const rating = academyRating(club);
  const position = INTAKE_POSITIONS[weightedIndex(rng, INTAKE_WEIGHTS)];
  const potential = clampRating(Math.round(t.potentialBase + rating * t.potentialPerPoint + normal(rng, 0, t.potentialSd)));
  const current = clampRating(Math.round(potential - t.startGap + normal(rng, 0, t.startGapSd)));
  const profile = ctx.profiles[position] ?? ctx.profiles.CM;
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(Math.round(current + (profile?.[k] ?? 0) + normal(rng, 0, 4)));
  const drift = current - overallAt(attrs, position);
  if (drift) for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(attrs[k] + drift);
  const nation = academyNation(world, club, ctx.pools, rng);
  const pool = ctx.pools.byNation[nation] ?? Object.values(ctx.pools.byNation)[0];
  const name = uniqueName(pool, ctx.taken, rng);
  ctx.taken.add(name);
  // Born between 2 July and 1 July, so the player is exactly `age` on the summer date.
  const month = int(rng, 1, 12);
  const year = Number(summer.slice(0, 4)) - age - (month >= 7 ? 1 : 0);
  const day = int(rng, month === 7 ? 2 : 1, 28);
  return {
    id: newId(world, "y"),
    name,
    birthDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    nationality: nation,
    nationalityName: pool.name,
    height: Math.round(normal(rng, position === "GK" ? 188 : position === "CB" ? 185 : 178, 5)),
    positions: [position],
    clubId: club.id,
    shirtNumber: null,
    attrs,
    potential: Math.max(potential, current),
    personality: {
      loyalty: clampTrait(normal(rng, 13, 3.5)),
      ambition: clampTrait(normal(rng, 11, 4)),
      professionalism: clampTrait(normal(rng, 11, 4)),
    },
    longevity: Math.round(Math.max(-4, Math.min(6, normal(rng, 0, 2))) * 10) / 10,
    contract: { wage: 0, expires: Number(summer.slice(0, 4)) + 1 },
    value: 0,
    injury: null,
    morale: 70,
    condition: 100,
    joined: summer,
    academy: true,
    captain: false,
    generated: true,
    loanFrom: null,
    transferStatus: "none",
    stats: [],
  };
}

/** One year of academy development. */
export function developProspect(p: Player, club: Club, age: number, rng: Rng): void {
  const planned = plannedChange(p, age, 0, null) + (academyRating(club) - 50) * ACADEMY_TUNING.coachingPerPoint;
  applyChange(p, planned + normal(rng, 0, DEVELOPMENT_TUNING.noiseYoung), rng);
  p.potential = reestimatePotential(p, age, rng);
}

/** Academies for a new save: each age group from 15 to 20, thinned the way the yearly cut would. */
export function initAcademies(world: GameWorld): void {
  if (world.prospects) return;
  world.prospects = {};
  const ctx = context(world);
  const summer = `${seasonStartYear(world.meta.season)}-07-01`;
  const t = ACADEMY_TUNING;
  for (const club of Object.values(world.clubs)) {
    const rng = createRng(hashSeed(world.meta.seed, "academy", club.id));
    const yearly = t.intakeAt35 + Math.max(0, academyRating(club) - 35) * t.intakePerPoint;
    for (let age = t.intakeAge; age <= t.lastAge; age++) {
      const n = Math.round(yearly * t.startKeep ** (age - t.intakeAge));
      for (let i = 0; i < n; i++) {
        const p = newProspect(world, club, ctx, rng, summer, age);
        for (let a = t.intakeAge; a < age; a++) developProspect(p, club, a, rng);
        world.prospects[p.id] = p;
      }
    }
  }
}

export interface AcademyReport {
  promoted: string[];
  released: string[];
  intake: string[];
  /** The user's 21-year-olds who were not good enough for the squad. */
  userLeft: string[];
}

/** Move a prospect into the first-team squad. */
function promote(world: GameWorld, p: Player, club: Club, squad: Player[], date: string): void {
  const age = ageOn(p.birthDate, date);
  const year = Number(date.slice(0, 4));
  delete world.prospects![p.id];
  p.contract = { wage: roundMoney(1500 + Math.max(0, p.potential - 65) * 400 + Math.max(0, overall(p) - 60) * 300), expires: year + 3 };
  p.joined = date;
  p.shirtNumber = freeShirtNumber(squad);
  p.value = roundMoney(modelValue(overall(p), age, p.potential, club.leagueId));
  world.players[p.id] = p;
  squad.push(p);
}

/** Let a prospect go: good enough for a second-tier squad, he is a free agent; otherwise he leaves the game. */
function letGo(world: GameWorld, p: Player, date: string): boolean {
  delete world.prospects![p.id];
  if (overall(p) < ACADEMY_TUNING.freeAgentFloor) return false;
  const age = ageOn(p.birthDate, date);
  p.clubId = null;
  p.contract = { wage: 0, expires: Number(date.slice(0, 4)) };
  p.value = roundMoney(modelValue(overall(p), age, p.potential));
  world.players[p.id] = p;
  return true;
}

/** The yearly academy step, run in the summer after first-team development. */
export function academySummer(world: GameWorld, date: string): AcademyReport {
  initAcademies(world);
  const t = ACADEMY_TUNING;
  const rng = createRng(hashSeed(world.meta.seed, "academy-summer", date));
  const ctx = context(world);
  const report: AcademyReport = { promoted: [], released: [], intake: [], userLeft: [] };
  const user = world.meta.userClubId;
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId || p.loanFrom) continue;
    const s = squads.get(p.clubId) ?? [];
    s.push(p);
    squads.set(p.clubId, s);
  }

  for (const club of Object.values(world.clubs)) {
    const squad = squads.get(club.id) ?? [];
    const prospects = prospectsOf(world, club.id);
    for (const p of prospects) developProspect(p, club, ageOn(p.birthDate, date), rng);

    const line = squadLine(squad);
    const keepers = () => squad.filter((p) => p.positions[0] === "GK").length;
    const room = () => squad.length < DEVELOPMENT_TUNING.maxSquad;
    const ranked = [...prospects].sort((a, b) => overall(b) + (b.potential - overall(b)) * 0.3 - overall(a) - (a.potential - overall(a)) * 0.3);
    let promotedHere = 0;
    for (const p of ranked) {
      const age = ageOn(p.birthDate, date);
      const ovr = overall(p);
      const isUser = club.id === user;
      const fits = room() && (p.positions[0] !== "GK" || keepers() < t.maxKeepers);
      if (age > t.lastAge) {
        // Too old for the academy: a place in the squad, or goodbye.
        if (fits && ovr >= line - t.prospectMargin) {
          promote(world, p, club, squad, date);
          report.promoted.push(p.id);
        } else {
          letGo(world, p, date);
          report.released.push(p.id);
          if (isUser) report.userLeft.push(p.name);
        }
        continue;
      }
      if (isUser || age < t.promoteFrom) continue;
      const ready = ovr >= line - t.readyMargin;
      const prospect = age >= 19 && ovr >= line - t.prospectMargin && p.potential >= line + t.prospectOver;
      if ((ready || prospect) && fits && promotedHere < t.promoteMax) {
        promote(world, p, club, squad, date);
        report.promoted.push(p.id);
        promotedHere++;
      } else if (p.potential < line - t.releaseBelow) {
        letGo(world, p, date);
        report.released.push(p.id);
      }
    }

    const intake = intakeSize(academyRating(club), rng);
    for (let i = 0; i < intake; i++) {
      const p = newProspect(world, club, ctx, rng, date);
      world.prospects![p.id] = p;
      report.intake.push(p.id);
    }
    // Keep the youth squad to a size: the least promising go.
    const all = prospectsOf(world, club.id);
    if (all.length > t.maxSize) {
      all.sort((a, b) => a.potential - b.potential);
      for (const p of all.slice(0, all.length - t.maxSize)) {
        letGo(world, p, date);
        report.released.push(p.id);
      }
    }
  }
  academyNews(world, report, date);
  return report;
}

/** The user promotes one of their prospects to the first team. */
export function promoteProspect(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.prospects?.[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id) return { ok: false, reason: "Not one of your academy players." };
  const squad = Object.values(world.players).filter((q) => q.clubId === club.id && !q.retired && !q.loanFrom);
  if (squad.length >= DEVELOPMENT_TUNING.maxSquad) return { ok: false, reason: `The squad is full (${DEVELOPMENT_TUNING.maxSquad} players). Release or sell someone first.` };
  promote(world, p, club, squad, world.meta.date);
  return { ok: true, reason: `${p.name} joins the first-team squad on a contract until ${p.contract.expires}.` };
}

/** The user lets one of their prospects go. */
export function releaseProspect(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.prospects?.[playerId];
  if (!p || p.clubId !== world.meta.userClubId) return { ok: false, reason: "Not one of your academy players." };
  const free = letGo(world, p, world.meta.date);
  return { ok: true, reason: free ? `${p.name} leaves the academy as a free agent.` : `${p.name} leaves the academy for a club in the lower divisions.` };
}

function academyNews(world: GameWorld, report: AcademyReport, date: string): void {
  const user = world.meta.userClubId;
  const newcomers = report.intake.map((id) => world.prospects?.[id]).filter((p): p is Player => !!p && p.clubId === user);
  if (!newcomers.length) return;
  const best = [...newcomers].sort((a, b) => b.potential - a.potential)[0];
  postNews(world, {
    date: addDays(date, 1),
    category: "club",
    headline: `Academy: ${newcomers.length} new ${newcomers.length === 1 ? "prospect" : "prospects"} join the youth squad`,
    body:
      `${newcomers.map((p) => `${p.name} (${p.positions[0]})`).join(", ")} join at 15. Coaches think ${best.name} has the most promise.` +
      (report.userLeft.length ? ` ${report.userLeft.join(", ")} ${report.userLeft.length === 1 ? "was" : "were"} not good enough for the squad and ${report.userLeft.length === 1 ? "leaves" : "leave"}.` : ""),
    clubIds: [user],
    playerIds: newcomers.map((p) => p.id),
    importance: 2,
  });
}
