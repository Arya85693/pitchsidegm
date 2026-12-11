import { describe, expect, it } from "vitest";
import { moveInLineup } from "./lineup";

const base = () => ({ starters: ["a", "b", "c"], bench: ["s1", "s2"] });

describe("moving players in the line-up", () => {
  it("swaps two starters between positions", () => {
    expect(moveInLineup(base(), "a", { kind: "slot", index: 2 }).starters).toEqual(["c", "b", "a"]);
  });
  it("brings a substitute on and sends the starter to his place on the bench", () => {
    const l = moveInLineup(base(), "s2", { kind: "slot", index: 0 });
    expect(l.starters).toEqual(["s2", "b", "c"]);
    expect(l.bench).toEqual(["s1", "a"]);
  });
  it("puts a reserve in the team and the starter in reserve", () => {
    const l = moveInLineup(base(), "r", { kind: "slot", index: 1 });
    expect(l.starters).toEqual(["a", "r", "c"]);
    expect(l.bench).toEqual(["s1", "s2"]);
  });
  it("swaps a reserve with a substitute", () => {
    expect(moveInLineup(base(), "r", { kind: "bench", index: 0 }).bench).toEqual(["r", "s2"]);
  });
  it("adds to the bench's empty space, up to nine", () => {
    expect(moveInLineup(base(), "r", { kind: "bench", index: 5 }).bench).toEqual(["s1", "s2", "r"]);
    const full = { starters: ["a"], bench: ["1", "2", "3", "4", "5", "6", "7", "8", "9"] };
    expect(moveInLineup(full, "r", { kind: "bench", index: 9 })).toBe(full);
  });
  it("moves a starter to the bench's empty space, leaving his place open", () => {
    const l = moveInLineup(base(), "b", { kind: "bench", index: 2 });
    expect(l.starters).toEqual(["a", "", "c"]);
    expect(l.bench).toEqual(["s1", "s2", "b"]);
  });
  it("drops players into the reserves", () => {
    expect(moveInLineup(base(), "a", { kind: "reserves" }).starters).toEqual(["", "b", "c"]);
    expect(moveInLineup(base(), "s1", { kind: "reserves" }).bench).toEqual(["s2"]);
  });
  it("swaps a starter with a substitute when dropped on him", () => {
    const l = moveInLineup(base(), "c", { kind: "bench", index: 1 });
    expect(l.starters).toEqual(["a", "b", "s2"]);
    expect(l.bench).toEqual(["s1", "c"]);
  });
});
