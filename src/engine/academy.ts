/**
 * Club academies: each club's youth squad of 15- to 19-year-olds (20 at LaLiga clubs, whose B
 * teams keep players a year longer), outside the first team.
 *
 * A new save starts each academy with its real youth players (pipeline/youth.py: the records of
 * youth and reserve sides, and the prospects the press writes about), then fills the places left
 * with generated players. From then on every intake is generated.
 *
 * Every summer:
 * 1. Each prospect develops on the usual age curve, a little faster at a better academy.
 * 2. Computer-run clubs promote prospects good enough for the first-team squad (from 17; earlier
 *    and more readily in the second divisions, where the first team is where young players get
 *    games), or who fill a thin position, or who are real prospects (from 19), and let go of
 *    those with no future at the club. At the last age a prospect is promoted (perhaps to go out
 *    on loan), or released. Released players good enough for a second-tier squad become free
 *    agents; the rest leave the game (lower divisions).
 * 3. Top academies sign a promising 16- or 17-year-old from a weaker one, paying training
 *    compensation (FIFA's rules on minors: within a country, or between EU countries from 16;
 *    English clubs can no longer sign from abroad, nor be signed from, before 18).
 * 4. A new intake joins at 15. Better academies take in more and better players: the potential
 *    of an intake is fitted to how many 80+ and 85+ players real academies of each level produce
 *    per year group. Birth months follow the relative age effect of real academies.
 * 5. The academy rating moves slowly with what the academy produces: the score of its graduates
 *    now playing, against the score it started with.
 *
 * The user runs their own academy: they promote or release prospects themselves; only players at
 * the last age are decided for them. When the intake takes their academy over its limit, an urgent
 * message says so and nothing can be played until they promote or release enough.
 */
import { generatedName } from "./names";
import { addDays, seasonName, seasonStartYear } from "./calendar";
import {
  DEVELOPMENT_TUNING, applyChange, clampTrait, freeShirtNumber, namePools, plannedChange,
  positionProfiles, reestimatePotential, type NamePools,
} from "./development";
import { postInbox } from "./inbox";
import { postNews } from "./news";
import { isEu } from "./registration";
import { ageOn, clampRating, overall, overallAt } from "./ratings";
import { createRng, hashSeed, int, next, normal, pick, weightedIndex, type Rng } from "./rng";
import type { Attributes, Club, Player, Position, SnapshotYouth } from "./types";
import { ATTRIBUTE_KEYS, POSITION_GROUP } from "./types";
import { modelValue, roundMoney } from "./value";
import type { GameWorld } from "./world";
import { newId } from "./world";
import { isExternalClub } from "./world";

