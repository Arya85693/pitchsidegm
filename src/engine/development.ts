/**
 * Phase 7: player development, aging, retirement and the youth intake.
 *
 * Runs once a year, in the summer between seasons, as an end-of-season hook:
 *
 * 1. Record every active player's overall, potential and value in their history.
 * 2. Develop: each player's attributes move by an amount driven by age, room to grow
 *    (potential minus overall), professionalism, minutes played and form, plus luck.
 *    Physical attributes rise early and fall first; reading of the game ages well.
 * 3. Re-estimate potential and market value.
 * 4. Retire old players whose contracts are up (or who have no club).
 * 5. Players at computer-run clubs move on to leagues outside the game (Saudi Arabia, MLS,
 *    Turkey, lower divisions) at real rates by age, weaker players more often.
 * 6. Run the academies (academy.ts): prospects develop, the best are promoted, a new intake
 *    joins. Squads below 24 are topped up from the academy first.
 *
 * Everything draws from a random generator seeded by the save seed and the season, so
 * the same save always develops the same way.
 */
import { focusShape, intensityChange, planOf, type TrainingFocus } from "./training";
import { generatedName } from "./names";
import { postNews } from "./news";
import { postInbox } from "./inbox";
import { daysInjuredBetween, medicalOf } from "./injuries";
import { addDays, daysBetween, seasonStartYear } from "./calendar";
import { ageOn, clampRating, overall, overallAt } from "./ratings";
import { summerPassports } from "./registration";
import { createRng, hashSeed, int, next, normal, pick, weightedIndex, type Rng } from "./rng";
import type { Attributes, Club, Player, Position } from "./types";
import { ATTRIBUTE_KEYS } from "./types";
import { ACADEMY_TUNING, academySummer, isAthletic, prospectsOf } from "./academy";
import { bookTransfer } from "./finance";
import { modelValue, revalue, roundMoney } from "./value";
import type { GameWorld, SeasonRecord } from "./world";
import { newId } from "./world";
import { seasonGames } from "./formats";

export const DEVELOPMENT_TUNING = {
  /** Expected change in overall over one year, by age on 1 July. */
  ageCurve: {
    16: 6, 17: 5.5, 18: 4.8, 19: 4.2, 20: 3.5, 21: 2.8, 22: 2.1, 23: 1.5, 24: 1.0,
    25: 0.5, 26: 0.2, 27: 0, 28: -0.3, 29: -0.8, 30: -1.3, 31: -1.9, 32: -2.5,
    33: -3.1, 34: -3.7, 35: -4.3, 36: -5.0, 37: -5.7,
  } as Record<number, number>,
  /** Growth slows as a player nears their potential: full speed with this much room left. */
  fullSpeedRoom: 4,
  /** Each professionalism point above or below 10 adds this much per year. */
  perProfessionalismPoint: 0.12,
  /** Young players (23 and under) who play a lot develop faster. From 20, those who never play develop slower
   *  (younger ones are still learning in the academy and youth sides). */
  minutesBonus: 1.0,
  minutesPenalty: -0.8,
  /**
   * The season he had, against what is normal for his rating at his position (match ratings run
   * higher in some positions than others): each standard deviation above it adds this many
   * overall points, below it takes them away, within these limits. It counts in full from
   * `formApps` appearances (from 10, in part), and half for players 23 and under, whose minutes
   * already count. A standout season holds off the decline, as real ratings do: Lewandowski
   * rose at 33 after 41 goals, Benzema at 34, Salah at 32.
   */
  formPerSd: 1.3,
  formMax: [-1.5, 2.5] as [number, number],
  formApps: 25,
  formMinApps: 10,
  /** A signing who settled well (or badly) is rated up (or down) the next summer: his hidden fit
   *  (e.g. +0.07 = 7% better in matches) times this many overall points. A sharp window's signings
   *  become better players and are worth more, the way real over-achievers' squads gain value. */
  fitCarry: 20,
  /** Time out injured costs a young player (23 and under) this share of his growth: a whole
   *  season out costs 90% of it. */
  injuryGrowthLoss: 0.9,
  /** A young player (24 and under) out 120+ days in one go may have his ceiling lowered:
   *  this chance, by 2 to 5 points. */
  youngInjuryCeiling: 0.45,
  /** Busts with no injury: each summer a prospect (18 to 24, still 4+ below potential) may
   *  stall for good (focus, attitude, life off the pitch): this chance at professionalism 10,
   *  twice as likely at 0, half at 20. His ceiling drops to about where he is now. */
  bustChance: 0.012,
  /** Retiring on medical grounds without an injury (a heart condition, say): yearly chance,
   *  so about one player in the whole game every two seasons. */
  medicalRetireChance: 0.0001,
  /** The season's hidden form (a slump or a flying season, apart from ratings): most players
   *  vary a little; a few slump or fly. A long injury last season makes a slump likelier. */
  seasonForm: {
    spread: 0.012, slump: 0.07, slumpSize: [0.03, 0.05] as [number, number],
    hot: 0.05, hotSize: [0.02, 0.035] as [number, number], slumpAfterInjuryDays: 90, slumpAfterInjury: 2,
  },
  /** Spread of the yearly change (luck): young players are less predictable. */
  noiseYoung: 1.2,
  /** Academy prospects (15 to 19) keep the wider spread their intakes were fitted with (academy.ts). */
  noiseProspect: 1.8,
  /** A prospect already this good rises at most `prospectCap` a year without first-team football. */
  prospectCapFrom: 62,
  prospectCap: 5,
  noiseOld: 1.0,
  /**
   * The most a player's overall can rise in one summer, by the season he had: a big jump needs a
   * standout season. Ordinary seasons give a point or two, as real ratings move. Rows: average
   * league-and-cup match rating and appearances needed, then the cap for 22 and over / 21 and under.
   */
  growthCaps: [
    { avg: 7.6, apps: 30, cap: 5, young: 8 }, // world class: a teenager who is already one of the best (Yamal)
    { avg: 7.3, apps: 25, cap: 4, young: 6 }, // a standout season
    { avg: 7.0, apps: 20, cap: 3, young: 4 }, // a very good one
    { avg: 6.6, apps: 15, cap: 2, young: 3 }, // a regular's ordinary season
  ],
  /** Little football: at most this (a teenager still learns in the academy and youth sides: one more up to 19). */
  growthCapIdle: 1,
  /** From this age a great season holds a player up or lifts him a little, never by more than
   *  this (Benzema and Salah rose 2 in their thirties after their best seasons). */
  olderFrom: 29,
  olderCap: 2,
  /** Retirement chance by age when the contract is up or the player has no club. */
  retireChance: { 32: 0.04, 33: 0.08, 34: 0.15, 35: 0.25, 36: 0.38, 37: 0.55, 38: 0.75 } as Record<number, number>,
  /** From 35, players may also stop with a year still left on their deal, at this share of the chance. */
  retireMidContract: 0.5,
  /** Veterans announce their retirement in the spring, between these days (month-day), and the
   *  news covers players from this overall (the user always hears about his own). */
  announceFrom: "03-01",
  announceTo: "05-15",
  announceNewsFrom: 75,
  /** Free agents still unsigned a summer later leave the game (retire or move abroad) at this chance. */
  unsignedLeave: 0.6,
  /** Squads are topped up with youth players to at least this size. */
  minSquad: 24,
  /** Computer-run clubs fill their squads to this size from the academy, the way real clubs
   *  register their best teenagers: real squads average 28, and their 17- and 18-year-olds
   *  average about 57. Without it the weakest players leave and nobody low replaces them,
   *  so every rating creeps up. */
  aiSquad: 26,
  maxSquad: 32,
  /**
   * Yearly chance a player at a computer-run club moves to a league outside the game, by age (the
   * retirement age: keepers three years younger, longevity counts half), for a player at his
   * league's median overall. Each point above the median lowers it by 8%, each
   * point below raises it (a weak player drops to a lower division; a strong one stays). Fitted so
   * the number of players at each age stays like the real one season after season (scripts/sim-aging.ts).
   */
  moveOnByAge: { 17: 0.01, 21: 0.025, 24: 0.035, 27: 0.05, 29: 0.08, 31: 0.1, 33: 0.08, 35: 0.05 } as Record<number, number>,
  moveOnPerPoint: 0.08,
  /** Players sold abroad with time left on their deal fetch this share of their value. */
  moveOnFee: [0.5, 0.8] as [number, number],
  /** Computer-run clubs release their weakest players down to this size before the intake. */
  trimTo: 28,
  /** Share of the drift from the save's starting rating scale taken back each summer, and the
   *  most points a player moves for it in one summer. */
  scalePull: 1,
  scaleMaxStep: 2,
};

