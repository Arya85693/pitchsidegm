/**
 * Phase 9: what players cost and what they want to earn.
 *
 * - Market wage: a formula fitted to the wages in world.json (scripts/fit-wages.ts).
 * - Asking price: market value, adjusted for contract length, how important the player
 *   is to the selling club, and whether the club wants rid of them.
 * - Wage demand: what a player asks to sign for a club.
 * - Willingness: whether a player will join a club at all, from reputation, ambition and loyalty.
 */
import { pull } from "../legacy";
import { ageOn, overall } from "../ratings";
import { POSITION_GROUP, type Club, type Player, type PositionGroup } from "../types";
import { contractFactor, roundMoney } from "../value";

/** ln(weekly wage) = intercept + perOverall·overall + perYearOver30·max(0, age − 30) + perReputation·club reputation + league offset. */
export const WAGE_MODEL = {
  intercept: 3.2586,
  perOverall: 0.0677,
  // The fit gives +0.0305 (veterans on old big contracts earn more), but a player getting
  // older should not ask for more, so the game uses 0 here.
  perYearOver30: 0,
  perReputation: 0.0432,
  // Median real wage over the model's in each league, against the Premier League's, after the
  // world's wages were fitted to the clubs' published staff costs (build_world.py). The rest of
  // Europe's guest clubs keep their old level.
  leagueOffset: {
    eng1: 0, esp1: -0.41, ger1: -0.06, ita1: -0.45, fra1: -0.12,
    eng2: -0.21, esp2: -0.55, ger2: -0.15, ita2: -0.38, fra2: -0.54,
    tur1: -1.23, por1: -0.95, ned1: -0.55, bel1: -0.23, eur: -1.94,
    sco1: -0.36, gre1: -0.42, aut1: -0.32, sui1: -0.02, nor1: -0.8, den1: -0.67, cze1: -1.4,
  } as Record<string, number>,
  min: 1_500,
};

export function marketWage(ovr: number, age: number, club: Pick<Club, "reputation" | "leagueId">): number {
  const m = WAGE_MODEL;
  const ln =
    m.intercept +
    m.perOverall * ovr +
    m.perYearOver30 * Math.max(0, age - 30) +
    m.perReputation * club.reputation +
    (m.leagueOffset[club.leagueId] ?? -0.6);
  return roundWage(Math.max(m.min, Math.exp(ln)));
}

export function roundWage(w: number): number {
  if (w < 10_000) return Math.round(w / 250) * 250;
  if (w < 100_000) return Math.round(w / 1_000) * 1_000;
  return Math.round(w / 5_000) * 5_000;
}

/** 1-based rank of a player by overall within their squad. */
export function squadRank(p: Player, squad: Player[]): number {
  const o = overall(p);
  return squad.filter((q) => q.id !== p.id && overall(q) > o).length + 1;
}

/** 1-based rank within the player's position group (keepers among keepers, and so on). */
export function groupRank(p: Player, squad: Player[]): number {
  const g = POSITION_GROUP[p.positions[0]];
  const o = overall(p);
  return squad.filter((q) => q.id !== p.id && POSITION_GROUP[q.positions[0]] === g && overall(q) > o).length + 1;
}

/** Starters per position group in a formation like "4-2-3-1". */
export function startersByGroup(formation: string): Record<PositionGroup, number> {
  const parts = formation.split("-").map(Number);
  return { GK: 1, DEF: parts[0], MID: parts.slice(1, -1).reduce((a, b) => a + b, 0), ATT: parts[parts.length - 1] };
}

/** Starters per position group in a typical side (one keeper, four at the back...). */
const USUAL_STARTERS: Record<PositionGroup, number> = { GK: 1, DEF: 4, MID: 3, ATT: 3 };

export function isStarter(p: Player, squad: Player[]): boolean {
  return groupRank(p, squad) <= USUAL_STARTERS[POSITION_GROUP[p.positions[0]]];
}

/**
 * What fees really are against market value (fee / value, transfers involving top-five-league
 * clubs 2013-2025, 7,604 fees; docs/How the World Works.md §5): about 1.0 at the median, 43%
 * below value. Age moves it most (young players' potential is paid for, veterans go cheap);
 * a club's key players cost a little more, but for players worth €20M+ nine fees in ten land
 * between 0.54× and 1.51× value, so the premiums stay modest.
 */
export const FEE_MODEL = {
  /** By age on 1 July: ≤20, 21-23, 24-27, 28-30, 31+. Tuned so the fees computer clubs agree
   *  (after contract, importance, status and negotiation) have the real medians of fee / value
   *  by age: 1.69, 1.17, 1.00, 0.78, 0.67 (scripts/sim-fees.ts). */
  ageBands: [20, 23, 27, 30] as const,
  ageFactor: [1.85, 1.34, 1.24, 1.0, 1.12] as const,
  /** Best three in the squad / a starter / squad player (top 16) / the rest. */
  importance: [1.25, 1.12, 1, 0.95] as const,
  /** Expensive players go for close to their value (real median 0.99 for €60M+): above this
   *  value the premium over value shrinks, down to this share of itself at `bigTo` (so a 79-rated
   *  teenager worth €70M isn't priced like a superstar). */
  bigFrom: 15_000_000,
  bigTo: 60_000_000,
  bigKeep: 0.2,
  /** A club with a rich owner asks a little more. */
  richOwner: 1.05,
};

