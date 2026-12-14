import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { managerForm } from "./managers";
import { newGame } from "./season";
import { SETTLE_TUNING, clubSpirit, matchForm, settleSigning, settlingNote, signingFit, windowQuality } from "./settling";
import { completeTransfer } from "./transfers/market";
import type { WorldSnapshot } from "./types";

const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = (seed = 3) => newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });

// Each test builds the full real world (about 4 s with 21 leagues, more under a parallel run), some twice.
describe("settling in", { timeout: 60_000 }, () => {
  it("gives this summer's real signings a hidden fit at the start", () => {
    const w = world();
    const fresh = Object.values(w.players).filter((p) => p.clubId && p.joined >= "2026-06-01" && p.joined <= "2027-05-31");
    expect(fresh.length).toBeGreaterThan(100);
    expect(fresh.every((p) => p.settle?.clubId === p.clubId)).toBe(true);
    const fits = fresh.map((p) => p.settle!.fit);
    expect(Math.max(...fits)).toBeLessThanOrEqual(SETTLE_TUNING.maxFit);
    expect(Math.min(...fits)).toBeGreaterThanOrEqual(-SETTLE_TUNING.maxFit);
    expect(fits.some((f) => f > 0.05) && fits.some((f) => f < -0.05)).toBe(true);
  });

  it("is the same for the same save", () => {
    const a = world(7), b = world(7);
    const id = Object.values(a.players).find((p) => p.settle)!.id;
    expect(a.players[id].settle).toEqual(b.players[id].settle);
  });

  it("shares part of the fit across a club's whole window", () => {
    const w = world();
    // Clubs whose window rolled well get better-settling signings on average than clubs whose window rolled badly.
    const byClub = new Map<string, number[]>();
    for (const p of Object.values(w.players)) if (p.settle && p.clubId) byClub.set(p.clubId, [...(byClub.get(p.clubId) ?? []), p.settle.fit]);
    const rows = [...byClub].filter(([, f]) => f.length >= 4).map(([c, f]) => ({ q: windowQuality(w, c, w.meta.date), mean: f.reduce((a, b) => a + b, 0) / f.length }));
    const good = rows.filter((r) => r.q > 0.5), bad = rows.filter((r) => r.q < -0.5);
    const avg = (x: { mean: number }[]) => x.reduce((a, b) => a + b.mean, 0) / x.length;
    expect(good.length).toBeGreaterThan(3);
    expect(bad.length).toBeGreaterThan(3);
    expect(avg(good)).toBeGreaterThan(avg(bad) + 0.02);
  });

  it("is given on every move and only counts at that club, this season", () => {
    const w = world();
    const [a, b] = w.leagues[0].clubIds.map((id) => w.clubs[id]);
    const p = Object.values(w.players).find((q) => q.clubId === b.id && !q.settle)!;
    w.meta.date = "2026-08-20";
    completeTransfer(w, p, a, 1_000_000, p.contract.wage, 3);
    expect(p.settle?.clubId).toBe(a.id);
    expect(p.settle?.until).toBe("2027-06-30");
    expect(signingFit(p, "2027-03-01")).toBe(p.settle!.fit);
    expect(signingFit(p, "2027-07-01")).toBe(0);
    expect(matchForm(w, p, "2027-03-01")).toBeCloseTo(1 + p.settle!.fit + clubSpirit(w, a.id) + managerForm(w, p), 10);
    // Back from a long injury, 4% short of match sharpness: 0.04 off his match form.
    const sharp = matchForm(w, p, "2027-03-01");
    p.sharpness = 96;
    expect(matchForm(w, p, "2027-03-01")).toBeCloseTo(sharp - 0.04, 10);
  });

  it("stays hidden until he has played a few league games", () => {
    const w = world();
    const p = Object.values(w.players).find((q) => q.clubId && !q.settle)!;
    settleSigning(w, p, w.clubs[p.clubId!], "2027-06-30");
    expect(settlingNote(p, "2026-10-01", SETTLE_TUNING.revealApps - 1)).toBeNull();
    expect(settlingNote(p, "2026-10-01", SETTLE_TUNING.revealApps)).toMatch(/settl|ground|adapt/i);
  });
});
