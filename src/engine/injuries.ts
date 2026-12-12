/**
 * Injuries: what kind, how long, who is at risk, and what a long one costs.
 *
 * Real targets (docs/Injury Report.md):
 * - A top-flight club has about 45 time-loss injuries a season (UEFA Elite Club Injury Study:
 *   44.6 per team-season; Howden: about 43 per club in the top five leagues).
 * - Matches are about 7 times as risky per hour as training (23.8 vs 3.4 per 1000 h), and
 *   matches and training each give about half of all injuries.
 * - About 37% of injuries keep a player out a week or less, 43% one to four weeks, 20% longer.
 * - Muscle injuries are 40-46% of all, hamstrings alone about a fifth.
 * - The more injury-prone of two random players typically gets hurt 1.8 times as often.
 * - A match two or three days after the last one carries about 40% more injuries.
 * - About one hamstring injury in six is a recurrence, most within two months of the return.
 *
 * Where an injury happens: the match engine rolls contact injuries in tackles and fouls and
 * non-contact (muscle) injuries each minute, rising as a player tires; the season loop rolls
 * training injuries each day. This module decides the type and length of each and keeps the
 * medical record that makes some players injury-prone.
 */
import { addDays, daysBetween } from "./calendar";
import { ageOn } from "./ratings";
import { clampRating } from "./ratings";
import { hashSeed, createRng, int, next, normal, weightedIndex, pick, type Rng } from "./rng";
import type { InjuryType, Medical, Player } from "./types";
import type { InjuryRisk } from "./match/types";

export const INJURY_TUNING = {
  /** Non-contact injury chance per player-minute in a match at typical risk and full condition. */
  musclePerMinute: 0.00015,
  /** Fatigue: the non-contact chance rises by this share for each 10 condition points under 75. */
  fatiguePer10: 0.3,
  /** Contact injury chance per player in a tackle or a foul. */
  contactPerDuel: 0.0056,
  /** Training injury chance per player per day at typical risk (about half of all injuries). */
  trainingPerDay: 0.0025,
  /** Minor knocks (a week or less, not a recurrence) the player plays through: he trains lightly
   *  and stays available. Medical staff count them (UEFA: about 45 injuries a club-season, 37% a
   *  week or less), but public records show about 4.8 absences of a week or less a club-season
   *  (top five leagues, 2020/21-2024/25) against 17 here before. */
  playThrough: 0.72,
  /** …and knocks of 8 to 10 days, this share (public records: 2.7 a club-season). */
  playThroughShort: 0.5,
  /** Illness chance per player per day (twice this from December to February). */
  illnessPerDay: 0.0005,
  /** Share of training injuries that come from contact. */
  trainingContact: 0.2,
  /** Recent injury days add this much risk per 100 days (capped at `recentCap` hundred days). */
  recentWeight: 0.3,
  recentCap: 3,
  /** Recent injury days halve every this many days. */
  recentHalfLife: 365,
  /** Days since his last match: 3 or fewer and 4 raise non-contact risk in the match. */
  congestion: { 2: 1.4, 3: 1.35, 4: 1.1 } as Record<number, number>,
  /** Workload: recent match minutes, halving every `loadHalfLife` days. A regular playing once
   *  a week carries about 230 at most; every game twice a week about 420. Above `loadFrom`, non-contact
   *  risk rises by `loadPer100` for each 100 more (overuse), up to `loadMax`. */
  loadHalfLife: 10,
  loadFrom: 200,
  loadPer100: 0.3,
  loadMax: 1.4,
  /** Non-contact risk rises this much per year over 29; lay-offs lengthen this much per year over 28. */
  agePerYear: 0.04,
  ageLayoffPerYear: 0.02,
  /** Re-injury window after a muscle injury: extra risk at the return, fading to nothing. */
  reinjuryDays: 60,
  reinjuryBoost: 1.0,
  /** Share of injuries in the window that are the same injury again; recurrences last longer. */
  reinjurySame: 0.5,
  reinjuryLonger: 1.25,
  /** Condition on the day he is back: 100 minus this per day out, at most `returnMaxLoss`. */
  returnLossPerDay: 0.35,
  returnMaxLoss: 35,
  /** Match sharpness after a long lay-off (this many days or more): a small match-day handicap,
   *  in percent, by days out (the longest that applies). It comes back with minutes played
   *  (`sharpnessPer90` a full match) and slowly in training (`sharpnessPerDay`). */
  sharpnessFrom: 28,
  sharpnessLoss: [[90, 4], [60, 3], [28, 2]] as [number, number][],
  sharpnessPer90: 1,
  sharpnessPerDay: 0.1,
  /** A long injury (this many days) can take pace and stamina away for good... */
  lastingFrom: 120,
  /** ...with this chance at 26 and under, rising per year over 26, capped. */
  lastingBase: 0.1,
  lastingPerYear: 0.06,
  lastingMax: 0.6,
  /** After a long injury to a joint or bone (knee, ankle, Achilles, foot): this chance that it
   *  stays a weak spot, raising his fragility by `weakSpot` for good. */
  weakSpotChance: 0.25,
  weakSpot: 1.15,
  /** "Never the same": after a long injury, this chance at 26 and under, rising per year over
   *  26 and capped, that he loses 3 to 7 overall points and starts to decline earlier. Most
   *  players come back as good as before. */
  neverSameBase: 0.03,
  neverSamePerYear: 0.01,
  neverSameMax: 0.12,
  /** Forced to retire: only after an injury of this many days, at this tiny chance (higher
   *  with age), so about one player in the whole world a season. */
  retireFrom: 200,
  retireChance: 0.003,
  retirePerYear: 0.3,
  /** Spread of fragility (log scale) for players with no record (youth intake, unmatched). */
  unknownSpread: 0.45,
  /** Injuries kept on the player's record. */
  logLength: 8,
};

