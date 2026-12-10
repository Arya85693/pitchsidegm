import { describe, expect, it } from "vitest";
import weights from "./position-weights.json";
import { ageOn, overallAt, ratingInPosition } from "./ratings";
import { ATTRIBUTE_KEYS, type Attributes } from "./types";

const flat = (n: number): Attributes =>
  Object.fromEntries(ATTRIBUTE_KEYS.map((k) => [k, n])) as unknown as Attributes;

describe("position weights", () => {
  it("every position's weights sum to 1 and use real attribute names", () => {
    for (const [pos, row] of Object.entries(weights)) {
      if (pos.startsWith("_")) continue;
      const entries = Object.entries(row as Record<string, number>);
      const sum = entries.reduce((s, [, w]) => s + w, 0);
      expect(sum, pos).toBeCloseTo(1, 5);
      for (const [key] of entries) expect(ATTRIBUTE_KEYS, `${pos}.${key}`).toContain(key);
    }
  });
});

describe("overall", () => {
  it("a player with every attribute at 70 is 70 in every position", () => {
    for (const pos of ["GK", "CB", "CM", "ST"] as const) expect(overallAt(flat(70), pos)).toBe(70);
  });

  it("a striker profile rates higher at ST than at CB", () => {
    const striker = { ...flat(55), finishing: 88, pace: 84, dribbling: 80 };
    expect(overallAt(striker, "ST")).toBeGreaterThan(overallAt(striker, "CB"));
  });

  it("playing out of position costs rating, and goalkeepers can't play outfield", () => {
    const cb = { attrs: { ...flat(60), tackling: 85, positioning: 85, aerial: 82 }, positions: ["CB" as const] };
    expect(ratingInPosition(cb, "CB")).toBeGreaterThan(ratingInPosition(cb, "RB"));
    expect(ratingInPosition(cb, "GK")).toBeLessThan(30);
  });
});

describe("ageOn", () => {
  it("counts birthdays correctly", () => {
    expect(ageOn("2000-06-15", "2026-06-14")).toBe(25);
    expect(ageOn("2000-06-15", "2026-06-15")).toBe(26);
  });
});
