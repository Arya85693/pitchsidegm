import { describe, expect, it } from "vitest";
import { finalize, playMatch, simulateToEnd, createMatch } from "./engine";
import { FORMATIONS, FORMATION_NAMES } from "./formations";
import { DEFAULT_TACTICS, makeSheet } from "./testkit";
import type { Formation } from "../types";

describe("every formation", () => {
  it("has a keeper and ten others, each slot on the pitch", () => {
    for (const f of FORMATION_NAMES) {
      const slots = FORMATIONS[f];
      expect(slots).toHaveLength(11);
      expect(slots.filter((s) => s.pos === "GK")).toHaveLength(1);
      for (const s of slots) {
        expect(s.x).toBeGreaterThanOrEqual(0);
        expect(s.x).toBeLessThanOrEqual(100);
        expect(s.y).toBeGreaterThanOrEqual(0);
        expect(s.y).toBeLessThanOrEqual(100);
      }
      // The name adds up to the outfield slots: 4-2-3-1 is ten players.
      expect(f.split("-").map(Number).reduce((a, b) => a + b, 0)).toBe(10);
    }
  });

  it("plays full matches at a normal level against a 4-3-3", () => {
    for (const f of FORMATION_NAMES as Formation[]) {
      let goals = 0;
      let possession = 0;
      const n = 60; // 30 was too few: a sound shape averaging 1.5 goals could dip under the floor by chance
      for (let seed = 0; seed < n; seed++) {
        const home = makeSheet("h", 75, seed, { ...DEFAULT_TACTICS, formation: f });
        const away = makeSheet("a", 75, seed + 500, { ...DEFAULT_TACTICS, formation: "4-3-3" });
        const s = simulateToEnd(createMatch({ home, away, seed }));
        expect(s.phase).toBe("full_time");
        const r = finalize(s);
        goals += r.homeGoals + r.awayGoals;
        possession += r.home.possession;
      }
      // Real top-flight football: about 2.5 to 3 goals a game; no shape should break that.
      expect(goals / n, f).toBeGreaterThan(1.2);
      expect(goals / n, f).toBeLessThan(4.5);
      expect(possession / n, f).toBeGreaterThan(35);
      expect(possession / n, f).toBeLessThan(65);
    }
  }, 240_000);

  it("a known result still replays the same (formations kept their order of slots)", () => {
    const a = playMatch({ home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed: 42 });
    const b = playMatch({ home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed: 42 });
    expect(b).toEqual(a);
  });
});
