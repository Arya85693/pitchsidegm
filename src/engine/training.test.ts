import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { applyChange } from "./development";
import { overall } from "./ratings";
import { createRng } from "./rng";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { FOCUS, injuryFactor, intensityChange, learnDays, learnable, recoveryFactor, setIntensity, setPlan, trainingDay } from "./training";
import type { Player } from "./types";

function save() {
  const snap = syntheticSnapshot(1, 8, 4);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  const mine = Object.values(w.players).filter((p) => p.clubId === w.meta.userClubId);
  const outfield = mine.find((p) => p.positions[0] !== "GK")!;
  const other = Object.values(w.players).find((p) => p.clubId && p.clubId !== w.meta.userClubId)!;
  return { w, mine, outfield, other };
}

const sum = (p: Player, keys: readonly string[]) => keys.reduce((n, k) => n + p.attrs[k as keyof Player["attrs"]], 0);

describe("training", () => {
  it("sends a summer's growth to the focused attributes without changing how much he grows", () => {
    const { outfield } = save();
    const a = structuredClone(outfield);
    const b = structuredClone(outfield);
    applyChange(a, 5, createRng(3));
    applyChange(b, 5, createRng(3), "physical");
    expect(Math.abs(overall(a) - overall(b))).toBeLessThanOrEqual(1);
    expect(sum(b, FOCUS.physical.keys)).toBeGreaterThan(sum(a, FOCUS.physical.keys));
    // And the focused attributes hold up better as he declines.
    const c = structuredClone(outfield);
    const d = structuredClone(outfield);
    applyChange(c, -5, createRng(3));
    applyChange(d, -5, createRng(3), "creative");
    expect(sum(d, FOCUS.creative.keys)).toBeGreaterThan(sum(c, FOCUS.creative.keys));
  });

  it("trades growth for injuries with intensity, at the user's club only", () => {
    const { w, outfield, other } = save();
    expect(intensityChange(w, outfield, 20, 4)).toBe(4);
    setIntensity(w, "hard");
    expect(intensityChange(w, outfield, 20, 4)).toBeGreaterThan(4);
    expect(intensityChange(w, outfield, 32, -3)).toBeLessThan(-3);
    expect(intensityChange(w, other, 20, 4)).toBe(4);
    expect(injuryFactor(w, outfield)).toBeGreaterThan(1);
    expect(recoveryFactor(w, outfield)).toBeLessThan(1);
    expect(injuryFactor(w, other)).toBe(1);
    setIntensity(w, "light");
    expect(intensityChange(w, outfield, 20, 4)).toBeLessThan(4);
    expect(intensityChange(w, outfield, 32, -3)).toBeGreaterThan(-3);
    expect(injuryFactor(w, outfield)).toBeLessThan(1);
  });

  it("teaches a position over the days it takes, then he plays it at full strength", () => {
    const { w, outfield } = save();
    const pos = learnable(outfield)[0];
    expect(setPlan(w, outfield.id, "balanced", pos)).toBeNull();
    let date = "2026-09-01";
    // Mid-career, so a birthday on the way doesn't change his pace.
    outfield.birthDate = "2000-01-01";
    outfield.injury = null;
    const days = learnDays(w, outfield, pos, date);
    for (let i = 0; i < days - 1; i++, date = addDays(date, 1)) trainingDay(w, date);
    expect(outfield.positions).not.toContain(pos);
    trainingDay(w, date);
    expect(outfield.positions).toContain(pos);
    expect(w.training!.plans[outfield.id]).toBeUndefined();
    expect(w.inbox?.[0]).toMatchObject({ kind: "training", playerIds: [outfield.id] });
  });

  it("learns faster within a line than across the pitch, and pauses for injuries", () => {
    const { w, mine } = save();
    const cb = mine.find((p) => p.positions[0] === "CB")!;
    cb.positions = ["CB"];
    expect(learnDays(w, cb, "RB")).toBeLessThan(learnDays(w, cb, "DM"));
    expect(learnDays(w, cb, "DM")).toBeLessThan(learnDays(w, cb, "ST"));
    setPlan(w, cb.id, "defending", "RB");
    cb.injury = { ...(cb.injury ?? {}), until: "2026-12-01" } as Player["injury"];
    trainingDay(w, "2026-09-01");
    expect(w.training!.plans[cb.id].days).toBe(0);
  });

  it("won't let an outfielder train in goal, or a keeper learn an outfield spot", () => {
    const { w, mine, outfield, other } = save();
    const gk = mine.find((p) => p.positions[0] === "GK")!;
    expect(learnable(gk)).toEqual([]);
    expect(setPlan(w, outfield.id, "goalkeeping", null)).toMatch(/keepers/);
    expect(setPlan(w, other.id, "physical", null)).toMatch(/squad/);
  });
});
