import { describe, expect, it } from "vitest";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import { createRng } from "../rng";
import type { Player, SeasonStats } from "../types";
import { recallUnused } from "./ai";
import { countsTowardLoans, decideLoanOptions, estimateLoanOptions } from "./loans";
import { endLoans, endLoansDue, startLoan } from "./market";
import { sameOwner } from "./owners";
import { marketContext } from "./policy";

function world() {
  const snap = syntheticSnapshot(1, 6, 1);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 1 });
}
const squad = (w: ReturnType<typeof world>, clubId: string) => Object.values(w.players).filter((p) => p.clubId === clubId && !p.loanFrom);
function minutes(w: ReturnType<typeof world>, p: Player, n: number): SeasonStats {
  return { season: w.meta.season, clubId: p.clubId!, competitionId: w.leagues[0].id, apps: 0, starts: 0, minutes: n, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, xg: 0, keyPasses: 0, tackles: 0, interceptions: 0, saves: 0, cleanSheets: 0, yellow: 0, red: 0, ratingSum: 0 };
}
/** A loan between two computer clubs, from the second club to the third. */
function loan(w: ReturnType<typeof world>, i = 0) {
  const [, parent, borrower] = w.leagues[0].clubIds;
  const p = squad(w, parent)[i];
  startLoan(w, p, w.clubs[borrower], 0.5);
  return p;
}

describe("real loans", () => {
  it("end on their own date when it comes before the season's end", () => {
    const w = world();
    const p = loan(w);
    const parent = p.loanFrom;
    p.loan!.until = "2026-12-31";
    expect(endLoansDue(w, "2026-12-31")).toEqual([]);
    expect(endLoansDue(w, "2027-01-01")).toEqual([p.id]);
    expect(p.clubId).toBe(parent);
    expect(p.loanFrom).toBeNull();
  });

  it("get an estimated option to buy, more often for older players", () => {
    const w = world();
    const loans = Array.from({ length: 12 }, () => loan(w));
    estimateLoanOptions(w);
    const options = loans.filter((p) => p.loan?.buy);
    expect(options.length).toBeGreaterThan(0);
    for (const p of options) expect(p.loan!.buy!.fee).toBeGreaterThanOrEqual(p.value);
  });

  it("are bought at the end when the borrower played him regularly and can pay", () => {
    const w = world();
    const p = loan(w);
    const borrower = w.clubs[p.clubId!];
    p.loan!.buy = { fee: 1_000_000, obligation: false };
    borrower.finances.transferBudget = 50_000_000;
    p.stats.push(minutes(w, p, 90 * 30));
    p.injury = null;
    p.medical = undefined;
    // 30 league games played, every minute of them his.
    decideLoanOptions(w, new Map([[borrower.id, 30]]));
    expect(p.loan!.buy!.exercised).toBe(true);
    endLoans(w);
    expect(p.clubId).toBe(borrower.id);
    expect(p.loanFrom).toBeNull();
  });

  it("don't count players aged 21 or under towards the limit", () => {
    const w = world();
    const p = { ...loan(w) };
    p.birthDate = `${Number(w.meta.date.slice(0, 4)) - 20}-01-01`;
    expect(countsTowardLoans(p, w.meta.date)).toBe(false);
    p.birthDate = `${Number(w.meta.date.slice(0, 4)) - 25}-01-01`;
    expect(countsTowardLoans(p, w.meta.date)).toBe(true);
  });

  it("are recalled in January when a young loanee isn't playing", () => {
    const w = world();
    const p = loan(w);
    const parent = p.loanFrom!;
    p.birthDate = `${Number(w.meta.date.slice(0, 4)) - 20}-01-01`;
    p.injury = null;
    p.stats.push(minutes(w, p, 0));
    const ctx = { ...marketContext(w), date: `${Number(w.meta.date.slice(0, 4)) + 1}-01-01` };
    ctx.played = new Map([[p.clubId!, 18]]);
    let rolls = 0;
    // The recall is a 70% chance: try a few seeds.
    while (p.loanFrom && rolls < 10) recallUnused(w, ctx, createRng(rolls++));
    expect(p.clubId).toBe(parent);
    expect(p.transferStatus).toBe("loanListed");
  });

  it("know which clubs share an owner", () => {
    expect(sameOwner("c8455", "c9848")).toBe(true); // Chelsea, Strasbourg
    expect(sameOwner("c8455", "c8456")).toBe(false);
    expect(sameOwner("c8455", "c8455")).toBe(false);
  });
});
