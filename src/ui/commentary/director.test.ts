import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMatch, step } from "../../engine/match/engine";
import { makeSheet } from "../../engine/match/testkit";
import type { MatchInput } from "../../engine/match/types";
import { Bag, Director, type Line } from "./director";
import { callName, fileId, nameKey } from "./names";

const phrases = JSON.parse(readFileSync("pipeline/commentary/phrases.json", "utf-8")) as Record<"lead" | "co", Record<string, string[]>>;
const keys = { lead: new Set(Object.keys(phrases.lead).map((k) => k.replace(/!$/, ""))), co: new Set(Object.keys(phrases.co).map((k) => k.replace(/!$/, ""))) };

function input(seed: number): MatchInput {
  return { home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed, autoSubs: { home: true, away: true } };
}

/** A whole match, with what the director says at each step. */
function play(seed: number, speed = 1) {
  const s = createMatch(input(seed));
  let r = seed;
  const rng = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  const d = new Director({ homeClub: "H", awayClub: "A", speed, rng });
  const steps: { lines: Line[]; events: string[] }[] = [];
  while (s.phase !== "full_time") {
    const res = step(s);
    steps.push({ lines: d.step(s, res), events: res.events.map((e) => e.type) });
  }
  return { s, steps, lines: steps.flatMap((x) => x.lines) };
}

describe("commentary director", () => {
  it("only asks for lines that exist, with what their slots need", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const l of play(seed).lines) {
        if (l.score) continue;
        expect(keys[l.role].has(l.key!), `${l.role} ${l.key}`).toBe(true);
        if (l.role === "co") expect(l.name ?? l.club).toBeUndefined();
      }
    }
  });

  it("calls every goal, cutting in, with the scorer", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const { steps } = play(seed);
      for (const st of steps) {
        const goals = st.events.filter((e) => e === "goal" || e === "penalty_goal").length;
        if (!goals) continue;
        expect(st.lines.some((l) => l.cut && l.key?.startsWith("goal"))).toBe(true);
        expect(st.lines.filter((l) => l.key === "goal.scorer" || l.key === "goal.hattrick").length).toBe(goals);
      }
    }
  });

  it("opens the match, and calls half time and full time with the score", () => {
    const { lines, s } = play(7);
    expect(lines[0].key).toBe("kickoff.first");
    expect(lines.some((l) => l.key === "kickoff.second")).toBe(true);
    expect(lines.some((l) => l.key === "half_time")).toBe(true);
    const last = lines.filter((l) => l.score).at(-1)!;
    expect(last.score).toEqual({ home: "H", away: "A", h: s.home.goals, a: s.away.goals });
  });

  it("keeps to the big moments at 4x and 8x", () => {
    const { lines } = play(3, 8);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.pri).toBeGreaterThanOrEqual(2);
    expect(lines.some((l) => l.role === "co")).toBe(false);
  });

  it("leaves room: the run of play is mostly filler, and the co-commentator speaks now and then", () => {
    const { lines } = play(4);
    const co = lines.filter((l) => l.role === "co").length;
    expect(co).toBeGreaterThan(4);
    expect(co).toBeLessThan(lines.length / 4);
  });
});

describe("variants", () => {
  it("never says the same line twice running", () => {
    const bag = new Bag(() => 0.42);
    let last = -1;
    for (let i = 0; i < 50; i++) {
      const v = bag.pick("k", [0, 1, 2, 3])!;
      expect(v).not.toBe(last);
      last = v;
    }
    expect(bag.pick("k", [])).toBeNull();
    expect(bag.pick("k", [2])).toBe(2);
  });
});

describe("names as TV calls them", () => {
  it("uses the surname, with its particle, and the known-as names", () => {
    expect(callName("Viktor Gyökeres")).toBe("Gyökeres");
    expect(callName("Virgil van Dijk")).toBe("van Dijk");
    expect(callName("Lautaro Martínez")).toBe("Lautaro");
    expect(callName("Son Heung-min", "KOR")).toBe("Son");
    expect(callName("Rodri")).toBe("Rodri");
  });

  it("gives each name a stable file", () => {
    expect(fileId(nameKey("Saka"))).toBe(fileId(nameKey(" saka ")));
    expect(fileId(nameKey("Saka"))).not.toBe(fileId(nameKey("Rice")));
  });
});