/** Ranks (k-th best player at a club) at which the rating scale is measured. */
export const SCALE_RANKS = [10, 25, 50, 100, 200, 400, 700, 1000, 1500, 2000, 2500, 3000, 3500, 4000];

/** The current rating scale: overall of the k-th best player at a club, at SCALE_RANKS. Each
 *  is the average of the players ranked within a quarter of k (75th to 125th for the 100th), so
 *  it moves by fractions of a point: about 40 players share each whole rating near the top, so
 *  a drift of under a point already changes how many are rated 85 or more by a third. */
export function ratingScale(world: GameWorld): number[] {
  const ovrs = Object.values(world.players).filter((p) => !p.retired && p.clubId).map(overall).sort((a, b) => b - a);
  return SCALE_RANKS.filter((k) => Math.ceil(k * 1.25) <= ovrs.length).map((k) => {
    const slice = ovrs.slice(Math.floor(k * 0.75) - 1, Math.ceil(k * 1.25));
    return Math.round((slice.reduce((a, b) => a + b, 0) / slice.length) * 100) / 100;
  });
}

/**
 * How many points a player of a given overall moves to keep the save on its starting rating
 * scale. Ratings say how good a player is compared with today's game, and the real spread
 * hardly changes from one year to the next, but the game's flows (who arrives, who leaves)
 * can push every rating up a little each year. The k-th best player should stay about as
 * good as the k-th best was at the start: the gap at each rank is pulled back by scalePull,
 * the same for everyone at that level, so who is better than whom never changes.
 */
export function scaleCorrection(world: GameWorld): (ovr: number) => number {
  const t = DEVELOPMENT_TUNING;
  const now = ratingScale(world);
  const target = (world.ratingScale ??= now);
  const pairs = now.slice(0, Math.min(now.length, target.length)).map((v, i) => [v, target[i] - v] as [number, number]);
  if (!pairs.length) return () => 0;
  return (ovr) => {
    let gap = pairs[pairs.length - 1][1];
    if (ovr >= pairs[0][0]) gap = pairs[0][1];
    else {
      for (let i = 1; i < pairs.length; i++) {
        const [hi, gHi] = pairs[i - 1];
        const [lo, gLo] = pairs[i];
        if (ovr >= lo) {
          gap = hi === lo ? gLo : gLo + ((ovr - lo) / (hi - lo)) * (gHi - gLo);
          break;
        }
      }
    }
    return Math.max(-t.scaleMaxStep, Math.min(t.scaleMaxStep, gap * t.scalePull));
  };
}

/** Move a player along the rating scale: every attribute (and potential) by the same whole
 *  number of points, rounded up or down at random so that on average it is `points`. */
export function shiftScale(p: Player, points: number, rng: Rng): void {
  const k = Math.floor(points) + (next(rng) < points - Math.floor(points) ? 1 : 0);
  if (!k) return;
  const isGk = p.positions[0] === "GK";
  for (const key of ATTRIBUTE_KEYS) if (isGk || key !== "goalkeeping") p.attrs[key] = clampRating(p.attrs[key] + k);
  p.potential = clampRating(Math.max(overall(p), p.potential + k));
}

/**
 * How strongly each attribute follows the yearly change, when growing and when declining.
 * The decline order follows the aging research (docs/Player Ratings Report.md): dribbling and
 * top speed go first, repeated sprints next, endurance slowly (total distance falls only about
 * 0.5% a year); passing, vision and reading the game hold up or improve into the early thirties.
 */