/** One diagnosis within a kind of injury, with its own share and length. */
interface Variant {
  name: string;
  /** Share within its kind. */
  weight: number;
  /** Share that is minor (a week or less). */
  minor: number;
  /** Median and log spread of days out for the rest. */
  median: number;
  spread: number;
  /** Muscle injuries are named by how bad they are: [tight, strain, tear] and the tear's length. */
  grades?: [string, string, string];
  severeFrom?: number;
  /** Several names for the same kind of injury (fractures to the face, say). */
  names?: string[];
}

interface Kind {
  type: InjuryType;
  /** Share of all injuries (the weights need not add to 100). */
  share: number;
  /** Share of this injury that comes from contact. */
  contact: number;
  muscle: boolean;
  variants: Variant[];
}

const graded = (grades: [string, string, string], minor: number, median: number, spread: number, severeFrom = 42): Variant =>
  ({ name: grades[1], weight: 1, minor, median, spread, grades, severeFrom });

/**
 * The catalogue. Shares of each kind follow the UEFA study (muscle about 44% of all injuries,
 * hamstrings about a fifth, contusions about 15%); each diagnosis's share within its kind and
 * its length (median and spread of the longer cases) follow real recorded injuries since 2018
 * (pipeline/injury_history.py; docs/Injury Report.md lists them).
 */
