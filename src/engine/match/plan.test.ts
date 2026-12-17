import { describe, expect, it } from "vitest";
import { DEFAULT_TACTICS } from "./testkit";
import { inMatchTactics, planTactics } from "./plan";

const side = (strength: number, home: boolean, pragmatism = 0.7) => ({ strength, home, pragmatism });

describe("a computer manager's plan for the opponent", () => {
  it("sits deep against a much stronger side and goes for a much weaker one", () => {
    const t = planTactics(DEFAULT_TACTICS, side(70, false), side(82, true));
    expect(t.mentality).toBe("defensive");
    expect(t.pressing).toBe("low");
    expect(planTactics(DEFAULT_TACTICS, side(82, true), side(70, false)).mentality).toBe("attacking");
  });

  it("plays his own way against an even side, or whoever it is if he is stubborn", () => {
    expect(planTactics(DEFAULT_TACTICS, side(76, false), side(77, true))).toEqual(DEFAULT_TACTICS);
    expect(planTactics(DEFAULT_TACTICS, side(70, false, 0.1), side(82, true))).toEqual(DEFAULT_TACTICS);
  });

  it("a pragmatic man adapts to a smaller gap than an idealist", () => {
    expect(planTactics(DEFAULT_TACTICS, side(74, false, 0.9), side(78, true)).mentality).toBe("defensive");
    expect(planTactics(DEFAULT_TACTICS, side(74, false, 0.3), side(78, true)).mentality).toBe("balanced");
  });
});

describe("changing it as the match goes", () => {
  const plan = { ...DEFAULT_TACTICS };
  it("keeps the plan before the hour", () => {
    expect(inMatchTactics(plan, 50, -2, 0.7)).toEqual(plan);
  });
  it("pushes on two down from the hour, or one down at the end", () => {
    expect(inMatchTactics(plan, 65, -2, 0.7)).toMatchObject({ mentality: "attacking", pressing: "high" });
    expect(inMatchTactics(plan, 65, -1, 0.7)).toEqual(plan);
    expect(inMatchTactics({ ...plan, pressing: "low" }, 86, -1, 0.7)).toMatchObject({ mentality: "attacking", pressing: "medium" });
  });
  it("sits on a late one-goal lead if he is pragmatic, and goes back to his plan if it goes", () => {
    expect(inMatchTactics(plan, 82, 1, 0.8).mentality).toBe("defensive");
    expect(inMatchTactics(plan, 82, 1, 0.3).mentality).toBe("balanced");
    expect(inMatchTactics(plan, 83, 0, 0.8)).toEqual(plan);
  });
});