const ATTR_SHAPE: Record<keyof Attributes, { grow: number; decline: number }> = {
  pace: { grow: 1.1, decline: 1.7 },
  stamina: { grow: 1.1, decline: 1.0 },
  strength: { grow: 1.3, decline: 0.8 },
  finishing: { grow: 1.0, decline: 0.6 },
  longShots: { grow: 0.9, decline: 0.6 },
  passing: { grow: 1.0, decline: 0.2 },
  vision: { grow: 1.0, decline: 0.1 },
  crossing: { grow: 0.9, decline: 0.7 },
  dribbling: { grow: 1.0, decline: 1.5 },
  tackling: { grow: 1.0, decline: 0.8 },
  positioning: { grow: 1.0, decline: 0.2 },
  aerial: { grow: 0.9, decline: 0.7 },
  goalkeeping: { grow: 1.0, decline: 0.6 },
};

/**
 * How many years later (+) or earlier (-) each position's decline sets in. Keepers peak and fade
 * about three years later; centre-backs a year later; wingers and attacking midfielders, whose
 * game rests on dribbling and speed, a year earlier; full-backs half a year earlier.
 * Must match POSITION_AGE_OFFSET in pipeline/ratings.py.
 */
export const POSITION_AGE_OFFSET: Partial<Record<Position, number>> = {
  GK: 3, CB: 1, LW: -1, RW: -1, LM: -1, RM: -1, AM: -1, LB: -0.5, RB: -0.5, LWB: -0.5, RWB: -0.5,
};

/** Date development and ages are measured on: 1 July after the season ends. */
export function summerDate(season: string): string {
  return `${seasonStartYear(season) + 1}-07-01`;
}

export function expectedChange(age: number): number {
  const curve = DEVELOPMENT_TUNING.ageCurve;
  if (age <= 16) return curve[16];
  if (age >= 37) return curve[37];
  const lo = Math.floor(age);
  return lo === age ? curve[age] : curve[lo] + (curve[lo + 1] - curve[lo]) * (age - lo);
}

/** Growth still expected from this age on (sum of positive yearly changes). */
export function remainingGrowth(age: number): number {
  let total = 0;
  for (let a = Math.max(16, age); a <= 27; a++) total += Math.max(0, expectedChange(a));
  return total;
}

/**
 * The age on the development curve. From 24 the position moves the whole curve (keepers mature
 * and decline about three years later). A player's longevity then holds off the decline: one
 * with +3 plateaus for three extra years after 27 before fading at the usual rate; one with -2
 * starts fading two years early.
 */
export function curveAge(p: Player, age: number): number {
  if (age < 24) return age;
  const shifted = Math.max(24, age - (POSITION_AGE_OFFSET[p.positions[0]] ?? 0));
  const l = p.longevity ?? 0;
  const delay = l >= 0 ? Math.min(l, Math.max(0, shifted - 27)) : l;
  return Math.max(24, shifted - delay);
}

/** The age used for retirement: position matters fully, longevity half (the body may last, but
 *  most players still stop in their mid-thirties). */
export function retireAge(p: Player, age: number): number {
  return age - (POSITION_AGE_OFFSET[p.positions[0]] ?? 0) - (p.longevity ?? 0) / 2;
}

/** Share of the league minutes a player played this season (0 to 1). */
function minutesShare(world: GameWorld, p: Player, season: string): number {
  const league = world.leagues.find((l) => l.clubIds.includes(p.clubId ?? ""));
  const rounds = league ? seasonGames(league) : 38;
  const minutes = p.stats.filter((s) => s.season === season).reduce((n, s) => n + s.minutes, 0);
  // A dual-registered teenager plays youth football when he isn't picked: he counts as playing regularly.
  return Math.min(1, Math.max(p.dual ? 0.5 : 0, minutes / (rounds * 90)));
}

function averageRating(p: Player, season: string): number | null {
  const rows = p.stats.filter((s) => s.season === season);
  const apps = rows.reduce((n, s) => n + s.apps, 0);
  if (apps < 5) return null;
  return rows.reduce((n, s) => n + s.ratingSum, 0) / apps;
}

export interface DevelopmentChange {
  playerId: string;
  before: number;
  after: number;
}

/**
 * Growth gets harder near the top of the scale: full speed up to 76, half speed at 87,
 * a crawl in the 90s. This keeps 95+ players as rare as they are in real life.
 */
/** The fit of a signing made in the season that just ended (he showed what he can do), in overall points. */
export function settledFit(p: Player, endYear: number): number {
  const s = p.settle;
  return s && s.until >= `${endYear - 1}-07-01` && s.until <= `${endYear}-07-01` ? s.fit * DEVELOPMENT_TUNING.fitCarry : 0;
}

/** The most a player's overall may rise this summer, from his season (see DEVELOPMENT_TUNING.growthCaps). */
export function growthCap(age: number, apps: number, avg: number | null, dual = false): number {
  const t = DEVELOPMENT_TUNING;
  for (const row of t.growthCaps) {
    if (avg !== null && avg >= row.avg && apps >= row.apps) return age <= 21 ? row.young : age >= t.olderFrom ? Math.min(row.cap, t.olderCap) : row.cap;
  }
  // A dual-registered teenager plays youth football: an ordinary season's cap.
  const ordinary = t.growthCaps[t.growthCaps.length - 1];
  if (dual) return age <= 21 ? ordinary.young : ordinary.cap;
  return t.growthCapIdle + (age <= 19 ? 1 : 0);
}

export function eliteFactor(ovr: number): number {
  return Math.max(0.1, Math.min(1, (98 - ovr) / 22));
}

/**
 * The overall change one player is due this summer, before luck. `form` is his season against
 * the norm for his rating and position, in standard deviations (null with too few games): it
 * is added after the ceiling and the top-of-the-scale slowdown, which only hold back growth
 * from age, so a great season counts at any age and any level.
 */
export function plannedChange(p: Player, age: number, share: number, form: number | null, injuredShare = 0, apps = 0): number {
  const t = DEVELOPMENT_TUNING;
  const ovr = overall(p);
  let change = expectedChange(age);
  change += (p.personality.professionalism - 10) * t.perProfessionalismPoint;
  if (age <= 23) {
    if (share >= 0.5) change += t.minutesBonus;
    else if (share < 0.1 && age >= 20) change += t.minutesPenalty;
  }
  if (change > 0) {
    const room = Math.max(0, Math.min(1, (p.potential - ovr) / t.fullSpeedRoom));
    change *= room * eliteFactor(ovr);
    if (age <= 23) change *= 1 - t.injuryGrowthLoss * Math.min(1, injuredShare);
  }
  return change + seasonForm(form, apps, age);
}

