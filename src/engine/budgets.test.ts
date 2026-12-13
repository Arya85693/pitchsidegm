import { describe, expect, it } from "vitest";
import { BUDGET_TUNING, askBoard, boardRoom, moveBudget } from "./budgets";
import { addDays } from "./calendar";
import { FINANCE_TUNING, bookTransfer, reinvestShare, weeklyWageBill } from "./finance";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

const M = 1_000_000;

function setup() {
  const snap = syntheticSnapshot(1, 6, 4);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  const me = w.clubs[w.meta.userClubId];
  return { w, me, f: me.finances };
}

describe("moving money between budgets", () => {
  it("swaps transfer budget for wage budget at a year of wages, and back", () => {
    const { w, f } = setup();
    f.transferBudget = 10 * M;
    const wages = f.wageBudget;
    expect(moveBudget(w, 20_000).ok).toBe(true);
    expect(f.wageBudget).toBe(wages + 20_000);
    expect(f.transferBudget).toBe(10 * M - 20_000 * BUDGET_TUNING.weeks);
    expect(moveBudget(w, -20_000).ok).toBe(true);
    expect(f.transferBudget).toBe(10 * M);
    expect(f.wageBudget).toBe(wages);
  });

  it("won't spend more than the transfer budget or cut wages below the bill", () => {
    const { w, me, f } = setup();
    f.transferBudget = 1 * M;
    expect(moveBudget(w, 100_000).ok).toBe(false);
    f.wageBudget = weeklyWageBill(w, me.id) + 5_000;
    expect(moveBudget(w, -10_000).text).toMatch(/already pay/);
  });

  it("is blocked while the financial rules restrict the market", () => {
    const { w, me, f } = setup();
    f.transferBudget = 10 * M;
    me.fairPlay = { ...(me.fairPlay ?? {}), restriction: { kind: "laliga-limit", season: w.meta.season, reinvest: 0.2 } } as typeof me.fairPlay;
    expect(moveBudget(w, 10_000).text).toMatch(/restricted/);
  });
});

describe("asking the board for more", () => {
  it("gives what it can spare, then won't discuss money again for 90 days", () => {
    const { w, f } = setup();
    f.ownerWealth = 2;
    f.balance = f.transferBudget + FINANCE_TUNING.reserveShare * f.revenueBase + 40 * M;
    const room = boardRoom(w, "transfer");
    expect(room.max).toBeGreaterThanOrEqual(19.5 * M);
    expect(room.max).toBeLessThanOrEqual(20 * M);
    const before = f.transferBudget;
    const r = askBoard(w, "transfer", 10 * M);
    expect(r.ok).toBe(true);
    expect(f.transferBudget).toBe(before + 10 * M);
    expect(askBoard(w, "transfer", 1 * M).text).toMatch(/won't discuss money/);
    w.meta.date = addDays(w.meta.date, BUDGET_TUNING.requestGap);
    expect(boardRoom(w, "transfer").nextOn).toBeNull();
  });

  it("offers part of a big request, and says no to one far beyond its means", () => {
    const { w, f } = setup();
    f.ownerWealth = 2;
    f.balance = f.transferBudget + FINANCE_TUNING.reserveShare * f.revenueBase + 20 * M; // can find €10M
    const before = f.transferBudget;
    expect(askBoard(w, "transfer", 30 * M).text).toMatch(/offers/);
    expect(f.transferBudget).toBe(before + 10 * M);
    const other = setup();
    other.f.ownerWealth = 2;
    other.f.balance = other.f.transferBudget + FINANCE_TUNING.reserveShare * other.f.revenueBase + 20 * M;
    expect(askBoard(other.w, "transfer", 100 * M).ok).toBe(false);
    expect(other.f.transferBudget).toBe(before);
  });

  it("has nothing for a club in the red, but rich owners put money in", () => {
    const { w, f } = setup();
    f.balance = -5 * M;
    f.ownerWealth = 2;
    expect(boardRoom(w, "transfer").why).toMatch(/in the red/);
    f.ownerWealth = 5;
    const cash = f.balance;
    expect(askBoard(w, "transfer", 20 * M).ok).toBe(true);
    expect(f.balance).toBe(cash + 20 * M);
    expect(f.ledger!.income.owner).toBeGreaterThanOrEqual(20 * M);
  });
});

describe("reinvesting sale fees", () => {
  it("depends on the owners, the club's cash and the financial rules", () => {
    const { w, me, f } = setup();
    f.balance = 0.1 * f.revenueBase;
    f.ownerWealth = 2;
    expect(reinvestShare(w, me)).toBe(0.6);
    f.ownerWealth = 5;
    expect(reinvestShare(w, me)).toBe(1);
    f.ownerWealth = 2;
    f.balance = f.revenueBase;
    expect(reinvestShare(w, me)).toBeCloseTo(0.7);
    f.balance = -1;
    expect(reinvestShare(w, me)).toBe(FINANCE_TUNING.reinvestInDebt);
    me.fairPlay = { ...(me.fairPlay ?? {}), restriction: { kind: "laliga-limit", season: w.meta.season, reinvest: 0.2 } } as typeof me.fairPlay;
    expect(reinvestShare(w, me)).toBe(0.2);
  });

  it("adds that share of a fee to the seller's transfer budget", () => {
    const { w, me, f } = setup();
    f.ownerWealth = 4;
    f.balance = 0;
    const before = f.transferBudget;
    bookTransfer(w, null, me.id, 10 * M);
    expect(f.transferBudget).toBe(before + 9 * M);
  });
});
