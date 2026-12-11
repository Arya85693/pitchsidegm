import { describe, expect, it } from "vitest";
import { matchAdvice, playerNote } from "./advice";
import { createMatch, finalize, liveRating, makeSubstitution, simulateToEnd, step } from "./engine";
import { DEFAULT_TACTICS, makeSheet } from "./testkit";
import type { MatchInput, MatchState } from "./types";

function input(seed = 9): MatchInput {
  return { home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed, autoSubs: { home: false, away: true } };
}

/** Put the match at a minute of the second half. */
function at(s: MatchState, minute: number): MatchState {
  s.half = 2;
  s.phase = "second_half";
  s.clock = (minute - 46) * 60 + 30;
  s.elapsed = 45 * 60 + s.clock;
  return s;
}

describe("assistant advice", () => {
  it("never changes the match it advises on", () => {
    const a = createMatch(input());
    const b = createMatch(input());
    while (a.phase !== "full_time") {
      matchAdvice(a, "home");
      for (const p of a.home.pitch) liveRating(a, p);
      step(a);
    }
    simulateToEnd(b);
    expect(finalize(a)).toEqual(finalize(b));
  });

  it("puts an injury first and replaces a keeper with a keeper", () => {
    const s = at(createMatch(input()), 30);
    s.half = 1;
    s.phase = "first_half";
    const keeper = s.home.pitch.find((p) => p.role === "GK")!;
    keeper.injured = true;
    const [first] = matchAdvice(s, "home");
    expect(first.urgency).toBe(3);
    expect(first.sub?.outId).toBe(keeper.id);
    expect(s.home.players.find((p) => p.id === first.sub!.inId)!.positions[0]).toBe("GK");
  });

  it("suggests fresh legs for tired players in the second half only, each player once", () => {
    const s = createMatch(input());
    const [a, b] = s.home.pitch.filter((p) => p.role !== "GK");
    a.condition = 55;
    b.condition = 66;
    s.phase = "first_half";
    expect(matchAdvice(s, "home").filter((x) => x.title.startsWith("Fresh legs"))).toHaveLength(0);
    at(s, 62);
    const subs = matchAdvice(s, "home").filter((x) => x.title.startsWith("Fresh legs"));
    expect(subs.map((x) => x.sub!.outId)).toEqual([a.id, b.id]);
    expect(subs[0].urgency).toBe(2);
    expect(new Set(subs.map((x) => x.sub!.inId)).size).toBe(2);
    expect(subs[0].reason).toMatch(/55% fitness/);
  });

  it("chases the game when behind late, and protects a one-goal lead", () => {
    const s = at(createMatch(input()), 75);
    s.away.goals = 1;
    const advice = matchAdvice(s, "home");
    expect(advice.some((x) => x.tactics?.mentality === "attacking")).toBe(true);
    const chase = advice.find((x) => x.title.startsWith("Chase"))!;
    expect(s.home.players.find((p) => p.id === chase.sub!.outId)!.role).toMatch(/B$/);

    const t = at(createMatch({ ...input(), home: makeSheet("h", 76, 11, { ...DEFAULT_TACTICS, mentality: "attacking" }) }), 83);
    t.home.goals = 2;
    t.away.goals = 1;
    expect(matchAdvice(t, "home").find((x) => x.id === "protect")?.tactics).toEqual({ mentality: "balanced" });
  });

  it("offers no substitutions once they are used up", () => {
    const s = at(createMatch(input()), 70);
    for (const p of s.home.pitch) p.condition = 50;
    const bench = s.home.players.filter((p) => !p.onPitch);
    const outs = s.home.pitch.filter((p) => p.role !== "GK").slice(0, s.maxSubs);
    outs.forEach((p, i) => makeSubstitution(s, "home", p.id, bench[i].id));
    for (const p of s.home.pitch) p.condition = 50;
    expect(matchAdvice(s, "home").filter((x) => x.sub)).toHaveLength(0);
  });

  it("keeps a player who is quiet going forward but winning his duels, and flags one who keeps getting beaten", () => {
    const s = at(createMatch(input()), 65);
    const quiet = s.home.pitch.find((p) => p.role === "LW" || p.role === "RW" || p.role === "CM")!;
    const beaten = s.home.pitch.find((p) => p.role === "RB" || p.role === "LB")!;
    // Quiet: lots of misplaced passes, nothing going forward, but his man isn't getting past.
    Object.assign(quiet.c, { passes: 50, passesCompleted: 10, dispossessed: 3, tackles: 7, interceptions: 3, beaten: 1 });
    Object.assign(beaten.c, { passes: 20, passesCompleted: 17, tackles: 1, beaten: 8 });
    expect(liveRating(s, quiet)).toBeLessThanOrEqual(5.7);
    const advice = matchAdvice(s, "home");
    expect(advice.some((a) => a.sub?.outId === quiet.id)).toBe(false);
    expect(playerNote(s, quiet)).toEqual({ text: "Quiet going forward but winning his duels (10 won, beaten 1): keep him on", tone: "good" });
    const flag = advice.find((a) => a.sub?.outId === beaten.id)!;
    expect(flag.reason).toMatch(/gone past him 8 times/);
    expect(playerNote(s, beaten).tone).toBe("bad");
  });
});
