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
  intercept: 2.8354,
  perOverall: 0.0677,
  // The fit gives +0.0305 (veterans on old big contracts earn more), but a player getting
  // older should not ask for more, so the game uses 0 here.
  perYearOver30: 0,
  perReputation: 0.0432,
  leagueOffset: { eng1: 0, esp1: -0.1776, ger1: -0.2279, ita1: -0.4133, fra1: -0.5606 } as Record<string, number>,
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

/** How much the selling club values the player beyond the market: key players cost more. */
export function importance(p: Player, squad: Player[]): number {
  if (squadRank(p, squad) <= 3) return 1.6;
  if (isStarter(p, squad)) return 1.35;
  if (squadRank(p, squad) <= 16) return 1.05;
  return 0.9;
}

export const STATUS_DISCOUNT: Record<Player["transferStatus"], number> = {
  none: 1,
  unsettled: 0.92,
  requested: 0.82,
  listed: 0.8,
  loanListed: 0.85,
};

/**
 * The fee the selling club wants. `seasonEndYear` is the year the current season ends
 * (contracts expire on 30 June of their final year).
 */
export function askingPrice(p: Player, squad: Player[], seasonEndYear: number, sellerWealth = 2): number {
  const yearsLeft = p.contract.expires - seasonEndYear; // 0 = in the final year
  const rich = sellerWealth >= 4 ? 1.1 : 1;
  const price = p.value * contractFactor(yearsLeft) * importance(p, squad) * STATUS_DISCOUNT[p.transferStatus] * rich;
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
  const drop = (currentClub ? pull(currentClub) : 0) - pull(buyer);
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