export const ACADEMY_TUNING = {
  /** Age (on 1 July) at which prospects join, and the last age they can stay: 19, or 20 at
   *  LaLiga clubs. Real academy products join their club's first team by 19 in 94-99% of cases
   *  in every league but LaLiga (81%, the B-team route). */
  intakeAge: 15,
  lastAge: 19,
  lateLeagues: ["esp1"],
  /** Youth squad size: 16 at an academy rated 35, rising to 20 at 83; a little slack above. */
  sizeMin: 16,
  sizeMax: 20,
  sizeFrom: 35,
  sizeTo: 83,
  sizeSlack: 2,
  /** Each year's intake, as a share of the target size (five age groups, some released). */
  intakeShare: 1.1 / 5,
  /** Potential of a new prospect: 36 + 0.48 per rating point, spread 8, and 2% gems 16 higher.
   *  Fitted so that, with seven in ten reaching their potential, academies produce real numbers
   *  of 80+ and 85+ players per year group: elite (78+) 0.69 and 0.31, excellent (68-77) 0.27
   *  and 0.07, good (56-67) 0.08 and 0.02, average 0.02, basic 0.005. */
  potentialBase: 36,
  potentialPerPoint: 0.48,
  potentialSd: 8,
  gemChance: 0.02,
  gemBoost: 16,
  /** No prospect starts with a ceiling above the best real talent's (Yamal, 96). */
  potentialMax: 96,
  /** A save's academies start below the first team: a prospect is at most this far under the
   *  club's squad line (better than that, he would already be in the first team). */
  startBelowLine: 2,
  /** Real youth players the press writes about: potential at least about this (prospect,
   *  highly rated, wonderkid), give or take levelSd. One who has made his debut starts a little ahead. */
  levelFloor: { 1: 71, 2: 77, 3: 84 } as Record<number, number>,
  levelSd: 3,
  debutBonus: 2,
  /** At 15 a prospect is this far below his potential, give or take startGapSd. */
  startGap: 30,
  startGapSd: 4,
  /** Relative age effect: share of academy players born in each quarter of the selection year
   *  (real youth sides: 37% / 26% / 21% / 17%). The year starts on 1 September in England and on
   *  1 January elsewhere. A late-born player is behind at 15 (this much per quarter) and catches up. */
  quarterShares: [0.36, 0.27, 0.21, 0.16],
  lateBornGap: 0.7,
  /** Coaching: yearly development added per rating point above 50 (about +0.35 a year at 85). */
  coachingPerPoint: 0.01,
  /** Promotion. The squad line is the overall of the club's 22nd best player: a prospect within
   *  readyMargin of it is ready (from 17; readyMarginTier2 in the second divisions); from 19, one
   *  within prospectMargin is promoted if his potential is at least prospectOver above it. A
   *  prospect within prospectMargin also goes up when his position group is short of players. */
  squadLineRank: 22,
  promoteFrom: 17,
  readyMargin: 2,
  readyMarginTier2: 4,
  prospectMargin: 6,
  prospectOver: 4,
  promoteMax: 3,
  maxKeepers: 3,
  groupMin: { GK: 2, DEF: 7, MID: 7, ATT: 4 } as Record<string, number>,
  /** At the last age, a prospect not ready for the squad is still promoted (to be loaned out) if
   *  his potential is this far above the squad line and he is within loanWithin of it. */
  loanPotentialOver: 2,
  loanWithin: 12,
  /** From 17, a prospect whose potential is this far below the squad line has no future here. */
  releaseBelow: 5,
  /** Released prospects this good become free agents; the rest go to lower divisions. */
  freeAgentFloor: 55,
  /** Academy rating: moves this share of the way to the rating its graduates now earn, at most
   *  maxStep points a year. */
  driftShare: 0.15,
  driftMaxStep: 2,
  /** Signing other academies' teenagers: chance a year for an elite (78+) / excellent (68+)
   *  academy, from one rated at least ratingGap lower; cross-border moves (EU, from 16, never to
   *  or from England) in this share of cases. Real records: 3-7% of graduates joined their
   *  academy at 13-17 from another club, mostly at 16 or 17. */
  poachChance: { 78: 0.35, 68: 0.25 } as Record<number, number>,
  poachRatingGap: 8,
  poachCrossBorder: 0.15,
  /** Training compensation (FIFA's indicative costs for European clubs): a year at 12-15 costs
   *  the lowest category; from 16, the training club's category. Euros a year. */
  trainingCost: { 1: 90_000, 2: 60_000, 3: 30_000, 4: 10_000 } as Record<number, number>,
};

/** Clubs in the Basque Country and Navarre: their academies recruit Basque boys. */
const BASQUE_CLUBS = new Set(["Athletic Club", "Real Sociedad", "Real Sociedad B", "Deportivo Alavés", "Eibar", "Osasuna"]);
/** Athletic Club fields only players born or trained in the Basque Country. */
export function isAthletic(club: Club | undefined | null): boolean {
  return club?.name === "Athletic Club";
}

/** May this club field this player? Athletic Club takes only players born or trained in the
 *  Basque Country; everyone else takes anyone. */
export function mayField(club: Club | undefined | null, p: Player): boolean {
  return !isAthletic(club) || !!p.basque;
}

/** Why the user's club can't sign him, if it is Athletic Club and he isn't Basque. */
export function policyBlock(club: Club | undefined | null, p: Player): string | null {
  return mayField(club, p) ? null : `${club!.shortName} only field players born or trained in the Basque Country, and ${p.name} is neither.`;
}

/** A club's academy rating: from real records, or estimated from reputation for older saves. */
export function academyRating(club: Club): number {
  return club.academy?.rating ?? Math.round(30 + club.reputation * 0.35);
}

/** The last age a prospect can stay in this club's academy. */
export function lastAgeFor(club: Club): number {
  return ACADEMY_TUNING.lastAge + (ACADEMY_TUNING.lateLeagues.includes(club.leagueId) ? 1 : 0);
}

/** How many prospects an academy of this rating keeps. */
export function targetSize(rating: number): number {
  const t = ACADEMY_TUNING;
  const s = t.sizeMin + ((t.sizeMax - t.sizeMin) * (rating - t.sizeFrom)) / (t.sizeTo - t.sizeFrom);
  return Math.max(t.sizeMin, Math.min(t.sizeMax, Math.round(s)));
}

export function intakeSize(rating: number, rng: Rng): number {
  const mean = targetSize(rating) * ACADEMY_TUNING.intakeShare;
  return Math.floor(mean) + (next(rng) < mean - Math.floor(mean) ? 1 : 0);
}