export const CATALOGUE: Kind[] = [
  { type: "hamstring", share: 15, contact: 0.05, muscle: true, variants: [graded(["Tight hamstring", "Hamstring strain", "Torn hamstring"], 0.3, 20, 0.55)] },
  { type: "groin", share: 7, contact: 0.15, muscle: true, variants: [
    { ...graded(["Adductor tightness", "Adductor strain", "Torn adductor"], 0.4, 17, 0.7), weight: 85 },
    { name: "Pubalgia", weight: 10, minor: 0, median: 40, spread: 0.9 },
    { name: "Hernia surgery", weight: 5, minor: 0, median: 55, spread: 0.5 },
  ] },
  { type: "calf", share: 5, contact: 0.1, muscle: true, variants: [graded(["Calf tightness", "Calf strain", "Torn calf muscle"], 0.4, 18, 0.6)] },
  { type: "thigh", share: 4.5, contact: 0.2, muscle: true, variants: [
    { ...graded(["Tight thigh", "Thigh strain", "Torn quadriceps"], 0.45, 16, 0.7), weight: 70 },
    { name: "Hip flexor strain", weight: 30, minor: 0.4, median: 16, spread: 0.7 },
  ] },
  { type: "muscle", share: 4, contact: 0.1, muscle: true, variants: [graded(["Muscle fatigue", "Muscle injury", "Torn muscle fibre"], 0.5, 16, 0.6, 35)] },
  { type: "knock", share: 15, contact: 0.95, muscle: false, variants: [
    { name: "Knock", weight: 50, minor: 0.7, median: 10, spread: 0.5 },
    { name: "Dead leg", weight: 20, minor: 0.6, median: 10, spread: 0.5 },
    { name: "Bruised ribs", weight: 8, minor: 0.3, median: 14, spread: 0.6 },
    { name: "Bone bruise", weight: 10, minor: 0.2, median: 15, spread: 0.6 },
    { name: "Foot bruise", weight: 12, minor: 0.6, median: 10, spread: 0.6 },
  ] },
  { type: "ankle", share: 9, contact: 0.55, muscle: false, variants: [
    { name: "Twisted ankle", weight: 30, minor: 0.8, median: 10, spread: 0.5 },
    { name: "Ankle sprain", weight: 40, minor: 0.35, median: 18, spread: 0.8 },
    { name: "Torn ankle ligaments", weight: 20, minor: 0, median: 32, spread: 0.7 },
    { name: "Syndesmosis tear", weight: 10, minor: 0, median: 66, spread: 0.5 },
  ] },
  { type: "knee", share: 7, contact: 0.5, muscle: false, variants: [
    { name: "Knee knock", weight: 25, minor: 0.6, median: 13, spread: 0.7 },
    { name: "Knee sprain", weight: 25, minor: 0.45, median: 18, spread: 0.7 },
    { name: "Medial ligament tear", weight: 25, minor: 0, median: 40, spread: 0.6 },
    { name: "Lateral ligament tear", weight: 8, minor: 0, median: 52, spread: 0.9 },
    { name: "Patellar tendinopathy", weight: 12, minor: 0.3, median: 30, spread: 1.0 },
    { name: "Cartilage damage", weight: 5, minor: 0, median: 185, spread: 0.6 },
  ] },
  { type: "acl", share: 1, contact: 0.3, muscle: false, variants: [
    { name: "Cruciate ligament tear", weight: 85, minor: 0, median: 235, spread: 0.22 },
    { name: "Partial cruciate ligament tear", weight: 15, minor: 0, median: 60, spread: 0.4 },
  ] },
  { type: "meniscus", share: 1.5, contact: 0.3, muscle: false, variants: [
    { name: "Meniscus injury", weight: 60, minor: 0.1, median: 35, spread: 0.6 },
    { name: "Meniscus tear", weight: 40, minor: 0, median: 70, spread: 0.5 },
  ] },
  { type: "achilles", share: 1.2, contact: 0.05, muscle: false, variants: [
    { name: "Achilles tendinopathy", weight: 80, minor: 0.3, median: 22, spread: 0.9 },
    { name: "Achilles tendon rupture", weight: 20, minor: 0, median: 204, spread: 0.3 },
  ] },
  { type: "foot", share: 3.5, contact: 0.5, muscle: false, variants: [
    { name: "Broken metatarsal", weight: 20, minor: 0, median: 84, spread: 0.4 },
    { name: "Toe injury", weight: 20, minor: 0.35, median: 24, spread: 0.7 },
    { name: "Plantar fasciitis", weight: 20, minor: 0.3, median: 22, spread: 0.9 },
    { name: "Foot injury", weight: 40, minor: 0.4, median: 20, spread: 0.8 },
  ] },
  { type: "back", share: 4, contact: 0.2, muscle: false, variants: [
    { name: "Back spasms", weight: 45, minor: 0.6, median: 12, spread: 0.8 },
    { name: "Back injury", weight: 30, minor: 0.35, median: 22, spread: 0.9 },
    { name: "Hip injury", weight: 20, minor: 0.45, median: 16, spread: 0.9 },
    { name: "Herniated disc", weight: 5, minor: 0, median: 91, spread: 0.6 },
  ] },
  { type: "fracture", share: 2, contact: 0.9, muscle: false, variants: [
    { name: "Broken collarbone", weight: 15, minor: 0, median: 61, spread: 0.45 },
    { name: "Broken rib", weight: 20, minor: 0, median: 20, spread: 0.6 },
    { name: "Facial fracture", weight: 25, minor: 0, median: 19, spread: 0.7, names: ["Broken nose", "Fractured cheekbone", "Broken jaw", "Fractured eye socket"] },
    { name: "Broken hand", weight: 20, minor: 0, median: 33, spread: 0.6, names: ["Broken hand", "Broken finger", "Broken thumb"] },
    { name: "Broken arm", weight: 8, minor: 0, median: 59, spread: 0.6, names: ["Broken arm", "Broken wrist"] },
    { name: "Broken fibula", weight: 8, minor: 0, median: 113, spread: 0.5 },
    { name: "Broken leg", weight: 4, minor: 0, median: 166, spread: 0.5 },
  ] },
  { type: "head", share: 1.8, contact: 1, muscle: false, variants: [
    { name: "Concussion", weight: 60, minor: 0.3, median: 12, spread: 0.5 },
    { name: "Head knock", weight: 30, minor: 0.8, median: 8, spread: 0.5 },
    { name: "Facial cut", weight: 10, minor: 0.9, median: 7, spread: 0.5 },
  ] },
  { type: "upper", share: 2.5, contact: 0.85, muscle: false, variants: [
    { name: "Shoulder injury", weight: 55, minor: 0.4, median: 24, spread: 0.9 },
    { name: "Dislocated shoulder", weight: 15, minor: 0, median: 85, spread: 0.6 },
    { name: "Elbow injury", weight: 15, minor: 0.4, median: 25, spread: 0.8, names: ["Elbow injury", "Wrist injury"] },
    { name: "Hand injury", weight: 15, minor: 0.5, median: 20, spread: 0.8, names: ["Hand injury", "Finger injury"] },
  ] },
];

