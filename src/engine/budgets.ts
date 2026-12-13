/**
 * The user's budgets between the board's summer plans (finance.ts):
 *
 * - **Moving money.** The transfer budget and the wage budget can be swapped at a year of
 *   wages: €52 of transfer budget buys €1 a week of wage budget, and back. The wage budget
 *   can't be cut below the wages already being paid.
 * - **Asking the board for more.** Once every 90 days. The board looks at what the club can
 *   spare (cash above its reserve, after the budget and the instalments it still owes), what
 *   the owners will put in, and how happy it is with the manager. It gives what was asked, part
 *   of it, or nothing.
 * - Neither is allowed while a financial rule restricts the club's market (fairplay.ts).
 */
import { addDays, daysBetween, formatDay } from "./calendar";
import { FINANCE_TUNING, euros, weeklyWageBill } from "./finance";
import { boardConfidence } from "./managers";
import { deferredOwed } from "./transfers/negotiation";
import type { Club } from "./types";
import type { GameWorld } from "./world";

export const BUDGET_TUNING = {
  /** Euros of transfer budget per euro a week of wage budget: a year of wages. */
  weeks: 52,
  /** Days between requests to the board. */
  requestGap: 90,
  /** Share of the cash above the reserve the board will commit on request. */
  fromCash: 0.5,
  /** The most the wage budget rises on one request, as a share of it. */
  maxWageRise: 0.1,
  /** Below this share of the request, the board says no rather than offer a token. */
  minShare: 0.25,
};

export interface BoardRequest {
  date: string;
  clubId: string;
  kind: "transfer" | "wage";
  /** Euros for transfers; euros a week for wages. */
  asked: number;
  granted: number;
}

const roundTo = (v: number, step: number) => Math.floor(v / step) * step;

/** Why the club's budgets can't be changed now, or null. */
function frozen(world: GameWorld, club: Club): string | null {
  const r = club.fairPlay?.restriction;
  if (r && r.season === world.meta.season) return "The club's market is restricted by the financial rules: the budgets can't be changed this season.";
  return null;
}

/** Move money between the budgets: `weekly` euros a week into the wage budget (negative: out of it). */
export function moveBudget(world: GameWorld, weekly: number): { ok: boolean; text: string } {
  const club = world.clubs[world.meta.userClubId];
  const f = club.finances;
  const why = frozen(world, club);
  if (why) return { ok: false, text: why };
  const w = Math.round(weekly / 1000) * 1000;
  if (w === 0) return { ok: false, text: "Choose an amount to move." };
  const cost = w * BUDGET_TUNING.weeks;
  if (w > 0 && cost > f.transferBudget) return { ok: false, text: "There isn't that much in the transfer budget." };
  if (w < 0 && f.wageBudget + w < weeklyWageBill(world, club.id)) return { ok: false, text: "The wage budget can't go below the wages you already pay." };
  f.transferBudget -= cost;
  f.wageBudget += w;
  return { ok: true, text: w > 0 ? `${euros(cost)} moved from transfers: ${euros(w)} a week more for wages.` : `${euros(-w)} a week moved from wages: ${euros(-cost)} more for transfers.` };
}

/** How the board feels about giving more: 1 happy, 0.5 lukewarm, 0 not until results improve. */
function mood(world: GameWorld): number {
  const c = boardConfidence(world);
  if (!c || c.risk < 0.01) return 1;
  return c.risk < 0.05 ? 0.5 : 0;
}

/** The most the board would add now (euros for transfers; euros a week for wages), and why not, if nothing. */
export function boardRoom(world: GameWorld, kind: BoardRequest["kind"]): { max: number; why: string | null; nextOn: string | null } {
  const t = BUDGET_TUNING;
  const club = world.clubs[world.meta.userClubId];
  const f = club.finances;
  const last = (world.boardRequests ?? []).filter((r) => r.clubId === club.id).at(-1);
  const wait = last ? t.requestGap - daysBetween(last.date, world.meta.date) : 0;
  if (wait > 0) {
    const d = addDays(world.meta.date, wait);
    return { max: 0, why: `The board won't discuss money again until ${formatDay(d)}.`, nextOn: d };
  }
  const why = frozen(world, club);
  if (why) return { max: 0, why, nextOn: null };
  const m = mood(world);
  if (m === 0) return { max: 0, why: "The board wants better results before it puts in more money.", nextOn: null };
  const wealth = f.ownerWealth ?? 2;
  if (f.balance < 0 && wealth < 4) return { max: 0, why: "The club is in the red: there is nothing more to give.", nextOn: null };
  const reserve = FINANCE_TUNING.reserveShare * f.revenueBase;
  const spare = Math.max(0, f.balance - reserve - f.transferBudget - deferredOwed(world, club.id));
  // Owners with money will top it up (the summer's investment again, at most).
  const owner = wealth >= 3 ? FINANCE_TUNING.ownerInvestment[wealth - 1] : 0;
  const pot = (t.fromCash * spare + owner) * m;
  const max = kind === "transfer"
    ? roundTo(pot, 500_000)
    : roundTo(Math.min(pot / t.weeks, f.wageBudget * t.maxWageRise), 1000);
  return { max, why: max > 0 ? null : "The club has no money to spare.", nextOn: null };
}

/** Ask the board for more: `amount` euros for transfers, or euros a week for wages. */
export function askBoard(world: GameWorld, kind: BoardRequest["kind"], amount: number): { ok: boolean; text: string } {
  const t = BUDGET_TUNING;
  const club = world.clubs[world.meta.userClubId];
  const f = club.finances;
  const asked = kind === "transfer" ? roundTo(amount, 500_000) : roundTo(amount, 1000);
  if (asked <= 0) return { ok: false, text: "Choose an amount to ask for." };
  const room = boardRoom(world, kind);
  if (room.nextOn) return { ok: false, text: room.why! };
  const granted = room.max >= asked ? asked : room.max >= t.minShare * asked ? room.max : 0;
  (world.boardRequests ??= []).push({ date: world.meta.date, clubId: club.id, kind, asked, granted });
  if (granted === 0) return { ok: false, text: room.why ?? `The board turns you down: ${kind === "transfer" ? euros(asked) : `${euros(asked)} a week`} is more than the club can find.` };
  // Whatever the club's spare cash can't cover, the owners put in.
  const cost = kind === "transfer" ? granted : granted * t.weeks;
  const reserve = FINANCE_TUNING.reserveShare * f.revenueBase;
  const spare = Math.max(0, f.balance - reserve - f.transferBudget - deferredOwed(world, club.id));
  const fromOwner = Math.max(0, Math.round(cost - t.fromCash * spare));
  if (fromOwner > 0) {
    f.balance += fromOwner;
    if (f.ledger) f.ledger.income.owner += fromOwner;
  }
  if (kind === "transfer") f.transferBudget += granted;
  else f.wageBudget += granted;
  const what = kind === "transfer" ? `${euros(granted)} more for transfers` : `${euros(granted)} a week more for wages`;
  return { ok: true, text: granted === asked ? `The board agrees: ${what}.` : `The board can't find all of it, but offers ${what}.` };
}