/** A new prospect's potential at an academy of this rating. */
export function drawPotential(rating: number, rng: Rng, level = 0): number {
  const t = ACADEMY_TUNING;
  let pot = t.potentialBase + rating * t.potentialPerPoint + normal(rng, 0, t.potentialSd);
  if (next(rng) < t.gemChance) pot += t.gemBoost;
  const floor = t.levelFloor[level];
  if (floor) pot = Math.max(pot, floor + normal(rng, 0, t.levelSd));
  return Math.min(t.potentialMax, clampRating(Math.round(pot)));
}

/** The prospects of a club's academy, youngest last. */
export function prospectsOf(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.prospects ?? {}).filter((p) => p.clubId === clubId);
}

/** The overall a prospect must reach to be one of the club's squad players. */
export function squadLine(squad: Player[]): number {
  const ovrs = squad.map(overall).sort((a, b) => b - a);
  if (!ovrs.length) return 50;
  return ovrs[Math.min(ovrs.length, ACADEMY_TUNING.squadLineRank) - 1];
}

/** Quarter of the selection year a birth date falls in (0 = oldest in the year group). */
export function birthQuarter(birthDate: string, country: string): number {
  const month = Number(birthDate.slice(5, 7));
  const shifted = country === "ENG" ? (month + 3) % 12 : month - 1; // England: September first
  return Math.floor(shifted / 3);
}

interface Context {
  profiles: Record<string, Attributes>;
  pools: NamePools;
  /** Names of players born or trained in the Basque Country. */
  basque: NamePools["byNation"][string] | null;
  taken: Set<string>;
  /** Each league's players' nationalities (with a name pool), found the first time a league needs them. */
  leagueNations?: Map<string, string[]>;
}

function context(world: GameWorld): Context {
  const active = Object.values(world.players).filter((p) => !p.retired);
  const basque = namePools(active.filter((p) => p.basque && (p.nationality === "ESP" || p.nationality === "FRA"))).byNation;
  const pool = { first: [...(basque.ESP?.first ?? []), ...(basque.FRA?.first ?? [])], last: [...(basque.ESP?.last ?? []), ...(basque.FRA?.last ?? [])], name: "Spain" };
  return {
    profiles: positionProfiles(active),
    pools: namePools(active),
    basque: pool.first.length >= 10 ? pool : null,
    taken: new Set(active.map((p) => p.name)),
  };
}

// Positions of a new intake: roughly the shape of a squad.
const INTAKE_POSITIONS: Position[] = ["GK", "CB", "CB", "RB", "LB", "DM", "CM", "CM", "AM", "RW", "LW", "ST", "ST"];
const INTAKE_WEIGHTS = INTAKE_POSITIONS.map((p) => (p === "GK" ? 0.7 : 1));

/** A nationality for a generated prospect: the academy's real mix, or mostly the home country. */
function prospectNation(world: GameWorld, club: Club, ctx: Context, rng: Rng): string {
  const mix = club.academy?.nations;
  if (mix && Object.keys(mix).length) {
    const codes = Object.keys(mix).filter((c) => ctx.pools.byNation[c]);
    if (codes.length) {
      // The listed shares cover most of the academy; the rest is the home country.
      const listed = codes.reduce((n, c) => n + mix[c], 0);
      if (next(rng) < listed) return codes[weightedIndex(rng, codes.map((c) => mix[c]))];
    }
  }
  if (next(rng) < 0.72 && ctx.pools.byNation[club.country]) return club.country;
  // The league's players don't change while a batch of prospects is made (they go to world.prospects).
  const cache = (ctx.leagueNations ??= new Map());
  let options = cache.get(club.leagueId);
  if (!options) {
    options = Object.values(world.players).filter((p) => !p.retired && p.clubId && world.clubs[p.clubId]?.leagueId === club.leagueId)
      .map((p) => p.nationality).filter((n) => ctx.pools.byNation[n]);
    cache.set(club.leagueId, options);
  }
  return options.length ? pick(rng, options) : club.country;
}

/** A birth date that makes the player exactly `age` on the summer date, with the relative age
 *  effect: more births early in the selection year. */
function birthDateFor(country: string, summer: string, age: number, rng: Rng): string {
  const t = ACADEMY_TUNING;
  const quarter = weightedIndex(rng, t.quarterShares);
  const offset = quarter * 3 + int(rng, 0, 2); // months into the selection year
  const month = country === "ENG" ? ((8 + offset) % 12) + 1 : offset + 1;
  const year = Number(summer.slice(0, 4)) - age - (month >= 7 ? 1 : 0);
  const day = int(rng, month === 7 ? 2 : 1, 28);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * A new prospect at this club's academy: a generated 15-year-old (or older, for the academies a
 * save starts with), or a real youth player from the snapshot.
 */