/**
 * Illness: not an injury, so it doesn't make a player more injury-prone, but it keeps him out
 * (about one absence in ten in the real records). Twice as common in December to February.
 */
export const ILLNESS: Variant[] = [
  { name: "Ill", weight: 55, minor: 0.75, median: 9, spread: 0.4, names: ["Ill", "Flu", "Cold", "Fever"] },
  { name: "Virus", weight: 25, minor: 0.5, median: 12, spread: 0.4, names: ["Virus", "Stomach bug", "Infection"] },
  { name: "Tonsillitis", weight: 10, minor: 0.5, median: 10, spread: 0.4 },
  { name: "Appendicitis", weight: 3, minor: 0, median: 26, spread: 0.35 },
  { name: "Heart problem", weight: 0.4, minor: 0, median: 107, spread: 0.9 },
];

const BY_TYPE = new Map(CATALOGUE.map((k) => [k.type, k]));

export type InjuryCause = "contact" | "muscle" | "training";

const CONTACT_WEIGHTS = CATALOGUE.map((k) => k.share * k.contact);
const MUSCLE_WEIGHTS = CATALOGUE.map((k) => k.share * (1 - k.contact));

export function isMuscle(type: InjuryType | "other"): boolean {
  return BY_TYPE.get(type as InjuryType)?.muscle ?? false;
}

export interface RolledInjury {
  type: InjuryType;
  description: string;
  days: number;
  recurrence: boolean;
}

