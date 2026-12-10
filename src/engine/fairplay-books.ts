/**
 * The books the financial rules read: transfer fees spread over a player's contract
 * (amortisation) and profit on sales, the way clubs report them. Cash still moves on the
 * day of a deal (finance.ts); these figures only feed the rule checks in fairplay.ts.
 */
import { seasonStartYear } from "./calendar";
import type { Player } from "./types";
import type { GameWorld } from "./world";

export const BOOKS_TUNING = {
  /** Most inherited amortisation a club starts with, as a multiple of its transfer budget. */
  openingCarry: 1,
};

/** What is left of a player's fee on the books in the season starting `year`. */
export function bookValue(p: Player, year: number): number {
  const b = p.book;
  if (!b || b.years <= 0) return 0;
  return Math.max(0, b.cost * (1 - (year - b.from) / b.years));
}

/** This season's amortisation charge for one player. */
export function amortisation(p: Player, year: number): number {
  const b = p.book;
  if (!b || b.years <= 0 || year < b.from || year >= b.from + b.years) return 0;
  return b.cost / b.years;
}

/** A club's amortisation charge for the season starting `year` (its own players, out on loan or not). */
export function clubAmortisation(world: GameWorld, clubId: string, year: number): number {
  let total = 0;
  for (const p of Object.values(world.players)) {
    if (p.retired) continue;
    const owner = p.loanFrom ?? p.clubId;
    if (owner === clubId) total += amortisation(p, year);
  }
  return total;
}

/** Record a sale on both sets of books, then start the buyer's book for him. */
export function bookSale(world: GameWorld, p: Player, sellerId: string | null, fee: number, years: number): void {
  const year = seasonStartYear(world.meta.season);
  const seller = sellerId ? world.clubs[sellerId] : undefined;
  const ledger = seller?.finances.ledger;
  if (ledger) ledger.saleProfit = (ledger.saleProfit ?? 0) + fee - bookValue(p, year);
  p.book = fee > 0 ? { cost: fee, from: year, years: Math.max(1, years) } : null;
}

/**
 * A save starts with real squads whose fees aren't in the data: recent signings (not from
 * the academy, at the club under four years) are put on the books at about their value,
 * spread over the years from joining to the end of their contract (at most five).
 */
export function estimateOpeningBooks(world: GameWorld): void {
  const year = seasonStartYear(world.meta.season);
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.academy || p.book !== undefined) continue;
    const joined = Number(p.joined.slice(0, 4)) - (Number(p.joined.slice(5, 7)) < 7 ? 1 : 0);
    if (!(year - joined < 4) || p.value < 2_000_000) {
      p.book = null;
      continue;
    }
    const years = Math.max(1, Math.min(5, p.contract.expires - joined));
    p.book = { cost: Math.round(p.value * 0.85), from: joined, years };
  }
  // Fees in the data are estimated from today's values, which can run ahead of what the game's
  // budgets could have paid. Scale each club's books so the inherited charge is at most what it
  // spends in a normal year (`openingCarry` times its transfer budget).
  const charge = new Map<string, number>();
  for (const p of Object.values(world.players)) if (p.clubId && p.book) charge.set(p.clubId, (charge.get(p.clubId) ?? 0) + amortisation(p, year));
  for (const p of Object.values(world.players)) {
    if (!p.clubId || !p.book) continue;
    const club = world.clubs[p.clubId];
    const allowed = BOOKS_TUNING.openingCarry * (club?.finances.transferBudget ?? 0);
    const now = charge.get(p.clubId) ?? 0;
    if (now > allowed && now > 0) p.book.cost = Math.round(p.book.cost * (allowed / now));
  }
}
