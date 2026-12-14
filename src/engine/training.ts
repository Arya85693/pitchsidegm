/**
 * Training at the user's club. The manager sets how hard the squad trains, and for each player
 * what his individual work is on: a group of attributes, and perhaps a new position.
 *
 * - Intensity: hard training brings young players on faster but causes more training injuries,
 *   slows recovery between games and wears older players down sooner; light training does the
 *   opposite.
 * - Focus: in the summer development (development.ts) the focused attributes take more of a
 *   player's growth, and hold up longer as he declines. It shapes the player, not how much he
 *   grows: his overall still follows his age, minutes and form.
 * - A new position is learned day by day in training (not while injured or in the June break);
 *   once learned he plays there at full strength.
 *
 * Other clubs train as they always have: only the user's squad has plans.
 */
import { addDays, formatDate } from "./calendar";
import { postInbox } from "./inbox";
import { ageOn } from "./ratings";
import { POSITION_GROUP, type Attributes, type Player, type Position } from "./types";
import type { GameWorld } from "./world";

export type TrainingIntensity = "light" | "normal" | "hard";
export type TrainingFocus = "balanced" | "attacking" | "creative" | "defending" | "physical" | "goalkeeping";

export interface TrainingPlan {
  focus: TrainingFocus;
  /** A position he is learning, and the days he has trained on it. */
  learn?: Position;
  days?: number;
}

export interface TrainingState {
  intensity: TrainingIntensity;
  plans: Record<string, TrainingPlan>;
}

export const TRAINING_TUNING = {
  /** Focused attributes take this much more of a year's growth, the others this much. */
  focusGrow: 1.8,
  otherGrow: 0.8,
  /** And as he declines, the focused ones fall this much slower, the others a little faster. */
  focusDecline: 0.5,
  otherDecline: 1.15,
  /** Yearly growth of players up to 23: hard training adds up to 15% for the most professional. */
  youngAge: 23,
  hardGrowth: 0.15,
  lightGrowth: 0.88,
  /** Players from 30: hard training speeds the decline, light training eases it. */
  oldAge: 30,
  hardDecline: 1.12,
  lightDecline: 0.9,
  /** Training injuries and overnight recovery by intensity. */
  injury: { light: 0.75, normal: 1, hard: 1.3 } as Record<TrainingIntensity, number>,
  recovery: { light: 1.1, normal: 1, hard: 0.9 } as Record<TrainingIntensity, number>,
  /** Days to learn a position in the same group (centre-back to full-back, say). */
  learnDays: 120,
  /** A neighbouring group (defence to midfield, midfield to attack) and a far one (defence to attack). */
  nearGroup: 1.6,
  farGroup: 2.5,
  /** Young players learn faster, older ones slower. */
  youngLearn: 0.8,
  oldLearn: 1.4,
  /** Hard training learns faster, light slower. */
  learnPace: { light: 1.2, normal: 1, hard: 0.85 } as Record<TrainingIntensity, number>,
};

export const FOCUS: Record<TrainingFocus, { label: string; keys: (keyof Attributes)[] }> = {
  balanced: { label: "Balanced", keys: [] },
  attacking: { label: "Attacking", keys: ["finishing", "longShots", "dribbling"] },
  creative: { label: "Creative", keys: ["passing", "vision", "crossing"] },
  defending: { label: "Defending", keys: ["tackling", "positioning", "aerial"] },
  physical: { label: "Physical", keys: ["pace", "strength", "stamina"] },
  goalkeeping: { label: "Goalkeeping", keys: ["goalkeeping", "aerial"] },
};

export const INTENSITY_LABEL: Record<TrainingIntensity, string> = { light: "Light", normal: "Normal", hard: "Hard" };

export function trainingOf(world: GameWorld): TrainingState {
  return (world.training ??= { intensity: "normal", plans: {} });
}

export function intensityOf(world: GameWorld): TrainingIntensity {
  return world.training?.intensity ?? "normal";
}

/** The player's plan, if he is at the user's club and has one. */
export function planOf(world: GameWorld, p: Player): TrainingPlan | undefined {
  if (p.clubId !== world.meta.userClubId) return undefined;
  return world.training?.plans[p.id];
}

/** How a focus shapes one attribute's share of a change (applyChange). */
export function focusShape(focus: TrainingFocus | undefined, key: keyof Attributes, growing: boolean): number {
  if (!focus || focus === "balanced") return 1;
  const t = TRAINING_TUNING;
  const on = FOCUS[focus].keys.includes(key);
  if (growing) return on ? t.focusGrow : t.otherGrow;
  return on ? t.focusDecline : t.otherDecline;
}

/** The user's training intensity applied to one player's planned yearly change (development.ts). */
export function intensityChange(world: GameWorld, p: Player, age: number, change: number): number {
  if (p.clubId !== world.meta.userClubId) return change;
  const t = TRAINING_TUNING;
  const level = intensityOf(world);
  if (level === "normal") return change;
  if (change > 0 && age <= t.youngAge) {
    // How much hard work pays depends on how seriously he takes it.
    return change * (level === "hard" ? 1 + t.hardGrowth * (p.personality.professionalism / 20) : t.lightGrowth);
  }
  if (change < 0 && age >= t.oldAge) return change * (level === "hard" ? t.hardDecline : t.lightDecline);
  return change;
}