/** Overall points from the season he had (see formPerSd). */
export function seasonForm(form: number | null, apps: number, age: number): number {
  const t = DEVELOPMENT_TUNING;
  if (form === null || apps < t.formMinApps) return 0;
  const weight = Math.min(1, apps / t.formApps) * (age <= 23 ? 0.5 : 1);
  return Math.max(t.formMax[0], Math.min(t.formMax[1], form * t.formPerSd)) * weight;
}

/** Position pools for judging a season: positions whose match ratings run alike. */
const FORM_POOL: Record<Position, string> = {
  GK: "GK", CB: "CB", LB: "FB", RB: "FB", LWB: "FB", RWB: "FB", DM: "DM", CM: "CM", AM: "AM",
  LM: "W", RM: "W", LW: "W", RW: "W", ST: "ST",
};

/**
 * Each player's season against the norm for his rating at his position, in standard deviations:
 * within each position pool, average match rating is fitted on overall (players with 10 or more
 * games), and his distance from that line is divided by the pool's spread.
 */
export function seasonPerformance(world: GameWorld, season: string): Map<string, { form: number; apps: number }> {
  const t = DEVELOPMENT_TUNING;
  const pools = new Map<string, { id: string; ovr: number; avg: number; apps: number }[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired) continue;
    const rows = p.stats.filter((s) => s.season === season);
    const apps = rows.reduce((n, s) => n + s.apps, 0);
    if (apps < t.formMinApps) continue;
    const avg = rows.reduce((n, s) => n + s.ratingSum, 0) / apps;
    const key = FORM_POOL[p.positions[0]];
    let list = pools.get(key);
    if (!list) pools.set(key, (list = []));
    list.push({ id: p.id, ovr: overall(p), avg, apps });
  }
  const out = new Map<string, { form: number; apps: number }>();
  for (const list of pools.values()) {
    if (list.length < 20) continue;
    const mx = list.reduce((n, x) => n + x.ovr, 0) / list.length;
    const my = list.reduce((n, x) => n + x.avg, 0) / list.length;
    const sxx = list.reduce((n, x) => n + (x.ovr - mx) ** 2, 0);
    const b = sxx > 0 ? list.reduce((n, x) => n + (x.ovr - mx) * (x.avg - my), 0) / sxx : 0;
    const res = list.map((x) => x.avg - (my + b * (x.ovr - mx)));
    const sd = Math.sqrt(res.reduce((n, r) => n + r * r, 0) / res.length) || 1;
    list.forEach((x, i) => out.set(x.id, { form: res[i] / sd, apps: x.apps }));
  }
  return out;
}

/**
 * Move a player's attributes so their overall shifts by about `change`.
 * The shape decides which attributes move most (pace goes first with age, vision last);
 * a final nudge brings the overall onto the target.
 */
export function applyChange(p: Player, change: number, rng: Rng, focus?: TrainingFocus): void {
  const isGk = p.positions[0] === "GK";
  const target = overall(p) + change;
  const attrs = { ...p.attrs };
  const keys = ATTRIBUTE_KEYS.filter((k) => isGk || k !== "goalkeeping"); // outfielders never improve in goal
  for (const key of keys) {
    const shape = (change >= 0 ? ATTR_SHAPE[key].grow : ATTR_SHAPE[key].decline) * focusShape(focus, key, change >= 0);
    attrs[key] = clampRating(Math.round(attrs[key] + change * shape + normal(rng, 0, 0.9)));
  }
  const nudge = Math.round(target - overallAt(attrs, p.positions[0]));
  if (nudge !== 0) for (const key of keys) attrs[key] = clampRating(attrs[key] + nudge);
  p.attrs = attrs;
}

/**
 * New potential. It is the scouts' estimate of a ceiling, so it mostly holds, with a little
 * noise. From 24 it is pulled towards the current overall (20% of the gap at 24, 80% at 27)
 * and from 28 it equals overall. A young player who has already reached their ceiling is
 * a breakout: the ceiling is raised by part of the growth still typical for their age.
 */
export function reestimatePotential(p: Player, age: number, rng: Rng): number {
  const ovr = overall(p);
  if (age >= 28) return ovr;
  let pot = p.potential + normal(rng, 0, age <= 21 ? 1.5 : 0.8);
  if (age >= 24) pot -= (pot - ovr) * ((age - 23) / 5);
  if (age <= 23 && ovr >= p.potential - 1) pot += remainingGrowth(age + 1) * 0.3 * eliteFactor(ovr);
  return clampRating(Math.max(ovr, Math.round(pot)));
}

/**
 * Whether a player leaves the game this summer, and why. Veterans retire, or (if still
 * good and not yet 35) usually move to a league outside the five the game covers. Free
 * agents nobody signed for a whole season retire (33 and over) or move abroad.
 */
function leaves(p: Player, age: number, endYear: number, rng: Rng): "retirement" | "abroad" | null {
  const t = DEVELOPMENT_TUNING;
  if (!p.clubId && next(rng) < t.unsignedLeave) return age >= 33 ? "retirement" : "abroad";
  const contractOver = !p.clubId || p.contract.expires <= endYear;
  const ra = Math.round(retireAge(p, age));
  if (ra < 32 || (!contractOver && ra < 35)) return null;
  let chance = t.retireChance[Math.min(38, ra)] ?? 0;
  if (!contractOver) chance *= t.retireMidContract;
  const ovr = overall(p);
  if (ovr >= 82) chance *= 0.5;
  else if (ovr < 65) chance = Math.min(1, chance * 1.6);
  if (next(rng) >= chance) return null;
  // Most good players in their early thirties keep playing somewhere else (MLS, Saudi Arabia...).
  return ra <= 34 && ovr >= 70 && next(rng) < 0.75 ? "abroad" : "retirement";
}

/** Chance a player at a computer-run club moves to a league outside the game this summer. */
export function moveOnChance(age: number, ovr: number, leagueMedian: number): number {
  const t = DEVELOPMENT_TUNING;
  const ages = Object.keys(t.moveOnByAge).map(Number).sort((a, b) => a - b);
  const band = [...ages].reverse().find((a) => age >= a) ?? ages[0];
  const factor = Math.exp(-(ovr - leagueMedian) * t.moveOnPerPoint);
  return Math.min(0.6, t.moveOnByAge[band] * Math.max(0.3, Math.min(3, factor)));
}

