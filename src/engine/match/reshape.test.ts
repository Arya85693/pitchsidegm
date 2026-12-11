import { describe, expect, it } from "vitest";
import { bestSeats, createMatch, makeSubstitution, positionFit, reshape, stoppages } from "./engine";
import { FORMATIONS } from "./formations";
import { makeSheet } from "./testkit";
import type { MatchInput, MatchState } from "./types";

function match(): MatchState {
  const input: MatchInput = { home: makeSheet("h", 76, 11), away: makeSheet("a", 74, 22), seed: 3, autoSubs: { home: false, away: true } };
  return createMatch(input);
}

const planOf = (s: MatchState) => s.home.pitch.map((p) => ({ playerId: p.id, slot: p.slot }));

describe("reshaping the team mid-match", () => {
  it("brings a sub on and moves others in one change", () => {
    const s = match();
    const cb = s.home.pitch.find((p) => p.role === "CB")!;
    const rb = s.home.pitch.find((p) => p.role === "RB")!;
    const lb = s.home.pitch.find((p) => p.role === "LB")!;
    const sub = s.home.players.find((p) => !p.onPitch)!;
    // CB off, the right-back into his slot, the left-back to right-back, the sub at left-back.
    const plan = planOf(s).filter((x) => x.playerId !== cb.id).map((x) =>
      x.playerId === rb.id ? { ...x, slot: cb.slot } : x.playerId === lb.id ? { ...x, slot: rb.slot } : x);
    plan.push({ playerId: sub.id, slot: lb.slot });
    const r = reshape(s, "home", plan);
    expect(r.ok).toBe(true);
    expect(r.subs).toEqual([{ outId: cb.id, inId: sub.id }]);
    expect(s.home.subsUsed).toBe(1);
    expect(rb.role).toBe("CB");
    expect(lb.role).toBe("RB");
    expect(sub.role).toBe("LB");
    expect(cb.onPitch).toBe(false);
    expect(s.home.pitch).toHaveLength(11);
  });

  it("refuses a plan that breaks the rules and changes nothing", () => {
    const s = match();
    const before = JSON.stringify(planOf(s));
    const plan = planOf(s);
    plan[1] = { ...plan[1], slot: plan[2].slot };
    expect(reshape(s, "home", plan).ok).toBe(false);
    expect(reshape(s, "home", planOf(s).slice(1)).ok).toBe(false);
    s.home.subsUsed = s.maxSubs;
    const sub = s.home.players.find((p) => !p.onPitch)!;
    const swap = planOf(s);
    swap[5] = { playerId: sub.id, slot: swap[5].slot };
    expect(reshape(s, "home", swap).ok).toBe(false);
    expect(JSON.stringify(planOf(s))).toBe(before);
  });

  it("plays a man out of position below himself", () => {
    const s = match();
    const gk = s.home.pitch.find((p) => p.role === "GK")!;
    const st = s.home.pitch.find((p) => p.role === "ST")!;
    expect(positionFit(st)).toBe(1);
    const plan = planOf(s).map((x) => (x.playerId === gk.id ? { ...x, slot: st.slot } : x.playerId === st.id ? { ...x, slot: gk.slot } : x));
    expect(reshape(s, "home", plan).ok).toBe(true);
    expect(positionFit(st)).toBeLessThan(0.75);
  });

  it("finds each player's best slot", () => {
    const s = match();
    const shuffled = s.home.pitch.map((p) => p.slot).reverse();
    const at = bestSeats(s.home.pitch, shuffled, s.home.tactics.formation);
    const slots = FORMATIONS[s.home.tactics.formation];
    for (const p of s.home.pitch) expect(p.positions).toContain(slots[at.get(p.id)!].pos);
  });
});

describe("stoppages for substitutions", () => {
  it("allows three stoppages during play, changes together counting once and half-time free", () => {
    const s = match();
    const bench = () => s.home.players.filter((p) => !p.onPitch && p.enteredAt === -1);
    const outfield = () => s.home.pitch.filter((p) => p.role !== "GK");
    const subAt = (minute: number, half: 1 | 2, phase: MatchState["phase"]) => {
      s.half = half;
      s.phase = phase;
      s.clock = half === 1 ? minute * 60 : (minute - 46) * 60 + 30;
      s.elapsed = half === 1 ? s.clock : 45 * 60 + s.clock;
      return makeSubstitution(s, "home", outfield()[0].id, bench()[0].id);
    };
    expect(subAt(20, 1, "first_half").ok).toBe(true);
    expect(subAt(20, 1, "first_half").ok).toBe(true); // same stoppage
    expect(stoppages(s, "home").used).toBe(1);
    expect(subAt(30, 1, "first_half").ok).toBe(true);
    expect(subAt(40, 1, "first_half").ok).toBe(true);
    expect(stoppages(s, "home").used).toBe(3);
    const late = subAt(60, 2, "second_half");
    expect(late.ok).toBe(false);
    expect(late.reason).toMatch(/stoppages/);
    s.phase = "half_time";
    expect(makeSubstitution(s, "home", outfield()[0].id, bench()[0].id).ok).toBe(true);
    expect(stoppages(s, "home").used).toBe(3);
  });
});