export function newProspect(
  world: GameWorld, club: Club, ctx: Context, rng: Rng, summer: string, age = ACADEMY_TUNING.intakeAge, real?: SnapshotYouth,
): Player {
  const t = ACADEMY_TUNING;
  const rating = academyRating(club);
  const position = real?.position ?? INTAKE_POSITIONS[weightedIndex(rng, INTAKE_WEIGHTS)];
  const potential = drawPotential(rating, rng, real?.level ?? 0);
  const birthDate = real?.birthDate ?? birthDateFor(club.country, summer, age, rng);
  const late = birthQuarter(birthDate, club.country) * t.lateBornGap;
  const current = clampRating(Math.round(potential - t.startGap + normal(rng, 0, t.startGapSd) - late));
  const profile = ctx.profiles[position] ?? ctx.profiles.CM;
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(Math.round(current + (profile?.[k] ?? 0) + normal(rng, 0, 4)));
  const drift = current - overallAt(attrs, position);
  if (drift) for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(attrs[k] + drift);

  const basqueAcademy = BASQUE_CLUBS.has(club.name);
  let nation: string;
  let name: string;
  let basque = false;
  if (real) {
    nation = real.nationality;
    name = real.name.trim() || generatedName(nation, ctx.pools.byNation[nation] ?? ctx.pools.byNation[club.country], ctx.taken, rng);
    basque = !!real.basque || isAthletic(club);
  } else if (basqueAcademy && (isAthletic(club) || next(rng) < 0.7)) {
    // Athletic only takes Basque boys; the other Basque academies mostly do.
    nation = next(rng) < 0.05 ? "FRA" : "ESP";
    name = generatedName("ESP", ctx.basque ?? ctx.pools.byNation.ESP, ctx.taken, rng, "basque");
    basque = true;
  } else {
    nation = prospectNation(world, club, ctx, rng);
    name = generatedName(nation, ctx.pools.byNation[nation] ?? ctx.pools.byNation[club.country] ?? Object.values(ctx.pools.byNation)[0], ctx.taken, rng);
  }
  ctx.taken.add(name);
  const pool = ctx.pools.byNation[nation];
  return {
    id: real?.id ?? newId(world, "y"),
    name,
    birthDate,
    nationality: nation,
    nationalityName: pool?.name ?? nation,
    height: real?.height ?? Math.round(normal(rng, position === "GK" ? 188 : position === "CB" ? 185 : 178, 5)),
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
    trainedAt: club.id,
    trainedIn: club.country,
    ...(basque ? { basque: true } : {}),
    ...(real ? { realYouth: { level: real.level, ...(real.ageEstimated ? { ageEstimated: true } : {}) } } : {}),
    captain: false,
    generated: !real,
    loanFrom: null,
    transferStatus: "none",
    stats: [],
  };
}

/** One year of academy development. */
export function developProspect(p: Player, club: Club, age: number, rng: Rng): void {
  const planned = plannedChange(p, age, 0, null) + (academyRating(club) - 50) * ACADEMY_TUNING.coachingPerPoint;
  const before = overall(p);
  applyChange(p, planned + normal(rng, 0, DEVELOPMENT_TUNING.noiseProspect), rng);
  // A prospect already close to first-team level needs first-team football for a big jump.
  const t = DEVELOPMENT_TUNING;
  const rise = overall(p) - before;
  if (before >= t.prospectCapFrom && rise > t.prospectCap) applyChange(p, t.prospectCap - rise, rng);
  p.potential = reestimatePotential(p, age, rng);
}

/** How many of a target size belong to each age group, for academies a save starts with. */
function ageQuotas(target: number, lastAge: number): Map<number, number> {
  const t = ACADEMY_TUNING;
  const ages = lastAge - t.intakeAge + 1;
  const weights = Array.from({ length: ages }, (_, i) => 0.9 ** i); // a few leave each year
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = new Map<number, number>();
  let left = target;
  weights.forEach((w, i) => {
    const n = i === ages - 1 ? left : Math.round((target * w) / sum);
    out.set(t.intakeAge + i, Math.max(0, n));
    left -= n;
  });
  return out;
}

/**
 * Academies for a new save: the club's real youth players first (the press's prospects before
 * the rest), then generated ones for the places left in each age group, each grown from 15 to
 * his age the way the academy would have grown him.
 */
