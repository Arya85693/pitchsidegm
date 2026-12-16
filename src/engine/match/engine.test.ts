import { describe, expect, it } from "vitest";
import {
  TUNING, createMatch, expectedGoals, finalize, makeSubstitution, playMatch, setTactics, simulateToEnd, step,
} from "./engine";
import { pickLineup } from "./lineup";
import { FORMATIONS } from "./formations";
import { DEFAULT_TACTICS, makeSheet, makeSquad } from "./testkit";
import { runCalibration, TARGETS } from "./calibration";
import type { MatchInput } from "./types";

function input(seed: number): MatchInput {
  return { home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed };
}

describe("determinism", () => {
  it("the same seed gives exactly the same match", () => {
    const a = playMatch(input(42));
    const b = playMatch(input(42));
    expect(b).toEqual(a);
  });

  it("different seeds give different matches", () => {
    const results = new Set<string>();
    for (let s = 0; s < 20; s++) {
      const r = playMatch(input(s));
      results.add(`${r.homeGoals}-${r.awayGoals}-${r.home.shots}-${r.away.passes}`);
    }
    expect(results.size).toBeGreaterThan(10);
  });
});

describe("invariants", () => {
  it("holds for 300 matches", () => {
    for (let seed = 0; seed < 300; seed++) {
      const s = simulateToEnd(createMatch(input(seed)));
      const r = finalize(s);
      expect(s.phase).toBe("full_time");
      // The score equals the goal events.
      const goals = (side: "home" | "away") =>
        s.events.filter((e) => e.side === side && (e.type === "goal" || e.type === "penalty_goal" || e.type === "own_goal")).length;
      expect(r.homeGoals).toBe(goals("home"));
      expect(r.awayGoals).toBe(goals("away"));
      // Player goals add up to team goals.
      expect(r.players.filter((p) => p.side === "home").reduce((t, p) => t + p.goals, 0)).toBe(r.homeGoals);
      // The match ends in added time of the second half, never past 90 + 15.
      for (const e of s.events) {
        expect(e.minute).toBeLessThanOrEqual(90);
        expect(e.addedTime ?? 0).toBeLessThanOrEqual(15);
      }
      // Never more than 11 on the pitch, never more than 5 subs.
      for (const t of [s.home, s.away]) {
        expect(t.pitch.length).toBeLessThanOrEqual(11);
        expect(t.subsUsed).toBeLessThanOrEqual(5);
        expect(t.players.filter((p) => p.onPitch).length).toBe(t.pitch.length);
      }
      // Possession splits to 100, ratings stay on the scale, minutes are sane.
      expect(r.home.possession + r.away.possession).toBeGreaterThanOrEqual(99);
      expect(r.home.possession + r.away.possession).toBeLessThanOrEqual(101);
      for (const p of r.players) {
        expect(p.rating).toBeGreaterThanOrEqual(3);
        expect(p.rating).toBeLessThanOrEqual(10);
        expect(p.minutes).toBeGreaterThanOrEqual(1);
        expect(p.minutes).toBeLessThanOrEqual(90);
      }
      expect(r.home.shotsOnTarget).toBeLessThanOrEqual(r.home.shots);
    }
  }, 60_000); // 300 full matches: allow time when the other test files run in parallel

  it("exposes positions for every player on the pitch on every tick", () => {
    const s = createMatch(input(7));
    for (let i = 0; i < 200; i++) {
      step(s);
      for (const t of [s.home, s.away]) for (const p of t.pitch) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(100);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(100);
      }
      expect(s.ball.x).toBeGreaterThanOrEqual(0);
      expect(s.ball.x).toBeLessThanOrEqual(100);
    }
  });
});

