/**
 * Market value: what a player would cost on the transfer market.
 *
 * The formula was fitted (least squares on the logarithm of value) to the real market
 * values of the 2,452 valued players in the 2026 snapshot. It explains about 91% of the
 * variation in log value using only overall, age and growth room:
 *
 *   ln(value) = 2.615 + 0.1760 * overall
 *             + 0.0173 * (age - 27)^2        young and old players move away from the prime
 *             - 0.4769 * max(0, age - 29)    ...but players past 29 lose value fast
 *             + 0.0315 * (potential - overall)
 *
 * (Refit with scripts/fit-values.ts whenever world.json changes.)
 * Every 5 overall points multiply value by about 2.4. The stored value ignores the
 * contract; asking prices (Phase 9) apply contractFactor on top, because a club with a
 * player in the last year of their deal risks losing them for nothing.
 */
import { ageOn, overall } from "./ratings";
import type { Player } from "./types";

export const VALUE_MODEL = {
  intercept: 2.61507,
  perOverall: 0.17602,
  agePrimeSquared: 0.0173,
  perYearOver29: -0.47694,
  perGrowthPoint: 0.03153,
  /** Values are softly capped here: nobody is worth more than about this much. */
  softCap: 250_000_000,
  floor: 50_000,
};

export function modelValue(ovr: number, age: number, potential: number): number {
  const m = VALUE_MODEL;
  const ln =
    m.intercept +
    m.perOverall * ovr +
    m.agePrimeSquared * (age - 27) ** 2 +
    m.perYearOver29 * Math.max(0, age - 29) +
    m.perGrowthPoint * Math.max(0, potential - ovr);
  const raw = Math.exp(ln);
  // Soft cap: grows normally while small, flattens out near the cap.
  const capped = m.softCap * Math.tanh(raw / m.softCap);
  return Math.max(m.floor, capped);
}

/** Contract length effect: 1.0 with 2+ years left, less as the deal runs down. */
export function contractFactor(yearsLeft: number): number {
  if (yearsLeft >= 2) return 1;
  if (yearsLeft >= 1) return 0.75;
  return 0.45;
}

/** Round to a believable price: €50K steps under €1M, €0.5M steps above. */
export function roundMoney(v: number): number {
  if (v < 1_000_000) return Math.round(v / 50_000) * 50_000;
  return Math.round(v / 500_000) * 500_000;
}

/**
 * New value after a player's ratings change. Real players keep part of what makes their
 * real value differ from the formula (fame, shirt sales, league), and that difference
 * shrinks by half each season so the game's own judgement takes over.
 */
export function revalue(player: Player, onDate: string, before: { overall: number; potential: number; age: number }): number {
  const age = ageOn(player.birthDate, onDate);
  const ovr = overall(player);
  const oldModel = modelValue(before.overall, before.age, before.potential);
  const premium = oldModel > 0 && player.value > 0 ? player.value / oldModel : 1;
  const keep = Math.sqrt(Math.min(4, Math.max(0.25, premium)));
  return roundMoney(modelValue(ovr, age, player.potential) * keep);
}