export function initAcademies(world: GameWorld, youth: SnapshotYouth[] = []): void {
  if (world.prospects) return;
  world.prospects = {};
  const ctx = context(world);
  const summer = `${seasonStartYear(world.meta.season)}-07-01`;
  const t = ACADEMY_TUNING;
  const byClub = new Map<string, SnapshotYouth[]>();
  for (const y of youth) {
    if (!world.clubs[y.clubId] || world.players[y.id]) continue;
    const list = byClub.get(y.clubId) ?? [];
    list.push(y);
    byClub.set(y.clubId, list);
  }
  const squads = new Map<string, Player[]>();
  // Every academy's graduate score in one pass (prospects made below don't count: they aren't players yet).
  const scores = new Map<string, number>();
  for (const p of Object.values(world.players)) {
    if (!p.retired && p.trainedAt) scores.set(p.trainedAt, (scores.get(p.trainedAt) ?? 0) + Math.max(0, overall(p) - 65));
    if (p.retired || !p.clubId || p.loanFrom) continue;
    squads.set(p.clubId, [...(squads.get(p.clubId) ?? []), p]);
  }
  for (const club of Object.values(world.clubs)) {
    if (isExternalClub(world, club.id)) continue;
    const rng = createRng(hashSeed(world.meta.seed, "academy", club.id));
    const last = lastAgeFor(club);
    const cap = squadLine(squads.get(club.id) ?? []) - t.startBelowLine;
    const place = (p: Player) => {
      if (overall(p) > cap) applyChange(p, cap - overall(p), rng);
      world.prospects![p.id] = p;
    };
    const target = targetSize(academyRating(club));
    const quotas = ageQuotas(target, last);
    // Real players: the most talked-about first, at most one over each age group's quota.
    const real = (byClub.get(club.id) ?? [])
      .filter((y) => { const a = ageOn(y.birthDate, summer); return a >= t.intakeAge && a <= last; })
      .sort((a, b) => b.level - a.level || Number(!!b.debuted) - Number(!!a.debuted) || hashSeed(world.meta.seed, a.id) - hashSeed(world.meta.seed, b.id));
    const taken = new Map<number, number>();
    let total = 0;
    for (const y of real) {
      const a = ageOn(y.birthDate, summer);
      if (total >= target || (taken.get(a) ?? 0) > (quotas.get(a) ?? 0)) continue;
      place(grow(world, club, ctx, rng, summer, a, y));
      taken.set(a, (taken.get(a) ?? 0) + 1);
      total++;
    }
    for (const [a, quota] of quotas) {
      for (let i = taken.get(a) ?? 0; i < quota && total < target; i++) {
        place(grow(world, club, ctx, rng, summer, a));
        total++;
      }
    }
    // The score the academy starts from, so its rating can follow what it produces.
    if (club.academy) club.academy.start ??= scores.get(club.id) ?? 0;
  }
}

/** A prospect created at 15 and grown to `age`. */
function grow(world: GameWorld, club: Club, ctx: Context, rng: Rng, summer: string, age: number, real?: SnapshotYouth): Player {
  const t = ACADEMY_TUNING;
  const p = newProspect(world, club, ctx, rng, summer, age, real);
  // The drawn potential is his ceiling: the yearly re-estimates while growing him to his age would
  // only add noise on top of a distribution already fitted to real academies.
  const drawn = p.potential;
  for (let a = t.intakeAge; a < age; a++) developProspect(p, club, a, rng);
  if (real?.debuted) applyChange(p, t.debutBonus, rng);
  p.potential = Math.max(drawn, overall(p));
  return p;
}

/** The academy's graduates now playing in the game: the sum of how far each is above 65. */
export function graduateScore(world: GameWorld, clubId: string): number {
  let score = 0;
  for (const p of Object.values(world.players)) {
    if (!p.retired && p.trainedAt === clubId) score += Math.max(0, overall(p) - 65);
  }
  return score;
}

/** The rating real records give an academy with this score (pipeline/academy.py). */
export function ratingForScore(score: number): number {
  return Math.round(25 + 15 * Math.log(1 + (Math.max(0, score) + 10) / 8));
}

/** The real score behind a rating (the inverse of ratingForScore). */
function scoreForRating(rating: number): number {
  return Math.max(0, 8 * (Math.exp((rating - 25) / 15) - 1) - 10);
}

/** Each summer an academy's rating moves towards what its graduates now earn. */
function driftRating(world: GameWorld, club: Club): void {
  const a = club.academy;
  if (!a) return;
  const t = ACADEMY_TUNING;
  const start = (a.start ??= graduateScore(world, club.id));
  a.base ??= a.rating;
  // The real score the rating came from, moved by how much the tracked graduates have changed.
  const target = ratingForScore(scoreForRating(a.base) + graduateScore(world, club.id) - start);
  const step = Math.max(-t.driftMaxStep, Math.min(t.driftMaxStep, (target - a.rating) * t.driftShare));
  a.rating = Math.round((a.rating + step) * 10) / 10;
}

