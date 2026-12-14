/**
 * Market value: what a player would cost on the transfer market.
 *
 * The formula was fitted (least squares on the logarithm of value) to the real market
 * values of the 5,059 valued players in the 2026 snapshot, all ten leagues. It explains about
 * 94% of the variation in log value using overall, age, growth room and league:
 *
 *   ln(value) = 2.709 + 0.1702 * overall
 *             + 0.0058 * (age - 27)^2        young and old players move away from the prime
 *             - 0.3282 * max(0, age - 29)    ...but players past 29 lose value fast
 *             + 0.1224 * (potential - overall)
 *             + ln(league price level)
 *
 * Every 5 overall points multiply value by about 2.4. The stored value ignores the
 * contract; asking prices (Phase 9) apply contractFactor on top, because a club with a
 * player in the last year of their deal risks losing them for nothing.
 *
 * Each league has its own price level. Ratings are league-neutral (an 80 is
 * an 80 anywhere), but clubs pay more for the same player in a richer league: the Premier
 * League's broadcast money makes its players cost about twice as much as an equal player
 * in LaLiga. That factor stays with the club's league for good, so a player bought into the
 * Premier League becomes more expensive and one sold out of it cheaper.
 *
 * (Refit with scripts/fit-values.ts whenever world.json changes.)
 */
import { ageOn, overall } from "./ratings";
import type { Player } from "./types";

export const VALUE_MODEL = {
  intercept: 2.72805,
  perOverall: 0.16995,
  agePrimeSquared: 0.00605,
  perYearOver29: -0.33108,
  perGrowthPoint: 0.12044,
  /** Values are softly capped here: nobody is worth more than about this much. */
  softCap: 250_000_000,
  floor: 50_000,
  /** Price level of each league against the average (multiplies value). */
  leaguePrice: {
    eng1: 2.43, ita1: 1.57, fra1: 1.38, ger1: 1.38, esp1: 1.12,
    eng2: 1.17, fra2: 0.65, ita2: 0.6, esp2: 0.52, ger2: 0.48,
    // Fitted the same way (median real value over the model's) on the 2026/27 squads.
    tur1: 1.24, ned1: 1.11, por1: 1.11, bel1: 0.9,
    // The seven added last, the same way: Scotland's players sell above their level (a British
    // premium, like the Championship's), the Czech and Austrian leagues are the cheapest.
    sco1: 1.28, gre1: 0.89, nor1: 0.78, sui1: 0.73, den1: 0.69, aut1: 0.62, cze1: 0.57,
    // Clubs from outside the game's leagues (Celtic, Salzburg, Slavia...).
    eur: 0.66,
  } as Record<string, number>,
};

export function leaguePrice(leagueId: string | null | undefined): number {
  return (leagueId && VALUE_MODEL.leaguePrice[leagueId]) || 1;
}

export function modelValue(ovr: number, age: number, potential: number, leagueId?: string | null): number {
  const m = VALUE_MODEL;
  const ln =
    m.intercept +
    m.perOverall * ovr +
    m.agePrimeSquared * (age - 27) ** 2 +
    m.perYearOver29 * Math.max(0, age - 29) +
    m.perGrowthPoint * Math.max(0, potential - ovr);
  const raw = Math.exp(ln) * leaguePrice(leagueId);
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
 * real value differ from the formula (fame, shirt sales), and that difference shrinks by
 * half each season so the game's own judgement takes over. The league price level is part
 * of the formula, so it never fades. `beforeLeague` is the league the value was set in.
 */
export function revalue(
  player: Player,
  onDate: string,
  before: { overall: number; potential: number; age: number },
  leagueId: string | null,
  beforeLeague: string | null = leagueId,
): number {
  const age = ageOn(player.birthDate, onDate);
  const ovr = overall(player);
  const oldModel = modelValue(before.overall, before.age, before.potential, beforeLeague);
  const premium = oldModel > 0 && player.value > 0 ? player.value / oldModel : 1;
  const keep = Math.sqrt(Math.min(4, Math.max(0.25, premium)));
  return roundMoney(modelValue(ovr, age, player.potential, leagueId) * keep);
}