/** Shrink a valuation's premium over market value for expensive players. */
export function dampBigFee(valuation: number, value: number): number {
  const m = FEE_MODEL;
  if (value <= m.bigFrom || valuation <= value) return valuation;
  const x = Math.min(1, (value - m.bigFrom) / (m.bigTo - m.bigFrom));
  const keep = 1 - x * (1 - m.bigKeep);
  return value * (1 + (valuation / value - 1) * keep);
}

export function ageFeeFactor(age: number): number {
  const i = FEE_MODEL.ageBands.findIndex((b) => age <= b);
  return FEE_MODEL.ageFactor[i < 0 ? FEE_MODEL.ageFactor.length - 1 : i];
}

/** How much the selling club values the player beyond the market: key players cost more. */
export function importance(p: Player, squad: Player[]): number {
  const [best, starter, squadPlayer, rest] = FEE_MODEL.importance;
  if (squadRank(p, squad) <= 3) return best;
  if (isStarter(p, squad)) return starter;
  if (squadRank(p, squad) <= 16) return squadPlayer;
  return rest;
}

export const STATUS_DISCOUNT: Record<Player["transferStatus"], number> = {
  none: 1,
  unsettled: 0.92,
  requested: 0.82,
  listed: 0.8,
  loanListed: 0.85,
};

/**
 * What the selling club thinks the player is worth: market value adjusted for his age, his
 * contract, how important he is to the club and whether it wants rid of him. Negotiations
 * (negotiation.ts) open above this and can close a little below it. `seasonEndYear` is the
 * year the current season ends (contracts expire on 30 June of their final year).
 */
export function askingPrice(p: Player, squad: Player[], seasonEndYear: number, sellerWealth = 2): number {
  const yearsLeft = p.contract.expires - seasonEndYear; // 0 = in the final year
  const rich = sellerWealth >= 4 ? FEE_MODEL.richOwner : 1;
  const age = ageOn(p.birthDate, `${seasonEndYear - 1}-07-01`);
  const price = p.value * ageFeeFactor(age) * contractFactor(yearsLeft) * importance(p, squad) * STATUS_DISCOUNT[p.transferStatus] * rich;
  return roundMoney(Math.max(0, price));
}

/**
 * Weekly wage a player asks to join (or stay at) a club. Players moving to a club with less
 * pull (legacy.ts) want a premium; unhappy players want more to stay.
 */
export function wageDemand(p: Player, buyer: Club, onDate: string, currentClub?: Club | null): number {
  const age = ageOn(p.birthDate, onDate);
  const market = marketWage(overall(p), age, buyer);
  if (!currentClub) return roundWage(market * 0.9); // free agents take what the market offers
  if (currentClub.id !== buyer.id) {
    const step = Math.max(0, pull(currentClub) - pull(buyer)) / 10;
    return roundWage(Math.max(market, p.contract.wage * (1.1 + 0.1 * step)));
  }
  // Renewal at the same club.
  const mood = p.morale < 40 || p.transferStatus !== "none" ? 1.2 : p.morale > 75 ? 0.97 : 1.05;
  return roundWage(Math.max(market, p.contract.wage) * mood);
}

/**
 * Whether a player is willing to sign for a club (before wages). Returns a reason they
 * refuse, or null. Clubs are compared by pull, so a fallen giant still draws players a
 * club with a better season but no history cannot.
 */
export function refusesToJoin(p: Player, buyer: Club, currentClub: Club | null, onDate: string): string | null {
  const { ambition, loyalty } = p.personality;
  if (currentClub && p.transferStatus === "none") {
    const years = (Date.parse(onDate) - Date.parse(p.joined)) / (365.25 * 86_400_000);
    if (loyalty >= 17 && years >= 5) return `${p.name} is devoted to ${currentClub.shortName} and won't leave.`;
  }
  // The user's own name counts too: a famous manager draws players, an unknown one less so.
  const drop = (currentClub ? pull(currentClub) : 0) - pull(buyer) - (buyer.managerPull ?? 0);
  const age = ageOn(p.birthDate, onDate);
  // Players in their prime rarely drop far: only the least ambitious accept a huge step down.
  if (drop > 25 && ambition >= 5 && age < 31) return `${p.name} sees ${buyer.shortName} as a step down.`;
  if (drop > 15 && ambition >= 11 && age < 30) return `${p.name} wants to play at a bigger club than ${buyer.shortName}.`;
  if (drop > 10 && ambition >= 16 && age < 29) return `${p.name} wants to play at a bigger club than ${buyer.shortName}.`;
  // Real first-team players who move go up: from mid-table and relegated clubs, 84-87% join a
  // bigger squad (summers 2013-2025). An ambitious player in his prime won't step down...
  if (drop > PRICING_TUNING.primeStepDown && ambition >= 11 && age < 29) return `${p.name} wants to play at a bigger club than ${buyer.shortName}.`;
  // ...and one who asked to leave wants a step up, unless he's 32+ or not ambitious.
  if (currentClub && p.transferStatus === "requested" && drop > 0 && ambition >= PRICING_TUNING.leaverAmbition && age < PRICING_TUNING.leaverAge) {
    return `${p.name} wants a step up from ${currentClub.shortName}, not to ${buyer.shortName}.`;
  }
  return null;
}

export const PRICING_TUNING = {
  /** Pull an ambitious player under 29 gives up at most when he moves. */
  primeStepDown: 5,
  /** Ambition from which a player who asked to leave wants a club with more pull. */
  leaverAmbition: 8,
  leaverAge: 32,
};

/** Contract length a club offers: longer for young players, one year at 33+. */
export function contractYears(age: number): number {
  if (age <= 23) return 5;
  if (age <= 27) return 4;
  if (age <= 30) return 3;
  if (age <= 32) return 2;
  return 1;
}