/** League median overall, by league id. */
function leagueMedians(world: GameWorld): Record<string, number> {
  const by: Record<string, number[]> = {};
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId) continue;
    const l = world.clubs[p.clubId]?.leagueId;
    if (l) (by[l] ??= []).push(overall(p));
  }
  const out: Record<string, number> = {};
  for (const [l, v] of Object.entries(by)) out[l] = v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
  return out;
}

// ---------------------------------------------------------------------------
// Youth intake
// ---------------------------------------------------------------------------

/** Average of (attribute minus overall) for each first position, from the players in the world. */
export function positionProfiles(players: Player[]): Record<string, Attributes> {
  const sums: Record<string, { n: number; a: Record<string, number> }> = {};
  for (const p of players) {
    const pos = p.positions[0];
    const ovr = overall(p);
    const s = (sums[pos] ??= { n: 0, a: {} });
    s.n++;
    for (const k of ATTRIBUTE_KEYS) s.a[k] = (s.a[k] ?? 0) + (p.attrs[k] - ovr);
  }
  const out: Record<string, Attributes> = {};
  for (const [pos, s] of Object.entries(sums)) {
    const a = {} as Attributes;
    for (const k of ATTRIBUTE_KEYS) a[k] = s.a[k] / s.n;
    out[pos] = a;
  }
  return out;
}

export interface NamePools {
  byNation: Record<string, { first: string[]; last: string[]; name: string }>;
}

/** First and last names by nationality, taken from the real players in the world. */
export function namePools(players: Player[]): NamePools {
  const byNation: NamePools["byNation"] = {};
  for (const p of players) {
    if (p.generated) continue;
    const parts = p.name.split(" ");
    if (parts.length !== 2) continue;
    const pool = (byNation[p.nationality] ??= { first: [], last: [], name: p.nationalityName });
    pool.first.push(parts[0]);
    // Well-known surnames would make made-up players look like relatives of stars.
    if (overall(p) < NAME_FAME && p.value < NAME_FAME_VALUE) pool.last.push(parts[1]);
  }
  for (const pool of Object.values(byNation)) if (!pool.last.length) pool.last.push(...pool.first);
  return { byNation };
}

/** Players this good (or valuable) don't lend their surnames to generated players. */
const NAME_FAME = 77;
const NAME_FAME_VALUE = 15_000_000;

const INTAKE_POSITIONS: Position[] = ["GK", "CB", "CB", "RB", "LB", "DM", "CM", "CM", "AM", "RW", "LW", "ST", "ST"];

/** Nationalities a club's academy recruits from: mostly home, some from the league's mix. */
export function academyNation(world: GameWorld, club: Club, pools: NamePools, rng: Rng): string {
  if (next(rng) < 0.72 && pools.byNation[club.country]) return club.country;
  const leaguePlayers = Object.values(world.players).filter(
    (p) => !p.retired && p.clubId && world.clubs[p.clubId]?.leagueId === club.leagueId,
  );
  const options = leaguePlayers.map((p) => p.nationality).filter((n) => pools.byNation[n]);
  return options.length ? pick(rng, options) : club.country;
}

export function youthPlayer(
  world: GameWorld,
  club: Club,
  position: Position,
  profiles: Record<string, Attributes>,
  pools: NamePools,
  taken: Set<string>,
  rng: Rng,
): Player {
  const startYear = seasonStartYear(world.meta.season) + 1;
  const age = next(rng) < 0.5 ? 18 : 17;
  const birthDate = `${startYear - age}-${String(int(rng, 1, 12)).padStart(2, "0")}-${String(int(rng, 1, 28)).padStart(2, "0")}`;
  // Better clubs run better academies. Reputation 40..100 maps to current level ~50..62.
  const quality = Math.max(0, Math.min(1, (club.reputation - 40) / 60));
  const current = Math.round(50 + quality * 12 + normal(rng, 0, 4));
  // Potential: most graduates top out as squad players, a few become stars.
  const roll = next(rng);
  const potBase = roll < 0.07 ? 88 : roll < 0.27 ? 82 : roll < 0.62 ? 76 : 69;
  const potential = clampRating(Math.max(current + 8, Math.round(potBase + quality * 5 + normal(rng, 0, 3.5))));

  const profile = profiles[position] ?? profiles.CM;
  const attrs = {} as Attributes;
  for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(Math.round(current + profile[k] + normal(rng, 0, 4)));
  // Athletic Club's squad is filled from the Basque Country (academy.ts).
  const nation = isAthletic(club) && pools.byNation.ESP ? "ESP" : academyNation(world, club, pools, rng);
  const pool = pools.byNation[nation] ?? Object.values(pools.byNation)[0];
  const name = generatedName(nation, pool, taken, rng, isAthletic(club) ? "basque" : undefined);
  taken.add(name);

  const player: Player = {
    id: newId(world, "g"),
    name,
    birthDate,
    nationality: nation,
    nationalityName: pool.name,
    height: Math.round(normal(rng, position === "GK" ? 189 : position === "CB" ? 186 : 179, 5)),
    positions: [position],
    clubId: club.id,
    shirtNumber: null,
    attrs,
    potential,
    personality: {
      loyalty: clampTrait(normal(rng, 13, 3.5)),
      ambition: clampTrait(normal(rng, 11, 4)),
      professionalism: clampTrait(normal(rng, 11, 4)),
    },
    // Ages like anyone else: the usual spread of 2 years either way.
    longevity: Math.round(Math.max(-4, Math.min(6, normal(rng, 0, 2))) * 10) / 10,
    contract: { wage: roundMoney(1500 + Math.max(0, potential - 65) * 400), expires: startYear + 3 },
    value: 0,
    injury: null,
    morale: 70,
    condition: 100,
    joined: `${startYear}-07-01`,
    academy: true,
    trainedAt: club.id,
    trainedIn: club.country,
    basque: isAthletic(club) || undefined,
    captain: false,
    generated: true,
    loanFrom: null,
    transferStatus: "none",
    stats: [],
  };
  // Correct the overall so it lands on the intended level for the position.
  const drift = current - overallAt(player.attrs, position);
  if (drift !== 0) for (const k of ATTRIBUTE_KEYS) attrs[k] = clampRating(attrs[k] + drift);
  player.value = roundMoney(modelValue(overall(player), age, potential, club.leagueId));
  return player;
}

