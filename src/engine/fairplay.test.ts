import { describe, expect, it } from "vitest";
import { FAIRPLAY_TUNING, fairPlayReview, rulesResult } from "./fairplay";
import { amortisation, bookSale, bookValue, clubAmortisation } from "./fairplay-books";
import { bookTransfer, emptyLedger, type Ledger } from "./finance";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { Club, TableRow } from "./types";
import type { GameWorld, SeasonRecord } from "./world";

const M = 1_000_000;
const t = FAIRPLAY_TUNING;

function world(country = "ENG", tier = 1): GameWorld {
  const snap = syntheticSnapshot(2, 6, 3);
  const w = newGame(snap, { userClubId: snap.leagues[1].clubIds[0], startMode: "season-start", seed: 3 });
  w.leagues[0].country = country;
  w.leagues[0].tier = tier;
  w.leagues[1].country = country;
  w.leagues[1].tier = tier === 1 ? 2 : 1;
  for (const c of Object.values(w.clubs)) c.country = country;
  // No fees on the books: each test sets the season's result directly.
  for (const p of Object.values(w.players)) p.book = null;
  return w;
}

/** A closed season with this much revenue and this result on the rules' books (no operating costs). */
function ledger(season: string, revenue: number, result: number, europe = 0): Ledger {
  const l = emptyLedger(season, 0);
  l.income.tv = revenue - europe;
  l.income.europe = europe;
  l.expenses.wages = revenue - result;
  return l;
}

function record(w: GameWorld, season: string): SeasonRecord {
  const tables: Record<string, TableRow[]> = {};
  for (const l of w.leagues) tables[l.id] = l.clubIds.map((clubId) => ({ clubId }) as TableRow);
  return { season, tables, champions: {}, topScorers: {}, userFinish: null };
}

/** Close a season for one club with the given result, then run the rules. */
function close(w: GameWorld, club: Club, season: string, revenue: number, result: number, europe = 0) {
  club.financeHistory = [...(club.financeHistory ?? []), ledger(season, revenue, result, europe)];
  w.meta.season = season;
  return fairPlayReview(w, record(w, season)).find((c) => c.season === season && club.fairPlay?.checks.includes(c));
}

describe("the rules' books", () => {
  it("leaves out fees and owner money but counts profit on sales", () => {
    const l = emptyLedger("2026/2027", 0);
    l.income.tv = 100 * M;
    l.income.owner = 50 * M;
    l.income.transfers = 40 * M;
    l.saleProfit = 30 * M;
    l.expenses.wages = 80 * M;
    l.expenses.operating = 20 * M;
    l.expenses.transfers = 60 * M;
    const r = rulesResult(l, 25 * M);
    expect(r.revenue).toBe(100 * M);
    expect(r.result).toBe(100 * M + 30 * M - 80 * M - 25 * M - 20 * M * (1 - t.allowableShare));
  });

  it("spreads a fee over the contract and books profit over what is left of it", () => {
    const w = world();
    const p = Object.values(w.players).find((x) => x.clubId)!;
    bookSale(w, p, null, 50 * M, 5);
    expect(amortisation(p, 2026)).toBe(10 * M);
    expect(bookValue(p, 2028)).toBe(30 * M);
    expect(amortisation(p, 2031)).toBe(0);
    expect(clubAmortisation(w, p.clubId!, 2026)).toBe(10 * M);
    const seller = w.clubs[p.clubId!];
    w.meta.season = "2028/2029";
    seller.finances.ledger = emptyLedger("2028/2029", 0);
    bookSale(w, p, seller.id, 45 * M, 4);
    expect(seller.finances.ledger.saleProfit).toBe(15 * M);
  });
});

describe("England", () => {
  it("charges a levy for a small Premier League overspend and docks points past the red line", () => {
    const w = world();
    const [a, b] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    const small = close(w, a, "2026/2027", 300 * M, -(t.seasonLoss.eng1 + 30 * M))!;
    expect(small.fine).toBe(Math.round(30 * M * (30 / 300)));
    expect(small.points ?? 0).toBe(0);
    expect(a.pointsAdjustment).toBe(0);
    // Way past the allowance (30% of revenue = 90M): 6 points plus one per 7.5M beyond it.
    const big = close(w, b, "2026/2027", 300 * M, -(t.seasonLoss.eng1 + 90 * M + 16 * M))!;
    expect(big.points).toBe(t.scrPointsBase + 2);
    expect(b.pointsAdjustment).toBe(-(t.scrPointsBase + 2));
    expect(b.fairPlay?.allowance).toBe(0);
  });

  it("gives back the allowance after compliant seasons", () => {
    const w = world();
    const a = w.clubs[w.leagues[0].clubIds[0]];
    close(w, a, "2026/2027", 300 * M, -(t.seasonLoss.eng1 + 60 * M));
    expect(a.fairPlay?.allowance).toBeCloseTo(0.1, 5);
    close(w, a, "2027/2028", 300 * M, 0);
    expect(a.fairPlay?.allowance).toBeCloseTo(0.2, 5);
  });

  it("docks Championship points for three-year losses, and never twice for the same seasons", () => {
    const w = world("ENG", 2);
    const a = w.clubs[w.leagues[0].clubIds[0]];
    close(w, a, "2026/2027", 40 * M, -12 * M);
    expect(a.pointsAdjustment).toBe(0);
    // 12 + 66 = 78M lost against 3 x 15M allowed (the missing year counts as break-even): 33M over, 3 + 4 points.
    const c = close(w, a, "2027/2028", 40 * M, -66 * M)!;
    expect(c.points).toBe(t.psrPointsBase + 4);
    a.pointsAdjustment = 0;
    const next = close(w, a, "2028/2029", 40 * M, -10 * M)!;
    expect(next.points ?? 0).toBe(0);
  });

  it("puts a club that runs out of money into administration", () => {
    const w = world("ENG", 2);
    const a = w.clubs[w.leagues[0].clubIds[0]];
    a.finances.balance = -30 * M;
    const c = close(w, a, "2026/2027", 40 * M, 0)!;
    expect(c.points).toBe(12);
    expect(a.finances.balance).toBe(0);
  });
});