/** Days out for one diagnosis, before age and recurrence. */
export function rollDays(rng: Rng, v: Variant): number {
  if (next(rng) < v.minor) return Math.max(1, Math.min(7, Math.round(Math.exp(normal(rng, Math.log(3.5), 0.5)))));
  const d = Math.exp(normal(rng, Math.log(v.median), v.spread));
  return Math.max(8, Math.min(450, Math.round(d)));
}

function nameFor(rng: Rng, v: Variant, days: number): string {
  if (v.grades) return days <= 7 ? v.grades[0] : days >= (v.severeFrom ?? 42) ? v.grades[2] : v.grades[1];
  return v.names ? pick(rng, v.names) : v.name;
}

function pickVariant(rng: Rng, kind: Kind): Variant {
  return kind.variants.length === 1 ? kind.variants[0] : kind.variants[weightedIndex(rng, kind.variants.map((v) => v.weight))];
}

/** Type, name and length of an injury from this cause, for a player at this risk. */
export function rollInjury(rng: Rng, cause: InjuryCause, risk?: InjuryRisk): RolledInjury {
  const re = risk?.reinjury;
  let kind: Kind;
  let recurrence = false;
  if (cause !== "contact" && re && next(rng) < re.share) {
    kind = BY_TYPE.get(re.type) ?? CATALOGUE[0];
    recurrence = true;
  } else {
    const contact = cause === "contact" || (cause === "training" && next(rng) < INJURY_TUNING.trainingContact);
    kind = CATALOGUE[weightedIndex(rng, contact ? CONTACT_WEIGHTS : MUSCLE_WEIGHTS)];
  }
  const variant = pickVariant(rng, kind);
  let days = rollDays(rng, variant) * (risk?.layoff ?? 1);
  if (recurrence) days *= INJURY_TUNING.reinjuryLonger;
  days = Math.max(1, Math.round(days));
  return { type: kind.type, description: nameFor(rng, variant, days), days, recurrence };
}

/** A minor knock he plays through: no absence (see `playThrough`). */
export function playsThrough(rng: Rng, inj: RolledInjury): boolean {
  if (inj.recurrence || inj.days > 10) return false;
  return next(rng) < (inj.days <= 7 ? INJURY_TUNING.playThrough : INJURY_TUNING.playThroughShort);
}

/** An illness: name and days out. */
export function rollIllness(rng: Rng): { description: string; days: number } {
  const v = ILLNESS[weightedIndex(rng, ILLNESS.map((x) => x.weight))];
  return { description: v.names ? pick(rng, v.names) : v.name, days: rollDays(rng, v) };
}

// ---------------------------------------------------------------------------
// The medical record
// ---------------------------------------------------------------------------

/** A player's medical profile, created on first use for players without one. */
export function medicalOf(p: Player): Medical {
  if (!p.medical) {
    const spread = INJURY_TUNING.unknownSpread;
    const rng = createRng(hashSeed("fragility", p.id));
    // Log-normal around 1 with mean 1.
    const fragility = Math.exp(normal(rng, -spread * spread / 2, spread));
    p.medical = { fragility: Math.round(fragility * 1000) / 1000, recent: 0, log: [] };
  }
  return p.medical;
}

