import { describe, expect, it } from "vitest";
import {
  closeSeasonFinances,
  europeFor,
  financeDay,
  ledgerTotals,
  matchdayPerGame,
  meritPayment,
  planTotal,
  revenuePlan,
  startParachute,
  tvShare,
} from "./finance";
import { newGame, playDay, playUntil, seasonComplete } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { Club, League } from "./types";

const M = 1_000_000;

function world(seed = 1) {
  const snap = syntheticSnapshot(1, 6, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

const premier: League = {
  id: "eng1", name: "Premier League", shortName: "PL", country: "ENG", tier: 1,
  clubIds: Array.from({ length: 20 }, (_, i) => `c${i}`),
  europe: { ucl: [1, 2, 3, 4], uel: [5], uecl: [] }, relegation: [18, 19, 20],
};
const championship: League = { ...premier, id: "eng2", name: "Championship", tier: 2, europe: { ucl: [], uel: [], uecl: [] } };

function club(rep: number, capacity: number): Club {
  const w = world();
  const c = structuredClone(Object.values(w.clubs)[0]);
  c.reputation = rep;
  c.capacity = capacity;
  c.leagueId = "eng1";
  c.finances.commercial = 200 * M;
  return c;
}

describe("revenue pieces", () => {
  it("pays merit money by place and nothing for last", () => {
    expect(meritPayment(20, premier)).toBe(0);
    expect(meritPayment(1, premier)).toBe(19 * 3.5 * M);
    expect(meritPayment(1, championship)).toBe(0);
  });

  it("gives a big full stadium a believable matchday", () => {
    const perGame = matchdayPerGame(club(94, 60_000), premier);
    expect(perGame).toBeGreaterThan(4 * M);
    expect(perGame).toBeLessThan(8 * M);
    expect(matchdayPerGame(club(55, 25_000), premier)).toBeLessThan(perGame / 3);
  });

  it("maps finishing places to Europe", () => {
    expect(europeFor(1, premier)).toBe("ucl");
    expect(europeFor(5, premier)).toBe("uel");
    expect(europeFor(6, premier)).toBeNull();
  });

  it("earns far less in the second tier, softened by a parachute", () => {
    const c = club(80, 40_000);
    const up = planTotal(revenuePlan(c, premier, null));
    expect(tvShare(c, championship)).toBeLessThan(tvShare(c, premier) / 5);
    const downNoParachute = planTotal(revenuePlan(c, championship, null));
    startParachute(c, premier);
    const down = planTotal(revenuePlan(c, championship, null));
    expect(down).toBeGreaterThan(downNoParachute);
    expect(down).toBeLessThan(up * 0.8);
    expect(c.finances.parachute?.schedule).toEqual([66 * M, 54 * M, 24 * M]);
  });
});

describe("money through a season", () => {
  it("pays wages and instalments on the 1st, and the ledger matches the balance", () => {
    const w = world(2);
    const c = Object.values(w.clubs)[0];
    const before = c.finances.balance;
    financeDay(w, "2026-09-01", []);
    const l = c.finances.ledger!;
    expect(l.expenses.wages).toBeGreaterThan(0);
    expect(l.income.tv).toBeGreaterThan(0);
    expect(c.finances.balance - before).toBe(ledgerTotals(l).profit);
    financeDay(w, "2026-09-02", []);
    expect(c.finances.balance - before).toBe(ledgerTotals(l).profit);
  });

  it("closes the books, sets budgets and tells the user's board story", () => {
    const w = world(3);
    playUntil(w, fakeSimulator, seasonComplete, 400);
    playDay(w, fakeSimulator);
    for (const c of Object.values(w.clubs)) {
      expect(c.financeHistory?.length).toBe(1);
      expect(c.finances.ledger?.season).toBe(w.meta.season);
      expect(c.finances.transferBudget).toBeGreaterThanOrEqual(0);
      expect(c.finances.wageBudget).toBeGreaterThan(0);
    }
    expect(w.news.some((n) => n.category === "board" && n.clubIds.includes(w.meta.userClubId) && /budget|cost/i.test(n.headline))).toBe(true);
  });

  it("makes a club in the red cut costs", () => {
    const w = world(4);
    playUntil(w, fakeSimulator, seasonComplete, 400);
    const c = Object.values(w.clubs)[1];
    c.finances.balance = -50 * M;
    const record = { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null };
    const league = w.leagues[0];
    record.tables = { [league.id]: league.clubIds.map((id) => ({ clubId: id, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 })) };
    const reports = closeSeasonFinances(w, record);
    const r = reports.find((x) => x.clubId === c.id)!;
    expect(r.cuts).toBe(true);
    expect(r.wageBudget * 52).toBeLessThanOrEqual(r.wagesNow * 0.9 + 52_000);
  });

  it("makes a cash-rich computer club invest in facilities, but not the user's club", () => {
    const w = world(5);
    playUntil(w, fakeSimulator, seasonComplete, 400);
    const league = w.leagues[0];
    const ai = w.clubs[league.clubIds.find((id) => id !== w.meta.userClubId)!];
    const user = w.clubs[w.meta.userClubId];
    ai.finances.balance = 900 * M;
    user.finances.balance = 900 * M;
    const record = { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null };
    record.tables = { [league.id]: league.clubIds.map((id) => ({ clubId: id, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 })) };
    closeSeasonFinances(w, record);
    const spent = ai.finances.ledger?.expenses.facilities ?? 0;
    expect(spent).toBeGreaterThan(300 * M);
    expect(ai.finances.balance).toBeGreaterThan(ai.finances.transferBudget);
    expect(user.finances.ledger?.expenses.facilities ?? 0).toBe(0);
  });
});