export function clampTrait(n: number): number {
  return Math.max(1, Math.min(20, Math.round(n)));
}

export function freeShirtNumber(squad: Player[]): number {
  const used = new Set(squad.map((p) => p.shirtNumber));
  for (let n = 30; n < 99; n++) if (!used.has(n)) return n;
  return 99;
}

/** Position the squad is shortest of, so intakes fill real gaps. */
function neededPosition(squad: Player[], rng: Rng): Position {
  const want: Record<string, number> = { GK: 3, DEF: 8, MID: 8, ATT: 5 };
  const have: Record<string, number> = { GK: 0, DEF: 0, MID: 0, ATT: 0 };
  for (const p of squad) {
    const pos = p.positions[0];
    const group = pos === "GK" ? "GK" : ["RB", "CB", "LB", "RWB", "LWB"].includes(pos) ? "DEF" : ["DM", "CM", "AM", "RM", "LM"].includes(pos) ? "MID" : "ATT";
    have[group]++;
  }
  const gaps = Object.entries(want).map(([g, n]) => Math.max(0, n - have[g]));
  const i = weightedIndex(rng, gaps);
  if (i < 0) return pick(rng, INTAKE_POSITIONS);
  const group = Object.keys(want)[i];
  const options = INTAKE_POSITIONS.filter((p) => {
    if (group === "GK") return p === "GK";
    if (group === "DEF") return ["CB", "RB", "LB"].includes(p);
    if (group === "MID") return ["DM", "CM", "AM"].includes(p);
    return ["RW", "LW", "ST"].includes(p);
  });
  return pick(rng, options);
}

// ---------------------------------------------------------------------------
// The yearly hook
// ---------------------------------------------------------------------------

export interface SummerReport {
  season: string;
  risers: DevelopmentChange[];
  fallers: DevelopmentChange[];
  retired: string[];
  /** Moved to leagues outside the game (also listed in `retired`). */
  movedOn: string[];
  released: string[];
  intake: string[];
}

/** How much a club wants to keep a player: ability, plus youth promise, minus age. */
export function keepScore(p: Player, age: number): number {
  const ovr = overall(p);
  const old = retireAge(p, age);
  return ovr + (age <= 21 ? (p.potential - ovr) * 0.35 : 0) - (old >= 32 ? (old - 31) : 0);
}

