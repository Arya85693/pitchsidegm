import { describe, expect, it } from "vitest";
import {
  calibrateToReal,
  crowd,
  debtPayment,
  DEBT,
  closeSeasonFinances,
  europeFor,
  financeDay,
  initFinances,
  LEAGUE_ECONOMY,
  ledgerTotals,
  matchdayPerGame,
  meritPayment,
  PARACHUTE,
  planTotal,
  resumeParachute,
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
    expect(meritPayment(1, premier)).toBe(19 * LEAGUE_ECONOMY.eng1.tvPerPlace);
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
    c.finances.commercial = 30 * M;
    const up = planTotal(revenuePlan(c, premier, null));
    expect(tvShare(c, championship)).toBeLessThan(tvShare(c, premier) / 5);
    const downNoParachute = planTotal(revenuePlan(c, championship, null));
    startParachute(c, premier);
    const down = planTotal(revenuePlan(c, championship, null));
    expect(down).toBeGreaterThan(downNoParachute);
    expect(down).toBeLessThan(up * 0.8);
    expect(c.finances.parachute?.schedule).toEqual(PARACHUTE.ENG.map((x) => Math.round(LEAGUE_ECONOMY.eng1.tvBase * x)));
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

describe("bank debt", () => {
  it("is repaid like a mortgage and clears in DEBT.years", () => {
    const pay = debtPayment(100 * M);
    expect(pay).toBeGreaterThan(100 * M * DEBT.rate);
    let owed = 100 * M;
    for (let y = 0; y < DEBT.years * 12; y++) owed = owed * (1 + DEBT.rate / 12) - pay / 12;
    expect(Math.abs(owed)).toBeLessThan(5 * M); // yearly sum paid monthly: within a few percent
  });

  it("is paid monthly in a save, shown as its own expense", () => {
    const w = world(4);
    const c = Object.values(w.clubs)[1];
    c.finances.debt = { amount: 50 * M };
    delete c.finances.plan;
    delete c.finances.costShare;
    initFinances(w);
    const before = c.finances.debt!.amount;
    playUntil(w, fakeSimulator, (x) => x.meta.date >= `${x.meta.date.slice(0, 4)}-09-02`, 60);
    expect(c.finances.ledger!.expenses.debt).toBeGreaterThan(0);
    expect(c.finances.debt!.amount).toBeLessThan(before);
  });
});

describe("real crowds", () => {
  it("starts from the real average, follows reputation, and never overfills the stadium", () => {
    const c = club(70, 40_000);
    c.attendance = { average: 25_000, reputation: 70 };
    const base = crowd(c);
    expect(base).toBeGreaterThan(20_000);
    expect(base).toBeLessThan(30_000);
    c.reputation = 80;
    expect(crowd(c)).toBeGreaterThan(base * 1.1);
    c.attendance = { average: 60_000, reputation: 70 };
    expect(crowd(c)).toBeLessThanOrEqual(0.99 * 40_000);
  });
});

describe("real accounts", () => {
  it("picks up a parachute already running when the save starts", () => {
    const c = club(60, 20_000);
    resumeParachute(c, premier, 2);
    const full = (() => { const d = club(60, 20_000); startParachute(d, premier); return d.finances.parachute!; })();
    expect(c.finances.parachute).toEqual({ seasonsLeft: full.schedule.length - 1, amount: full.schedule[1], schedule: full.schedule });
    const gone = club(60, 20_000);
    resumeParachute(gone, premier, 9);
    expect(gone.finances.parachute).toBeUndefined();
  });

  it("lands a club with a published split on its real matchday, commercial and domestic TV", () => {
    const c = club(70, 40_000);
    delete c.finances.commercial;
    c.finances.real = { season: "2024/25", revenue: 300 * M, matchday: 60 * M, broadcast: 180 * M, commercial: 60 * M, uefa: 30 * M, europe: "ucl" };
    calibrateToReal(c, premier, 5);
    const plan = revenuePlan(c, premier, null);
    expect(plan.matchday).toBeCloseTo(60 * M, -5);
    expect(plan.commercial).toBe(60 * M);
    // Domestic TV with the merit for 5th: 180m less 30m of UEFA money.
    expect(plan.tv + meritPayment(5, premier)).toBeCloseTo(150 * M, -5);
  });

  it("scales matchday and commercial together when only the total is known", () => {
    const c = club(60, 20_000);
    c.finances.commercial = 20 * M;
    const before = revenuePlan(c, championship, null);
    c.finances.real = { season: "2024/25", revenue: before.tv + 2 * (before.matchday + 20 * M) };
    calibrateToReal(c, championship, 10);
    const after = revenuePlan(c, championship, null);
    expect(after.matchday).toBeCloseTo(2 * before.matchday, -4);
    expect(after.commercial).toBe(40 * M);
    expect(planTotal(after)).toBeCloseTo(c.finances.real.revenue, -5);
  });

  it("keeps a club's own TV deal to the league it was measured in", () => {
    const c = club(70, 40_000);
    c.finances.tvExtra = { leagueId: "eng1", amount: 20 * M };
    expect(tvShare(c, premier) - tvShare({ ...c, finances: { ...c.finances, tvExtra: undefined } }, premier)).toBe(20 * M);
    expect(tvShare(c, championship)).toBe(tvShare({ ...c, finances: { ...c.finances, tvExtra: undefined } }, championship));
  });
});