export interface AcademyReport {
  promoted: string[];
  released: string[];
  intake: string[];
  /** Promoted at the last age to go out on loan. */
  toLoan: string[];
  /** Teenagers signed from other academies: player, from club, to club, compensation. */
  poached: { playerId: string; from: string; to: string; fee: number }[];
  /** The user's players at the last age who were not good enough for the squad. */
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

function tierOf(world: GameWorld, club: Club): number {
  return world.leagues.find((l) => l.id === club.leagueId)?.tier ?? 1;
}

/** The yearly academy step, run in the summer after first-team development. */
export function academySummer(world: GameWorld, date: string): AcademyReport {
  initAcademies(world);
  // Players past the academy's last age are first-team players only.
  for (const p of Object.values(world.players)) {
    if (!p.dual) continue;
    const club = p.clubId ? world.clubs[p.clubId] : null;
    if (!club || ageOn(p.birthDate, date) > lastAgeFor(club)) p.dual = false;
  }
  const t = ACADEMY_TUNING;
  const rng = createRng(hashSeed(world.meta.seed, "academy-summer", date));
  const ctx = context(world);
  const report: AcademyReport = { promoted: [], released: [], intake: [], toLoan: [], poached: [], userLeft: [] };
  const user = world.meta.userClubId;
  const season = seasonName(Number(date.slice(0, 4)) - 1);
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId || p.loanFrom) continue;
    const s = squads.get(p.clubId) ?? [];
    s.push(p);
    squads.set(p.clubId, s);
  }

  for (const club of Object.values(world.clubs)) {
    if (isExternalClub(world, club.id)) continue;
    driftRating(world, club);
    const squad = squads.get(club.id) ?? [];
    const prospects = prospectsOf(world, club.id);
    for (const p of prospects) {
      (p.history ??= []).push({ season, clubId: club.id, overall: overall(p), potential: p.potential, value: 0 });
      developProspect(p, club, ageOn(p.birthDate, date), rng);
    }

    const line = squadLine(squad);
    const last = lastAgeFor(club);
    const margin = tierOf(world, club) >= 2 ? t.readyMarginTier2 : t.readyMargin;
    const keepers = () => squad.filter((p) => p.positions[0] === "GK").length;
    const groupCount = (pos: Position) => squad.filter((q) => POSITION_GROUP[q.positions[0]] === POSITION_GROUP[pos]).length;
    const room = () => squad.length < DEVELOPMENT_TUNING.maxSquad;
    const ranked = [...prospects].sort((a, b) => overall(b) + (b.potential - overall(b)) * 0.3 - overall(a) - (a.potential - overall(a)) * 0.3);
    let promotedHere = 0;
    for (const p of ranked) {
      const age = ageOn(p.birthDate, date);
      const ovr = overall(p);
      const isUser = club.id === user;
      const fits = room() && (p.positions[0] !== "GK" || keepers() < t.maxKeepers);
      if (age > last) {
        // Too old for the academy: a place in the squad, a loan to grow, or goodbye.
        const ready = ovr >= line - t.prospectMargin;
        const loan = !ready && p.potential >= line + t.loanPotentialOver && ovr >= line - t.loanWithin;
        if (fits && (ready || loan)) {
          promote(world, p, club, squad, date);
          report.promoted.push(p.id);
          if (loan && !isUser) {
            p.transferStatus = "loanListed";
            p.statusReason = "Needs first-team football";
            report.toLoan.push(p.id);
          }
        } else {
          letGo(world, p, date);
          report.released.push(p.id);
          if (isUser) report.userLeft.push(p.name);
        }
        continue;
      }
      if (isUser || age < t.promoteFrom) continue;
      const ready = ovr >= line - margin;
      const prospect = age >= 19 && ovr >= line - t.prospectMargin && p.potential >= line + t.prospectOver;
      // A thin position: a prospect close to the squad gets his chance.
      const gap = ovr >= line - t.prospectMargin && groupCount(p.positions[0]) < (t.groupMin[POSITION_GROUP[p.positions[0]]] ?? 0);
      if ((ready || prospect || gap) && fits && promotedHere < t.promoteMax) {
        promote(world, p, club, squad, date);
        report.promoted.push(p.id);
        promotedHere++;
      } else if (p.potential < line - t.releaseBelow) {
        letGo(world, p, date);
        report.released.push(p.id);
      }
    }
  }

  poachTeenagers(world, rng, date, report);

  for (const club of Object.values(world.clubs)) {
    if (isExternalClub(world, club.id)) continue;
    const rating = academyRating(club);
    const intake = intakeSize(rating, rng);
    for (let i = 0; i < intake; i++) {
      const p = newProspect(world, club, ctx, rng, date);
      world.prospects![p.id] = p;
      report.intake.push(p.id);
    }
    // Places left by early promotions and moves are filled with 16-year-olds from local clubs,
    // as academies do; the year group of 15s stays the main intake.
    const short = targetSize(rating) - prospectsOf(world, club.id).length;
    for (let i = 0; i < short; i++) {
      const p = newProspect(world, club, ctx, rng, date, t.intakeAge + 1);
      world.prospects![p.id] = p;
      report.intake.push(p.id);
    }
    // Keep the youth squad to a size: the least promising go. The user decides who goes at their
    // own club, and can't play on until they have (academyOverflow).
    const all = prospectsOf(world, club.id);
    const cap = targetSize(rating) + t.sizeSlack;
    if (club.id === user) {
      const over = all.length - cap;
      if (over > 0) {
        postInbox(world, {
          key: `academy-over-${date}`,
          date,
          kind: "club",
          title: `Urgent: the academy is over its limit (${all.length}/${cap})`,
          body: `The new intake leaves ${all.length} players in the academy, which has room for ${cap}. Promote or release ${over} ${over === 1 ? "player" : "players"} before you play on.`,
          playerIds: [],
          clubIds: [user],
          link: { to: "/academy", label: "Go to the academy" },
        });
      }
    } else if (all.length > cap) {
      all.sort((a, b) => a.potential - b.potential);
      for (const p of all.slice(0, all.length - cap)) {
        letGo(world, p, date);
        report.released.push(p.id);
      }
    }
  }
  academyNews(world, report, date);
  return report;
}