/** Training-injury and recovery multipliers for a player (season.ts). */
export function injuryFactor(world: GameWorld, p: Player): number {
  return p.clubId === world.meta.userClubId ? TRAINING_TUNING.injury[intensityOf(world)] : 1;
}

export function recoveryFactor(world: GameWorld, p: Player): number {
  return p.clubId === world.meta.userClubId ? TRAINING_TUNING.recovery[intensityOf(world)] : 1;
}

const GROUP_ORDER = { DEF: 0, MID: 1, ATT: 2 } as const;

/** Positions a player could learn: outfielders any outfield position they don't play, keepers none. */
export function learnable(p: Player): Position[] {
  if (p.positions[0] === "GK") return [];
  const all: Position[] = ["RB", "CB", "LB", "RWB", "LWB", "DM", "CM", "AM", "RM", "LM", "RW", "LW", "ST"];
  return all.filter((pos) => !p.positions.includes(pos));
}

/** Days of training to learn a position, from today. */
export function learnDays(world: GameWorld, p: Player, pos: Position, date = world.meta.date): number {
  const t = TRAINING_TUNING;
  const to = POSITION_GROUP[pos];
  const gap = Math.min(...p.positions.map((from) => {
    const a = POSITION_GROUP[from];
    if (a === "GK" || to === "GK") return 9;
    return Math.abs(GROUP_ORDER[a] - GROUP_ORDER[to]);
  }));
  const distance = gap === 0 ? 1 : gap === 1 ? t.nearGroup : t.farGroup;
  const age = ageOn(p.birthDate, date);
  const ageFactor = age <= 21 ? t.youngLearn : age >= 30 ? t.oldLearn : 1;
  return Math.round(t.learnDays * distance * ageFactor * t.learnPace[intensityOf(world)]);
}

/** How far along he is with the position he is learning, 0 to 1. */
export function learnProgress(world: GameWorld, p: Player, plan: TrainingPlan): number {
  return plan.learn ? Math.min(1, (plan.days ?? 0) / learnDays(world, p, plan.learn)) : 0;
}

/** The date he should have it, at the current pace. */
export function learnEta(world: GameWorld, p: Player, plan: TrainingPlan): string | null {
  if (!plan.learn) return null;
  return addDays(world.meta.date, Math.max(1, learnDays(world, p, plan.learn) - (plan.days ?? 0)));
}

/** Set a player's focus and position work. Returns why it can't be done, or null. */
export function setPlan(world: GameWorld, playerId: string, focus: TrainingFocus, learn: Position | null): string | null {
  const p = world.players[playerId];
  if (!p || p.clubId !== world.meta.userClubId) return "He isn't in your squad.";
  if (focus === "goalkeeping" && p.positions[0] !== "GK") return "Only keepers do goalkeeping work.";
  if (learn && !learnable(p).includes(learn)) return `${p.name} can't learn that position.`;
  const plans = trainingOf(world).plans;
  const old = plans[playerId];
  const plan: TrainingPlan = { focus };
  if (learn) {
    plan.learn = learn;
    plan.days = old?.learn === learn ? old.days ?? 0 : 0;
  }
  if (focus === "balanced" && !learn) delete plans[playerId];
  else plans[playerId] = plan;
  return null;
}

export function setIntensity(world: GameWorld, intensity: TrainingIntensity): void {
  trainingOf(world).intensity = intensity;
}

/**
 * Each day: position work moves on for every fit player at the user's club. Plans for players
 * who have left are dropped.
 */
export function trainingDay(world: GameWorld, date: string): void {
  const state = world.training;
  if (!state) return;
  const md = date.slice(5);
  const breakTime = md >= "06-01" && md < "07-05";
  for (const [id, plan] of Object.entries(state.plans)) {
    const p = world.players[id];
    if (!p || p.retired || p.clubId !== world.meta.userClubId) {
      delete state.plans[id];
      continue;
    }
    if (!plan.learn || breakTime || (p.injury && p.injury.until > date)) continue;
    if (p.positions.includes(plan.learn)) {
      delete plan.learn;
      delete plan.days;
      continue;
    }
    plan.days = (plan.days ?? 0) + 1;
    if (plan.days < learnDays(world, p, plan.learn, date)) continue;
    const pos = plan.learn;
    p.positions = [...p.positions, pos];
    delete plan.learn;
    delete plan.days;
    if (plan.focus === "balanced") delete state.plans[id];
    postInbox(world, {
      key: `learned:${id}:${pos}:${date}`,
      date,
      kind: "training",
      title: `${p.name} can now play ${pos}`,
      body: `The coaches are happy: after his work in training, ${p.name} plays ${pos} as well as his other positions. Learned on ${formatDate(date)}.`,
      playerIds: [id],
      clubIds: [world.meta.userClubId],
      link: { to: "/training", label: "Training" },
    });
  }
}