export function developWorld(world: GameWorld, record: SeasonRecord): SummerReport {
  const season = record.season;
  const t = DEVELOPMENT_TUNING;
  const rng = createRng(hashSeed(world.meta.seed, "summer", season));
  const date = summerDate(season);
  const endYear = seasonStartYear(season) + 1;
  const changes: DevelopmentChange[] = [];
  const retired: string[] = [];
  const movedOn: string[] = [];
  const medians = leagueMedians(world);
  const rescale = scaleCorrection(world);
  // Judged before anyone ages or moves: each player's season against the norm for his rating.
  const performance = seasonPerformance(world, season);

  for (const p of Object.values(world.players)) {
    if (p.retired) continue;
    const age = ageOn(p.birthDate, date);
    const before = overall(p);
    const beforePotential = p.potential;
    (p.history ??= []).push({ season, clubId: p.clubId, overall: before, potential: p.potential, value: p.value });

    const league = p.clubId ? world.clubs[p.clubId]?.leagueId ?? null : null;
    if (!p.medical?.retiring && p.clubId && next(rng) < t.medicalRetireChance) medicalOf(p).retiring = "condition";
    const forced = p.medical?.retiring;
    let reason = forced ? "retirement" : leaves(p, age, endYear, rng);
    // A veteran's decision was made in the spring: he retires if he announced it, and not otherwise
    // (he may still move abroad).
    const plan = p.retirePlan?.season === season ? p.retirePlan : null;
    if (!forced && plan) reason = plan.retire ? "retirement" : reason === "retirement" ? null : reason;
    if (forced) medicalRetirementNews(world, p, forced, age, date);
    if (reason) {
      p.retired = season;
      p.leftFor = reason;
      p.clubId = null;
      p.shirtNumber = null;
      p.transferStatus = "none";
      p.captain = false;
      retired.push(p.id);
      continue;
    }

    // Back towards the save's rating scale first (players at clubs and free agents alike).
    shiftScale(p, rescale(before), rng);
    const onScale = overall(p);
    const seasonFrom = `${endYear - 1}-07-01`;
    const injuredShare = daysInjuredBetween(p, seasonFrom, date) / 300;
    const perf = performance.get(p.id);
    const planned = plannedChange(p, curveAge(p, age), minutesShare(world, p, season), perf?.form ?? null, injuredShare, perf?.apps ?? 0) + settledFit(p, endYear);
    const noise = normal(rng, 0, age <= 23 ? t.noiseYoung : t.noiseOld);
    // At the user's club, his training: how hard the squad works, and what he works on (training.ts).
    const focus = planOf(world, p)?.focus;
    applyChange(p, intensityChange(world, p, age, planned) + noise, rng, focus);
    // No big jump without the season to back it up.
    const apps = p.stats.filter((s) => s.season === season).reduce((n, s) => n + s.apps, 0);
    const cap = growthCap(age, apps, averageRating(p, season), p.dual);
    // The scale correction isn't growth: the cap counts from after it.
    const rise = overall(p) - onScale;
    if (rise > cap) applyChange(p, cap - rise, rng, focus);
    // "Never the same" after a long injury: a few points gone, and the decline comes sooner.
    const setback = p.medical?.setback ?? 0;
    if (setback > 0) {
      applyChange(p, -setback, rng);
      p.longevity = Math.round(((p.longevity ?? 0) - setback / 4) * 10) / 10;
      p.medical!.setback = 0;
    }
    p.potential = reestimatePotential(p, curveAge(p, age), rng);
    lowerCeiling(p, age, seasonFrom, date, rng);
    p.seasonForm = drawSeasonForm(p, seasonFrom, date, rng);
    p.value = revalue(p, date, { overall: before, potential: beforePotential, age: age - 1 }, league);
    changes.push({ playerId: p.id, before, after: overall(p) });

    // A move to a league outside the game. Never the user's players, players on loan, or a
    // player who arrived in the last year.
    const club = p.clubId ? world.clubs[p.clubId] : null;
    if (club && club.id !== world.meta.userClubId && !p.loanFrom && p.joined < addDays(date, -365) &&
        next(rng) < moveOnChance(Math.round(retireAge(p, age)), overall(p), medians[club.leagueId] ?? overall(p))) {
      const [lo, hi] = t.moveOnFee;
      const fee = p.contract.expires > endYear ? roundMoney(p.value * (lo + next(rng) * (hi - lo))) : 0;
      if (fee > 0) bookTransfer(world, null, club.id, fee);
      (world.transfers ??= []).push({ date: world.meta.date, season, playerId: p.id, fromClubId: club.id, toClubId: null, fee, wage: 0, kind: "abroad" });
      p.retired = season;
      p.leftFor = "abroad";
      p.clubId = null;
      p.shirtNumber = null;
      p.transferStatus = "none";
      p.captain = false;
      movedOn.push(p.id);
    }
  }

  // Computer-run clubs release their weakest players when the squad is too big.
  // The user's squad is never touched: that is the user's call.
  const released: string[] = [];
  for (const club of Object.values(world.clubs)) {
    if (club.id === world.meta.userClubId) continue;
    const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired && !p.loanFrom);
    if (squad.length <= t.trimTo) continue;
    squad.sort((a, b) => keepScore(a, ageOn(a.birthDate, date)) - keepScore(b, ageOn(b.birthDate, date)));
    for (const p of squad.slice(0, squad.length - t.trimTo)) {
      p.clubId = null;
      p.shirtNumber = null;
      p.captain = false;
      p.transferStatus = "none";
      p.contract = { ...p.contract, expires: endYear };
      released.push(p.id);
    }
  }

  // Academies: development, promotions and a new intake (academy.ts).
  const academy = academySummer(world, date);
  summerPassports(world, createRng(hashSeed(world.meta.seed, `passports${date}`)));
  const intake = [...academy.promoted];

  // Squads still short of players: the academy's best step up first, then (if the academy is
  // empty) a generated youth player. Profiles and names come from this world's own players.
  const active = Object.values(world.players).filter((p) => !p.retired);
  const profiles = positionProfiles(active);
  const pools = namePools(active);
  const taken = new Set(active.map((p) => p.name));
  for (const club of Object.values(world.clubs)) {
    const squad = active.filter((p) => p.clubId === club.id && !p.loanFrom);
    const short = (club.id === world.meta.userClubId ? t.minSquad : t.aiSquad) - squad.length;
    if (short <= 0) continue;
    let keepers = squad.filter((p) => p.positions[0] === "GK").length;
    const best = prospectsOf(world, club.id)
      .filter((p) => ageOn(p.birthDate, date) >= 17)
      .sort((a, b) => overall(b) - overall(a))
      .filter((p) => p.positions[0] !== "GK" || keepers++ < ACADEMY_TUNING.maxKeepers)
      .slice(0, short);
    for (const p of best) {
      delete world.prospects![p.id];
      p.contract = { wage: roundMoney(1500 + Math.max(0, p.potential - 65) * 400), expires: endYear + 3 };
      p.joined = date;
      p.shirtNumber = freeShirtNumber(squad);
      p.value = roundMoney(modelValue(overall(p), ageOn(p.birthDate, date), p.potential, club.leagueId));
      world.players[p.id] = p;
      squad.push(p);
      intake.push(p.id);
    }
    for (let i = best.length; i < short; i++) {
      const youth = youthPlayer(world, club, neededPosition(squad, rng), profiles, pools, taken, rng);
      youth.shirtNumber = freeShirtNumber(squad);
      world.players[youth.id] = youth;
      squad.push(youth);
      intake.push(youth.id);
    }
  }

  changes.sort((a, b) => b.after - b.before - (a.after - a.before));
  const report: SummerReport = {
    season,
    risers: changes.filter((c) => c.after > c.before).slice(0, 25),
    fallers: changes.filter((c) => c.after < c.before).slice(-25).reverse(),
    retired: [...retired, ...movedOn],
    movedOn,
    released,
    intake,
  };
  summerNews(world, report, changes);
  return report;
}

function summerNews(world: GameWorld, report: SummerReport, changes: DevelopmentChange[]): void {
  const userClub = world.meta.userClubId;
  const date = addDays(world.meta.date, 1);
  const name = (id: string) => world.players[id]?.name ?? "Unknown";
  const mine = changes.filter((c) => world.players[c.playerId]?.clubId === userClub);
  const up = mine.filter((c) => c.after > c.before).sort((a, b) => b.after - b.before - (a.after - a.before)).slice(0, 5);
  const down = mine.filter((c) => c.after < c.before).sort((a, b) => a.after - a.before - (b.after - b.before)).slice(0, 5);
  const fmt = (c: DevelopmentChange) => `${name(c.playerId)} ${c.before} → ${c.after}`;
  if (up.length || down.length) {
    pushNews(world, {
      date,
      category: "club",
      headline: "Pre-season report: who kicked on over the summer",
      body:
        (up.length ? `Improved: ${up.map(fmt).join(", ")}.` : "Nobody took a big step forward.") +
        (down.length ? ` Slipped: ${down.map(fmt).join(", ")}.` : ""),
      clubIds: [userClub],
      playerIds: [...up, ...down].map((c) => c.playerId),
      importance: 2,
    });
  }

  const myYouth = report.intake.filter((id) => world.players[id].clubId === userClub);
  if (myYouth.length) {
    const best = [...myYouth].sort((a, b) => world.players[b].potential - world.players[a].potential)[0];
    pushNews(world, {
      date,
      category: "club",
      headline: myYouth.length === 1 ? "Academy graduate joins the first-team squad" : `${myYouth.length} academy graduates join the first-team squad`,
      body: `${myYouth.map((id) => `${name(id)} (${world.players[id].positions[0]})`).join(", ")} step up from the academy. Coaches rate ${name(best)} the most promising.`,
      clubIds: [userClub],
      playerIds: myYouth,
      importance: 2,
    });
  }

  const notable = report.retired
    .map((id) => world.players[id])
    .filter((p) => p.history?.length && (p.history[p.history.length - 1].overall >= 78 || p.history.some((h) => h.clubId === userClub)))
    .sort((a, b) => (b.history!.at(-1)!.overall) - (a.history!.at(-1)!.overall))
    .slice(0, 8);
  for (const p of notable) {
    const apps = p.stats.reduce((n, s) => n + s.apps, 0);
    const goals = p.stats.reduce((n, s) => n + s.goals, 0);
    const lastClubId = [...p.history!].reverse().find((h) => h.clubId)?.clubId ?? "";
    const lastClub = world.clubs[lastClubId];
    const abroad = p.leftFor === "abroad";
    pushNews(world, {
      date,
      category: abroad ? "transfers" : "club",
      headline: abroad ? `${p.name} leaves for a club abroad` : `${p.name} announces retirement`,
      body: abroad
        ? `${p.name}${lastClub ? `, last at ${lastClub.name},` : ""} has signed for a club outside Europe's top five leagues.`
        : `${p.name}${lastClub ? `, last at ${lastClub.name},` : ""} hangs up their boots${apps ? ` with ${apps} league appearances and ${goals} goals on record` : ""}.`,
      clubIds: lastClub ? [lastClub.id] : [],
      playerIds: [p.id],
      importance: p.history!.some((h) => h.clubId === userClub) ? 3 : 1,
    });
  }
}

