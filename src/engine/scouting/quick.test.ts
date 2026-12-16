import { describe, expect, it } from "vitest";
import type { League, Player } from "../types";
import { parseQuery, type QueryContext } from "./query";
import { applyQuick, parseLimit, quickDefaults } from "./quick";

const ctx: QueryContext = {
  leagues: [{ id: "eng1", name: "Premier League", country: "ENG" }] as League[],
  players: [] as Player[],
  seasonEndYear: 2027,
};
const untouched = { pos: null, age: null, value: null } as const;

describe("scouting quick filters", () => {
  it("start from what the search understood", () => {
    const base = parseQuery("left back under 23 under €25M", ctx).filters;
    expect(quickDefaults(base)).toEqual({ pos: "DEF", spot: "", age: "22", value: "25" });
    expect(quickDefaults(parseQuery("striker", ctx).filters).spot).toBe("ST");
    expect(applyQuick(base, untouched)).toEqual(base);
  });

  it("a picked position replaces the search's positions", () => {
    const base = parseQuery("left back", ctx).filters;
    const f = applyQuick(base, { ...untouched, pos: "ATT" });
    expect(f.groups).toEqual(["ATT"]);
    expect(f.positions).toBeUndefined();
    // Within the same group the search's own positions stay.
    expect(applyQuick(base, { ...untouched, pos: "DEF" }).positions).toEqual(["LB", "LWB"]);
    // "Any" drops both.
    const any = applyQuick(base, { ...untouched, pos: "" });
    expect(any.positions).toBeUndefined();
    expect(any.groups).toBeUndefined();
  });

  it("an exact position narrows the group to that spot; Any keeps the whole group", () => {
    const base = parseQuery("left back", ctx).filters;
    const rb = applyQuick(base, { ...untouched, pos: "DEF", spot: "RB" });
    expect(rb.positions).toEqual(["RB"]);
    expect(rb.groups).toEqual(["DEF"]);
    const anyDef = applyQuick(base, { ...untouched, pos: "DEF", spot: "" });
    expect(anyDef.positions).toBeUndefined();
    expect(anyDef.groups).toEqual(["DEF"]);
  });

  it("an edited box overrides only its own limit; a cleared one removes it", () => {
    const base = parseQuery("left back under 23 under €25M", ctx).filters;
    const older = applyQuick(base, { ...untouched, age: "30" });
    expect(older.maxAge).toBe(30);
    expect(older.maxValue).toBe(25e6);
    expect(applyQuick(base, { ...untouched, value: "" }).maxValue).toBeUndefined();
  });

  it("ignores nonsense and treats 0 as no limit", () => {
    expect(parseLimit("1.2.3")).toBeUndefined();
    expect(parseLimit("0")).toBeUndefined();
    expect(parseLimit("")).toBeUndefined();
    expect(parseLimit("2.5")).toBe(2.5);
    expect(applyQuick({}, { pos: null, age: "0", value: "abc" })).toEqual({});
  });
});