describe("in-match control", () => {
  it("allows a manual substitution and refuses an invalid one", () => {
    const s = createMatch({ ...input(3), autoSubs: { home: false, away: true } });
    for (let i = 0; i < 100; i++) step(s);
    const out = s.home.pitch.find((p) => p.role !== "GK")!;
    const inn = s.home.players.find((p) => !p.onPitch && p.enteredAt === -1)!;
    expect(makeSubstitution(s, "home", out.id, inn.id).ok).toBe(true);
    expect(s.home.pitch.some((p) => p.id === inn.id)).toBe(true);
    expect(makeSubstitution(s, "home", out.id, inn.id).ok).toBe(false); // out is already off
    expect(s.events.at(-1)?.type).toBe("sub");
  });

  it("re-seats the team when the formation changes", () => {
    const s = createMatch(input(4));
    setTactics(s, "home", { ...DEFAULT_TACTICS, formation: "3-5-2" });
    const roles = s.home.pitch.map((p) => p.role).sort();
    const expected = FORMATIONS["3-5-2"].map((x) => x.pos).sort();
    expect(roles).toEqual(expected);
    simulateToEnd(s);
    expect(s.phase).toBe("full_time");
  });

  it("does not let a user side with auto-subs off make subs on its own", () => {
    const s = simulateToEnd(createMatch({ ...input(5), autoSubs: { home: false, away: false } }));
    const subs = s.events.filter((e) => e.type === "sub");
    expect(subs.length).toBe(0);
  });
});

describe("the score", () => {
  it("a side in front eases off and a side behind pushes, so more games end level", () => {
    const draws = (gs: number) => {
      const saved = TUNING.gameState;
      TUNING.gameState = gs;
      let d = 0;
      for (let seed = 0; seed < 2000; seed++) {
        const r = playMatch(input(seed));
        if (r.homeGoals === r.awayGoals) d++;
      }
      TUNING.gameState = saved;
      return d;
    };
    expect(draws(0.03)).toBeGreaterThan(draws(0));
  }, 300_000); // 4,000 matches: the effect is about two draws in a hundred, too small to see in fewer
});

describe("line-ups", () => {
  it("picks a goalkeeper in goal and leaves out injured players", () => {
    const squad = makeSquad("x", 75, 9);
    squad[0].injury = { description: "Knee injury", until: "2027-03-01" };
    const { starters, bench } = pickLineup(squad, DEFAULT_TACTICS, { date: "2026-10-01" });
    expect(starters).toHaveLength(11);
    expect(starters[0].positions[0]).toBe("GK");
    expect(starters.some((p) => p.id === squad[0].id)).toBe(false);
    expect(bench.some((p) => p.id === squad[0].id)).toBe(false);
    expect(bench.filter((p) => p.positions[0] === "GK").length).toBe(1);
    expect(new Set([...starters, ...bench].map((p) => p.id)).size).toBe(starters.length + bench.length);
  });
});

describe("expected goals", () => {
  it("follows the fitted curve", () => {
    expect(expectedGoals(100 - 5.5 / 1.05, 50, "foot")).toBeCloseTo(0.45, 1);
    expect(expectedGoals(100 - 11 / 1.05, 50, "foot")).toBeCloseTo(0.22, 1);
    expect(expectedGoals(100 - 20 / 1.05, 50, "foot")).toBeCloseTo(0.07, 1);
    // Wider angle, same distance: lower.
    expect(expectedGoals(90, 25, "foot")).toBeLessThan(expectedGoals(90, 50, "foot"));
    expect(expectedGoals(90, 50, "header")).toBeLessThan(expectedGoals(90, 50, "foot"));
  });
});

describe("calibration (2,000 matches)", () => {
  it("lands inside the target ranges, with a small tolerance for the smaller sample", () => {
    const stats = runCalibration(2000, 75, 75, 99);
    for (const t of TARGETS) {
      const v = stats[t.key] as number;
      const slack = (t.hi - t.lo) * 0.35;
      expect(v, t.label).toBeGreaterThanOrEqual(t.lo - slack);
      expect(v, t.label).toBeLessThanOrEqual(t.hi + slack);
    }
  }, 120_000);

  it("the stronger side wins clearly more often than it loses", () => {
    const strong = runCalibration(800, 83, 75, 5);
    expect(strong.homeWin).toBeGreaterThan(0.45);
    expect(strong.homeWin).toBeGreaterThan(strong.awayWin * 2);
  }, 120_000);
});