/**
 * A young player's ceiling can drop: after a long injury (out 120+ days in one go, 24 and
 * under), or as a bust with no injury at all, likelier with low professionalism.
 */
function lowerCeiling(p: Player, age: number, from: string, to: string, rng: Rng): void {
  const t = DEVELOPMENT_TUNING;
  if (age > 24) return;
  const ovr = overall(p);
  const long = (p.medical?.log ?? []).some((r) => r.from >= from && r.from < to && r.days >= 120);
  if (long && next(rng) < t.youngInjuryCeiling) {
    p.potential = clampRating(Math.max(ovr, p.potential - int(rng, 2, 5)));
  }
  if (age >= 18 && p.potential - ovr >= 4) {
    const attitude = Math.max(0.5, Math.min(2, 1 + (10 - p.personality.professionalism) / 10));
    if (next(rng) < t.bustChance * attitude) p.potential = clampRating(ovr + int(rng, 0, 2));
  }
}

/** Next season's hidden form: 1 for most, a slump or a flying season for a few. */
function drawSeasonForm(p: Player, from: string, to: string, rng: Rng): number {
  const f = DEVELOPMENT_TUNING.seasonForm;
  const injured = daysInjuredBetween(p, from, to) >= f.slumpAfterInjuryDays;
  const roll = next(rng);
  const slump = f.slump * (injured ? f.slumpAfterInjury : 1);
  let form = 1 + normal(rng, 0, f.spread);
  if (roll < slump) form -= f.slumpSize[0] + next(rng) * (f.slumpSize[1] - f.slumpSize[0]);
  else if (roll < slump + f.hot) form += f.hotSize[0] + next(rng) * (f.hotSize[1] - f.hotSize[0]);
  return Math.round(form * 1000) / 1000;
}

function medicalRetirementNews(world: GameWorld, p: Player, why: "injury" | "condition", age: number, date: string): void {
  const club = p.clubId ? world.clubs[p.clubId] : null;
  if (!club) return;
  const ours = club.id === world.meta.userClubId;
  if (!ours && overall(p) < 72) return;
  pushNews(world, {
    date,
    category: "club",
    headline: `${p.name} forced to retire at ${age}`,
    body: why === "injury"
      ? `${p.name} has retired after failing to recover from a serious injury. ${club.name} paid tribute to him.`
      : `${p.name} has retired on medical advice after a condition was found in tests. ${club.name} paid tribute to him.`,
    clubIds: [club.id],
    playerIds: [p.id],
    importance: ours ? 3 : 2,
  });
}

/**
 * Spring: veterans decide whether this season is their last, and those who stop say so, as real
 * players do (most between March and May). Each player at a club old enough to think about it
 * decides on his own day in the window, with the same chances the summer uses; the summer then
 * keeps to it. The user hears about his own players, everyone about the best.
 */
export function retirementAnnouncements(world: GameWorld, date: string): void {
  const t = DEVELOPMENT_TUNING;
  const season = world.meta.season;
  const endYear = seasonStartYear(season) + 1;
  const from = `${endYear}-${t.announceFrom}`;
  const window = daysBetween(from, `${endYear}-${t.announceTo}`) + 1;
  const offset = daysBetween(from, date);
  if (offset < 0 || offset >= window) return;
  const summer = summerDate(season);
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId || p.loanFrom || p.retirePlan?.season === season) continue;
    const age = ageOn(p.birthDate, summer);
    if (retireAge(p, age) < 31.5) continue;
    // His day in the window.
    if (hashSeed(p.id, season) % window !== offset) continue;
    const rng = createRng(hashSeed(world.meta.seed, "retire-plan", p.id, season));
    // Leaving for another league isn't announced in the spring: only stopping is.
    const retire = leaves(p, age, endYear, rng) === "retirement";
    p.retirePlan = { season, retire };
    if (retire) announceRetirement(world, p, age, date);
  }
}

function announceRetirement(world: GameWorld, p: Player, age: number, date: string): void {
  const club = world.clubs[p.clubId!];
  if (!club) return;
  const ours = club.id === world.meta.userClubId;
  const body = `${p.name} (${age}) will retire at the end of the season, his last at ${club.name}.`;
  if (ours) {
    postInbox(world, {
      key: `retiring:${p.id}:${world.meta.season}`, date, kind: "club",
      title: `${p.name} will retire at the end of the season`,
      body: `${p.name} has told you this season will be his last: he retires when it ends, so he won't sign a new contract. Plan for next season without him.`,
      playerIds: [p.id], clubIds: [club.id], link: { to: `/player/${p.id}`, label: "His profile" },
    });
  }
  if (!ours && overall(p) < DEVELOPMENT_TUNING.announceNewsFrom) return;
  pushNews(world, {
    date, category: "club",
    headline: `${p.name} to retire at the end of the season`,
    body, clubIds: [club.id], playerIds: [p.id], importance: ours ? 3 : 2,
  });
}

function pushNews(world: GameWorld, item: Omit<GameWorld["news"][number], "id">): void {
  postNews(world, item);
}
