import { describe, expect, it } from "vitest";
import { overall } from "../ratings";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import { feeAdvice, wageAdvice } from "./advice";
import { NEGOTIATION_TUNING, bidFee, feeAnger, openTalks, scoutEstimate, talksDay, tension } from "./negotiation";

function setup(seed = 5) {
  const snap = syntheticSnapshot(1, 6, seed);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
  w.meta.date = "2026-07-15";
  const me = w.clubs[w.meta.userClubId];
  me.reputation = 95;
  me.finances.transferBudget = 500_000_000;
  me.finances.wageBudget = 10_000_000;
  const sellerId = w.leagues[0].clubIds[3];
  const target = Object.values(w.players).filter((p) => p.clubId === sellerId).sort((a, b) => overall(a) - overall(b))[5];
  target.joined = "2020-07-01";
  target.value = 20_000_000;
  const mine = Object.values(w.players).filter((p) => p.clubId === me.id).sort((a, b) => overall(b) - overall(a));
  return { w, me, target, mine };
}

describe("the scout's fee advice", () => {
  it("gives a range that matches the scout's estimate once talks open, with an opening bid that won't offend", () => {
    const { w, target } = setup();
    const a = feeAdvice(w, target)!;
    expect(a.low).toBeLessThanOrEqual(a.high);
    expect(a.high).toBeLessThanOrEqual(a.ask);
    expect(a.open).toBeLessThan(a.low);
    const { neg } = openTalks(w, target.id);
    expect(scoutEstimate(w, neg!).low).toBe(a.low);
    expect(a.open).toBeGreaterThanOrEqual(neg!.floor * 0.7);
    expect(bidFee(w, neg!.id, { fee: a.high, instalments: 1 }).ok).toBe(true);
  });

  it("says when the price is beyond the budget", () => {
    const { w, me, target } = setup();
    me.finances.transferBudget = 1_000_000;
    expect(feeAdvice(w, target)!.verdict).toBe("budget");
  });
});

describe("the scout's contract advice", () => {
  it("renews a young starter, gives an ageing starter a short deal, lets an old squad player go", () => {
    const { w, mine } = setup();
    const star = mine[0];
    star.birthDate = "2004-01-01";
    expect(wageAdvice(w, star)!.verdict).toBe("renew");
    star.birthDate = "1994-01-01";
    const old = wageAdvice(w, star)!;
    expect(old.verdict).toBe("short");
    expect(old.years).toBeLessThanOrEqual(2);
    const fringe = mine[mine.length - 1];
    fringe.birthDate = "1992-01-01";
    fringe.contract.expires = 2027;
    expect(["let-go", "cover"]).toContain(wageAdvice(w, fringe)!.verdict);
  });

  it("offers a range the player signs for", () => {
    const { w, mine } = setup();
    const p = mine[2];
    const a = wageAdvice(w, p)!;
    expect(a.low).toBeLessThanOrEqual(a.high);
    const { neg } = openTalks(w, p.id);
    expect(neg!.wageFloor!).toBeLessThanOrEqual(a.high);
  });
});

describe("tension in talks", () => {
  it("angers more the further below the price a bid is, and calms day by day", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    expect(tension(neg!).label).toBe("Calm");
    bidFee(w, neg!.id, { fee: Math.round(neg!.floor * 0.85), instalments: 1 });
    const low = feeAnger(neg!);
    expect(neg!.stage).toBe("fee");
    expect(low).toBeGreaterThan(10);
    bidFee(w, neg!.id, { fee: Math.round(neg!.floor * 0.97), instalments: 1 });
    const close = feeAnger(neg!) - low;
    expect(close).toBeGreaterThan(0);
    expect(close).toBeLessThan(low);
    const hot = feeAnger(neg!);
    w.meta.date = "2026-07-18";
    talksDay(w);
    expect(feeAnger(neg!)).toBe(Math.max(0, hot - 3 * NEGOTIATION_TUNING.anger.calmPerDay));
    const after = feeAnger(neg!);
    talksDay(w); // not again the same day
    expect(feeAnger(neg!)).toBe(after);
  });

  it("ends talks after a run of insults", () => {
    const { w, target } = setup();
    const { neg } = openTalks(w, target.id);
    for (let i = 0; i < 5 && neg!.stage === "fee"; i++) bidFee(w, neg!.id, { fee: Math.round(neg!.floor * 0.4), instalments: 1 });
    expect(neg!.stage).toBe("off");
  });
});

describe("system fit in the fee advice", () => {
  it("lets you pay more for a player who suits your system", () => {
    const { w, target } = setup();
    expect(w.managers).toBeTruthy();
    const me = w.clubs[w.meta.userClubId];
    const styles = [
      { ...me.tactics, pressing: "high" as const, tempo: "fast" as const },
      { ...me.tactics, pressing: "low" as const, tempo: "slow" as const },
    ];
    const results = styles.map((tactics) => { me.tactics = tactics; return feeAdvice(w, target)!; });
    const [a, b] = results;
    expect(a.fit).not.toBe(b.fit);
    const better = a.fit > b.fit ? a : b;
    const worse = a.fit > b.fit ? b : a;
    expect(better.limit).toBeGreaterThan(worse.limit);
  });
});
