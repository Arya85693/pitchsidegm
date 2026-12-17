/**
 * How a computer manager sets up for one opponent, and how he changes it as the match goes.
 *
 * Before the match: against a clearly stronger side (the gap in squad strength, counting home
 * advantage) a pragmatic manager sits deeper and plays on the break; against a clearly weaker one he
 * goes for it. How far he goes depends on the gap and on the man: his pragmatism (managers.ts), low
 * for possession-and-pressing idealists, who play their way whoever they meet.
 *
 * What each choice does is in the engine (TUNING.block): sitting deep gives up fewer and better-guarded
 * chances but makes fewer, pushing on the reverse; neither is a free win.
 *
 * During the match: two goals down from the hour, or one down in the last minutes, a side pushes
 * on; a goal up late, a pragmatic manager sits on it; two up, an attacking side eases off. It always
 * starts from his plan for the match, so a change is undone when the score changes back. Kept this
 * light on purpose: every side chasing from the hour turns losses into draws (about 2.5 more in a
 * hundred over a season) and lets favourites run up scores on sides chasing them.
 *
 * Only for computer clubs: the user's tactics are his own.
 */
import type { Tactics } from "../types";

export const PLAN_TUNING = {
  /** Squad-strength points a home side is worth (about the engine's home advantage). */
  home: 2,
  /** Gap (strength points) at which a manager starts to adapt, scaled down by his pragmatism. */
  gap: 8,
  /** A gap this much beyond the start makes him go the whole way (drop the press as well). */
  bigGap: 4,
  /** Pragmatism below this: he never changes his plan for the opponent. */
  stubborn: 0.25,
  /** In-match: minute from which he looks at the score again (two down: he pushes on). */
  from: 60,
  /** Minute from which a side one goal down pushes on. */
  chase: 85,
  /** Minute from which a pragmatic manager sits on a one-goal lead, and the pragmatism he needs. */
  hold: 80,
  holdOn: 0.7,
};

export interface PlanSide {
  /** The side's squad strength (average overall of the starters). */
  strength: number;
  home: boolean;
  /** 0 to 1, from the manager (managers.ts). */
  pragmatism: number;
}

/** How much the gap means to this manager: his effective gap, negative when he is the favourite. */
function effectiveGap(own: PlanSide, opp: PlanSide, neutral: boolean): number {
  const venue = neutral ? 0 : own.home ? PLAN_TUNING.home : opp.home ? -PLAN_TUNING.home : 0;
  return opp.strength - (own.strength + venue);
}

/** His set-up for this opponent: his usual tactics, adapted (or not) to the gap. */
export function planTactics(base: Tactics, own: PlanSide, opp: PlanSide, neutral = false): Tactics {
  if (own.pragmatism < PLAN_TUNING.stubborn) return base;
  const g = effectiveGap(own, opp, neutral);
  // A more pragmatic man adapts to smaller gaps.
  const start = PLAN_TUNING.gap / (0.5 + own.pragmatism);
  const t = { ...base };
  if (g >= start) {
    t.mentality = "defensive";
    if (g >= start + PLAN_TUNING.bigGap) {
      t.pressing = base.pressing === "high" ? "medium" : "low";
    }
  } else if (-g >= start) {
    t.mentality = "attacking";
    if (-g >= start + PLAN_TUNING.bigGap && base.pressing === "low") t.pressing = "medium";
  }
  return t;
}

/**
 * His tactics at this point of the match: the plan, changed for the score from the hour on.
 * `lead` is his goals minus theirs.
 */
export function inMatchTactics(plan: Tactics, minute: number, lead: number, pragmatism: number): Tactics {
  const T = PLAN_TUNING;
  if (minute < T.from) return plan;
  const t = { ...plan };
  if (lead <= -2 || (lead === -1 && minute >= T.chase)) {
    // Behind with time running out: push on and press higher.
    t.mentality = "attacking";
    t.pressing = plan.pressing === "low" ? "medium" : "high";
  } else if (lead === 1 && minute >= T.hold && pragmatism >= T.holdOn) {
    t.mentality = "defensive";
  } else if (lead >= 2 && plan.mentality === "attacking") {
    t.mentality = "balanced";
  }
  return t;
}