/** May a player of this age move between these two clubs' countries (FIFA's rules on minors)? */
export function minorMayMove(age: number, fromCountry: string, toCountry: string, eu = true): boolean {
  if (age >= 18 || fromCountry === toCountry) return true;
  // Between EU countries from 16, for an EU national; the UK left that exception at the start of 2021.
  return age >= 16 && eu && fromCountry !== "ENG" && toCountry !== "ENG";
}

/** FIFA's training category of an academy: elite 1, excellent 2, the rest 3. */
function trainingCategory(rating: number): number {
  return rating >= 78 ? 1 : rating >= 68 ? 2 : 3;
}

/** What a club pays the academy that trained a teenager: a year at 12-15 at the lowest rate, a
 *  year from 16 at the training club's rate (FIFA's indicative costs). */
export function trainingCompensation(age: number, trainerRating: number): number {
  const t = ACADEMY_TUNING.trainingCost;
  const young = Math.max(0, Math.min(age, 16) - 12);
  const older = Math.max(0, age - 16);
  return young * t[4] + older * t[trainingCategory(trainerRating)];
}

/** Top academies sign a promising 16- or 17-year-old from a weaker academy. */
function poachTeenagers(world: GameWorld, rng: Rng, date: string, report: AcademyReport): void {
  const t = ACADEMY_TUNING;
  const user = world.meta.userClubId;
  const clubs = Object.values(world.clubs).filter((c) => !isExternalClub(world, c.id));
  for (const club of clubs) {
    const rating = academyRating(club);
    const chance = rating >= 78 ? t.poachChance[78] : rating >= 68 ? t.poachChance[68] : 0;
    if (club.id === user || !chance || next(rng) >= chance) continue;
    if (prospectsOf(world, club.id).length >= targetSize(rating) + t.sizeSlack) continue;
    const abroad = next(rng) < t.poachCrossBorder;
    let best: Player | null = null;
    for (const p of Object.values(world.prospects ?? {})) {
      const from = p.clubId ? world.clubs[p.clubId] : null;
      if (!from || from.id === club.id || from.id === user) continue;
      if (academyRating(from) > rating - t.poachRatingGap) continue;
      if (abroad === (from.country === club.country)) continue;
      const age = ageOn(p.birthDate, date);
      if (age < 16 || age > 17 || !minorMayMove(age, from.country, club.country, isEu(p))) continue;
      if (isAthletic(club) && !p.basque) continue;
      if (p.potential < drawPotentialMean(rating) + 6) continue;
      if (!best || p.potential > best.potential) best = p;
    }
    if (!best) continue;
    const from = world.clubs[best.clubId!];
    const age = ageOn(best.birthDate, date);
    const fee = roundMoney(trainingCompensation(age, academyRating(from)));
    from.finances.balance += fee;
    club.finances.balance -= fee;
    best.clubId = club.id;
    best.joined = date;
    best.trainedAt = club.id;
    best.trainedIn = club.country;
    if (isAthletic(club)) best.basque = true;
    report.poached.push({ playerId: best.id, from: from.id, to: club.id, fee });
  }
}