/** The player's injury risk today. `matchDay` adds fixture congestion. */
export function injuryRisk(p: Player, date: string, matchDay = false): InjuryRisk {
  const t = INJURY_TUNING;
  const m = medicalOf(p);
  const age = ageOn(p.birthDate, date);
  const recent = 1 + t.recentWeight * Math.min(t.recentCap, m.recent / 100);
  const overuse = Math.min(t.loadMax, 1 + t.loadPer100 * Math.max(0, (m.load ?? 0) - t.loadFrom) / 100);
  // A short gap and a heavy run of minutes are the same tiredness seen two ways: the larger
  // counts, not both (the +40% for a 2-3 day gap was measured with everything else in it).
  let busy = overuse;
  if (matchDay && m.lastMatch) {
    const rest = daysBetween(m.lastMatch, date);
    busy = Math.max(busy, t.congestion[rest] ?? (rest < 2 ? t.congestion[2] : 1));
  }
  let muscle = m.fragility * recent * busy * (1 + t.agePerYear * Math.max(0, age - 29));
  let reinjury: InjuryRisk["reinjury"] = null;
  if (m.returned && m.returned.type !== "other" && isMuscle(m.returned.type)) {
    const since = daysBetween(m.returned.date, date);
    if (since >= 0 && since < t.reinjuryDays) {
      const left = 1 - since / t.reinjuryDays;
      const boost = t.reinjuryBoost * left;
      muscle *= 1 + boost;
      // Of injuries in the window, the extra ones are the same injury again.
      reinjury = { type: m.returned.type, share: Math.min(0.9, t.reinjurySame * boost / (1 + boost) + 0.1 * left) };
    }
  }
  return {
    contact: Math.sqrt(m.fragility),
    muscle,
    layoff: 1 + t.ageLayoffPerYear * Math.max(0, age - 28),
    reinjury,
  };
}

/** Non-contact chance per minute for a player at this risk and in-match condition. */
export function musclePerMinute(risk: InjuryRisk | undefined, condition: number): number {
  const t = INJURY_TUNING;
  const tired = 1 + t.fatiguePer10 * Math.max(0, 75 - condition) / 10;
  return t.musclePerMinute * (risk?.muscle ?? 1) * tired;
}

/**
 * Put the injury on the player: out until `date + days`, on his record, adding to his recent
 * injury days. A long one may cost pace and stamina for good (`rng` decides).
 */
export function recordInjury(
  p: Player, inj: { type?: InjuryType; description: string; days: number }, date: string,
  rng: Rng, fixtureId?: string,
): { lasting: boolean; neverSame: boolean; retiring: boolean } {
  const t = INJURY_TUNING;
  const m = medicalOf(p);
  const until = addDays(date, inj.days);
  if (p.injury && p.injury.until >= until) return { lasting: false, neverSame: false, retiring: false };
  p.injury = { description: inj.description, until, since: date, ...(fixtureId ? { fixtureId } : {}), ...(inj.type ? { type: inj.type } : {}) };
  m.log.push({ type: inj.type ?? "other", description: inj.description, from: date, days: inj.days });
  if (m.log.length > t.logLength) m.log.splice(0, m.log.length - t.logLength);
  m.recent += inj.days;
  m.returned = null;
  let lasting = false;
  let neverSame = false;
  let retiring = false;
  if (inj.days >= t.lastingFrom) {
    const age = ageOn(p.birthDate, date);
    const over = Math.max(0, age - 26);
    if (next(rng) < Math.min(t.lastingMax, t.lastingBase + t.lastingPerYear * over)) {
      lasting = true;
      p.attrs = { ...p.attrs, pace: clampRating(p.attrs.pace - int(rng, 1, 4)), stamina: clampRating(p.attrs.stamina - int(rng, 0, 2)) };
    }
    if (inj.type && WEAK_SPOTS.has(inj.type) && next(rng) < t.weakSpotChance) {
      m.fragility = Math.round(m.fragility * t.weakSpot * 1000) / 1000;
    }
    if (next(rng) < Math.min(t.neverSameMax, t.neverSameBase + t.neverSamePerYear * over)) {
      // Taken off in the summer (development.ts), when the season's growth is settled.
      neverSame = true;
      m.setback = (m.setback ?? 0) + int(rng, 3, 7);
    }
    if (inj.days >= t.retireFrom && next(rng) < t.retireChance * (1 + t.retirePerYear * Math.max(0, age - 28))) {
      retiring = true;
      m.retiring = "injury";
    }
  }
  return { lasting, neverSame, retiring };
}

const WEAK_SPOTS = new Set<InjuryType>(["acl", "knee", "meniscus", "ankle", "achilles", "foot"]);