describe("UEFA", () => {
  it("fines a club in Europe for three-year losses, mostly suspended until it breaks the rule again", () => {
    const w = world("GER");
    const a = w.clubs[w.leagues[0].clubIds[0]];
    a.finances.balance = -1;
    const c = close(w, a, "2026/2027", 400 * M, -(t.uefaLoss + 40 * M), 50 * M)!;
    const total = Math.round(40 * M * t.uefaFineShare);
    // A 100M loss on 400M revenue also breaks the squad cost rule: 80M past the 5% line.
    const squad = Math.round((100 * M - t.overLine * 400 * M) * t.uefaSquadFineShare);
    expect(c.fine).toBe(squad + Math.round(total * t.uefaPayNow));
    expect(a.fairPlay?.suspendedFine).toBe(total - Math.round(total * t.uefaPayNow));
    const second = close(w, a, "2027/2028", 400 * M, -10 * M, 50 * M)!;
    expect(second.fine).toBeGreaterThan(a.fairPlay!.suspendedFine!);
  });
});

describe("Spain, Italy and France", () => {
  it("lets a Spanish club over its limit reinvest only a fifth of what it sells", () => {
    const w = world("ESP");
    const a = w.clubs[w.leagues[0].clubIds[0]];
    const buyer = w.clubs[w.leagues[0].clubIds[1]];
    a.finances.transferBudget = 30 * M;
    close(w, a, "2026/2027", 200 * M, -20 * M);
    expect(a.fairPlay?.restriction?.kind).toBe("laliga-limit");
    expect(a.finances.transferBudget).toBe(0);
    w.meta.season = "2027/2028";
    a.finances.ledger = emptyLedger("2027/2028", 0);
    buyer.finances.ledger = emptyLedger("2027/2028", 0);
    buyer.finances.transferBudget = 100 * M;
    bookTransfer(w, buyer.id, a.id, 50 * M);
    expect(a.finances.transferBudget).toBe(10 * M);
  });

  it("puts an Italian club on saldo zero unless its owners put money in", () => {
    const w = world("ITA");
    const [a, b] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    b.finances.ownerWealth = 4;
    close(w, a, "2026/2027", 150 * M, -20 * M);
    expect(a.fairPlay?.restriction?.kind).toBe("saldo-zero");
    expect(a.fairPlay?.restriction?.reinvest).toBe(1);
    const before = b.finances.balance;
    close(w, b, "2026/2027", 150 * M, -20 * M);
    expect(b.fairPlay?.restriction ?? null).toBeNull();
    expect(b.finances.balance).toBe(before + 20 * M);
  });

  it("escalates in France: supervision, a ban on paid signings, then administrative relegation", () => {
    const w = world("FRA");
    const top = w.leagues[0];
    const second = w.leagues[1];
    const a = w.clubs[top.clubIds[0]];
    a.finances.balance = -1 * M;
    close(w, a, "2026/2027", 100 * M, -5 * M);
    expect(a.fairPlay?.restriction?.kind).toBe("dncg-supervision");
    a.finances.balance = -30 * M;
    close(w, a, "2027/2028", 100 * M, -20 * M);
    expect(a.fairPlay?.restriction?.kind).toBe("dncg-ban");
    expect(a.transferBanUntil).toBe("2029-05-31");
    // Still deep in the red a year later: down a division; the best relegated club stays up.
    const relegated = top.clubIds[top.clubIds.length - 1];
    second.clubIds.push(relegated);
    top.clubIds = top.clubIds.filter((id) => id !== relegated);
    w.clubs[relegated].leagueId = second.id;
    a.finances.balance = -50 * M;
    const season = "2028/2029";
    a.financeHistory = [...(a.financeHistory ?? []), ledger(season, 100 * M, -20 * M)];
    w.meta.season = season;
    const rec = record(w, season);
    rec.tables[top.id] = [...top.clubIds, relegated].map((clubId) => ({ clubId }) as TableRow);
    rec.moves = [{ clubId: relegated, from: top.id, to: second.id, how: "relegated" }];
    fairPlayReview(w, rec);
    expect(a.leagueId).toBe(second.id);
    expect(w.clubs[relegated].leagueId).toBe(top.id);
  });
});

describe("owners who gamble", () => {
  it("raises some budgets with borrowed money, the same way every time", () => {
    const run = () => {
      const w = world();
      const out: number[] = [];
      for (let y = 2026; y < 2036; y++) {
        const season = `${y}/${y + 1}`;
        for (const c of Object.values(w.clubs)) c.financeHistory = [...(c.financeHistory ?? []), ledger(season, 100 * M, 0)];
        w.meta.season = season;
        const budgets = Object.values(w.clubs).map((c) => c.finances.transferBudget);
        fairPlayReview(w, record(w, season));
        Object.values(w.clubs).forEach((c, i) => out.push(c.finances.transferBudget - budgets[i]));
      }
      return out;
    };
    const a = run();
    expect(a).toEqual(run());
    const gambles = a.filter((x) => x > 0).length;
    // About 4% a summer for ordinary clubs: 12 clubs x 10 summers.
    expect(gambles).toBeGreaterThan(0);
    expect(gambles).toBeLessThan(20);
  });
});