/** The mean potential of an intake at this rating. */
function drawPotentialMean(rating: number): number {
  return ACADEMY_TUNING.potentialBase + rating * ACADEMY_TUNING.potentialPerPoint;
}

/** The most players a club's academy can hold. */
export function academyLimit(club: Club): number {
  return targetSize(academyRating(club)) + ACADEMY_TUNING.sizeSlack;
}

/** The user's academy over its limit: how many it holds and how many it may. Nothing can be
 *  played until they promote or release enough (the worker refuses, the top bar says why). */
export function academyOverflow(world: GameWorld): { count: number; limit: number } | null {
  const club = world.clubs[world.meta.userClubId];
  if (!club) return null;
  const count = prospectsOf(world, club.id).length;
  const limit = academyLimit(club);
  return count > limit ? { count, limit } : null;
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

/** Ages at which a player can split time between the academy and the first team. */
export const DUAL_MIN_AGE = 16;

/**
 * The user registers a prospect with the first team as well: he joins the squad (and can be
 * picked) but keeps playing youth football when he isn't, like a teenager who trains with the
 * first team and plays for the youth or B side.
 */
export function dualRegister(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.prospects?.[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id) return { ok: false, reason: "Not one of your academy players." };
  const age = ageOn(p.birthDate, world.meta.date);
  if (age < DUAL_MIN_AGE) return { ok: false, reason: `${p.name} is ${age}: players join first-team training from ${DUAL_MIN_AGE}.` };
  const r = promoteProspect(world, playerId);
  if (!r.ok) return r;
  p.dual = true;
  return { ok: true, reason: `${p.name} trains with the first team and plays for the academy when he isn't picked.` };
}

/** The user lets a young first-team player also play for the academy (or stops it). */
export function setDual(world: GameWorld, playerId: string, on: boolean): { ok: boolean; reason: string } {
  const p = world.players[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id || p.loanFrom) return { ok: false, reason: "Not your player." };
  const age = ageOn(p.birthDate, world.meta.date);
  if (on && (age > lastAgeFor(club) || age < DUAL_MIN_AGE)) return { ok: false, reason: `Players split time between ${DUAL_MIN_AGE} and ${lastAgeFor(club)}.` };
  p.dual = on;
  return { ok: true, reason: on ? `${p.name} will play for the academy when he isn't picked.` : `${p.name} is a first-team player only.` };
}

/** The user sends a young first-team player back to the academy (no older than the academy's last age). */
export function sendToAcademy(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.players[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id || p.retired) return { ok: false, reason: "Not your player." };
  if (p.loanFrom) return { ok: false, reason: `${p.name} is on loan from ${world.clubs[p.loanFrom].shortName}.` };
  const age = ageOn(p.birthDate, world.meta.date);
  if (age > lastAgeFor(club)) return { ok: false, reason: `${p.name} is ${age}: too old for the academy (up to ${lastAgeFor(club)}).` };
  if (prospectsOf(world, club.id).length >= academyLimit(club)) return { ok: false, reason: `The academy is full (${academyLimit(club)} players). Promote or release someone first.` };
  delete world.players[p.id];
  p.dual = false;
  p.captain = false;
  p.shirtNumber = null;
  (world.prospects ??= {})[p.id] = p;
  if (world.userLineup) {
    world.userLineup = {
      starters: world.userLineup.starters.map((id) => (id === p.id ? "" : id)),
      bench: world.userLineup.bench.filter((id) => id !== p.id),
    };
  }
  return { ok: true, reason: `${p.name} goes back to the academy.` };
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
  if (newcomers.length) {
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
  // The press notices when a big academy signs a top teenager.
  for (const move of report.poached) {
    const p = world.prospects?.[move.playerId];
    const to = world.clubs[move.to];
    const from = world.clubs[move.from];
    if (!p || p.potential < 80) continue;
    postNews(world, {
      date: addDays(date, 2),
      category: "transfers",
      headline: `${to.shortName} sign ${from.shortName} academy talent ${p.name}`,
      body: `${to.name} have signed ${ageOn(p.birthDate, date)}-year-old ${p.name} from ${from.name}'s academy, paying €${(move.fee / 1000).toFixed(0)}K in training compensation.`,
      clubIds: [to.id, from.id],
      playerIds: [p.id],
      importance: from.id === user || to.id === user ? 3 : 1,
    });
  }
}