/** Off ill: out like an injury, but not on his injury record and no risk of a setback. */
export function recordIllness(p: Player, ill: { description: string; days: number }, date: string): void {
  const until = addDays(date, ill.days);
  if (p.injury && p.injury.until >= until) return;
  p.injury = { description: ill.description, until, since: date, type: "illness" };
}

/** Back from injury today: short of match fitness, and the re-injury window opens. */
export function returnFromInjury(p: Player, date: string): void {
  const t = INJURY_TUNING;
  const inj = p.injury;
  if (!inj) return;
  const days = inj.since ? Math.max(0, daysBetween(inj.since, inj.until)) : 0;
  const m = medicalOf(p);
  m.returned = { type: inj.type ?? "other", date };
  const loss = Math.min(t.returnMaxLoss, Math.round(days * t.returnLossPerDay));
  p.condition = Math.min(p.condition, 100 - loss);
  const rust = sharpnessLoss(days);
  if (rust > 0) p.sharpness = Math.min(p.sharpness ?? 100, 100 - rust);
  p.injury = null;
}

/** Sharpness (percent) lost after `days` out: nothing under four weeks, at most 4. */
export function sharpnessLoss(days: number): number {
  if (days < INJURY_TUNING.sharpnessFrom) return 0;
  return INJURY_TUNING.sharpnessLoss.find(([from]) => days >= from)?.[1] ?? 0;
}

/** Sharpness coming back: `minutes` played in a match, or `days` of training. Gone at 100. */
export function regainSharpness(p: Player, minutes: number, days = 0): void {
  if (p.sharpness === undefined) return;
  const t = INJURY_TUNING;
  const next = p.sharpness + (minutes / 90) * t.sharpnessPer90 + days * t.sharpnessPerDay;
  if (next >= 100) delete p.sharpness;
  else p.sharpness = Math.round(next * 100) / 100;
}

/** Overnight: recent injury days and the match workload fade. */
export function fadeRecent(m: Medical, days = 1): void {
  if (m.recent > 0) {
    m.recent *= 0.5 ** (days / INJURY_TUNING.recentHalfLife);
    if (m.recent < 0.5) m.recent = 0;
  }
  if (m.load) {
    m.load *= 0.5 ** (days / INJURY_TUNING.loadHalfLife);
    if (m.load < 1) m.load = 0;
  }
}

/** He played `minutes` today: the match date and his workload. */
export function addMatchLoad(p: Player, date: string, minutes: number): void {
  const m = medicalOf(p);
  m.lastMatch = date;
  m.load = (m.load ?? 0) + minutes;
}

/** Days he missed through injury between two dates (for development). */
export function daysInjuredBetween(p: Player, from: string, to: string): number {
  let total = 0;
  for (const r of p.medical?.log ?? []) {
    const end = addDays(r.from, r.days);
    const a = r.from > from ? r.from : from;
    const b = end < to ? end : to;
    if (b > a) total += daysBetween(a, b);
  }
  return total;
}

/**
 * A player's injury record as a buying club sees it at a medical: days out in the last two
 * years. Real records (the game's 2026 data, players rated 70+): median 39 days, top quarter
 * 103 or more, top tenth 185 or more. Clubs knock rating points off what he is worth to them.
 */
export const RECORD_TUNING = { days: 730, some: 103, prone: 185, maxPenalty: 4 };

export function injuryRecord(p: Player, date: string): { days: number; label: string | null; penalty: number } {
  const t = RECORD_TUNING;
  const days = daysInjuredBetween(p, addDays(date, -t.days), date) + (p.injury ? Math.max(0, daysBetween(date, p.injury.until)) : 0);
  if (days < t.some) return { days, label: null, penalty: 0 };
  if (days < t.prone) return { days, label: `${days} days out injured in two years`, penalty: 1 };
  return { days, label: `Injury-prone: ${days} days out in two years`, penalty: Math.min(t.maxPenalty, 2 + (days - t.prone) / 100) };
}
