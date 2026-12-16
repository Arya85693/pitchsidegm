import { describe, expect, it } from "vitest";
import { newGame } from "../../engine/season";
import { syntheticSnapshot } from "../../engine/testing/synthetic";
import { POSITION_GROUP } from "../../engine/types";
import { isoOf } from "./flags";
import { candidates, fitStep, NO_FILTERS, positionMatch, searchPlayers } from "./playerSearch";
import { overall, overallAt } from "../../engine/ratings";

function setup() {
  const snap = syntheticSnapshot(1, 6, 4);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  return { w, all: candidates(w) };
}

describe("player search", () => {
  it("leaves out your own players and everyone on loan", () => {
    const { w, all } = setup();
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((c) => c.p.clubId !== w.meta.userClubId && !c.p.loanFrom)).toBe(true);
    expect(searchPlayers(w, all, NO_FILTERS)).toHaveLength(all.length);
  });

  it("filters by position, age, club and rating, best first", () => {
    const { w, all } = setup();
    const club = w.leagues[0].clubIds[1];
    const found = searchPlayers(w, all, { ...NO_FILTERS, group: "DEF", minAge: 20, maxAge: 30, league: w.leagues[0].id, club, minRating: 50, mainOnly: true }, "ovr");
    expect(found.length).toBeGreaterThan(0);
    for (const c of found) {
      expect(POSITION_GROUP[c.p.positions[0]]).toBe("DEF");
      expect(c.age).toBeGreaterThanOrEqual(20);
      expect(c.age).toBeLessThanOrEqual(30);
      expect(c.p.clubId).toBe(club);
      expect(c.ovr).toBeGreaterThanOrEqual(50);
    }
    expect(found.map((c) => c.ovr)).toEqual([...found.map((c) => c.ovr)].sort((a, b) => b - a));
  });

  it("finds a player by part of his name, accents aside", () => {
    const { w, all } = setup();
    const target = all[7].p;
    const word = target.name.split(" ").pop()!.toUpperCase();
    expect(searchPlayers(w, all, { ...NO_FILTERS, name: word }).map((c) => c.p.id)).toContain(target.id);
  });

  it("keeps to the transfer budget and the transfer list when asked", () => {
    const { w, all } = setup();
    const me = w.clubs[w.meta.userClubId];
    me.finances.transferBudget = 3_000_000;
    expect(searchPlayers(w, all, { ...NO_FILTERS, maxValue: -1 }).every((c) => !c.p.clubId || c.p.value <= 3_000_000)).toBe(true);
    all[3].p.transferStatus = "listed";
    const listed = searchPlayers(w, all, { ...NO_FILTERS, status: "listed" });
    expect(listed.map((c) => c.p.id)).toContain(all[3].p.id);
    expect(listed.every((c) => c.p.transferStatus === "listed")).toBe(true);
  });

  it("knows the home nations' flags", () => {
    expect(isoOf("ENG")).toBe("gb-eng");
    expect(isoOf("GER")).toBe("de");
    expect(isoOf("XXX")).toBeNull();
  });

  it("counts a player's other positions, main-position players first, each with his rating there", () => {
    const { w, all } = setup();
    const p = all.find((c) => c.p.positions[0] === "CB")!.p;
    p.positions = ["CB", "DM"];
    const other = "DM" as const;
    const m = positionMatch(p, overall(p), other, "");
    expect(m).toEqual({ match: "also", rating: overallAt(p.attrs, other) });
    const found = searchPlayers(w, all, { ...NO_FILTERS, position: other, group: POSITION_GROUP[other] });
    expect(found.some((c) => c.p.id === p.id && c.match === "also")).toBe(true);
    const firstAlso = found.findIndex((c) => c.match === "also");
    expect(found.slice(firstAlso).every((c) => c.match === "also")).toBe(true);
    const main = searchPlayers(w, all, { ...NO_FILTERS, position: other, group: POSITION_GROUP[other], mainOnly: true });
    expect(main.every((c) => c.p.positions[0] === other)).toBe(true);
  });

  it("orders by fit in steps, then overall", () => {
    expect(fitStep(0.5)).toBeGreaterThan(fitStep(0.2));
    expect(fitStep(0.2)).toBe(fitStep(0.3));
    const { w, all } = setup();
    const found = searchPlayers(w, all, NO_FILTERS, "fit");
    for (let i = 1; i < found.length; i++) {
      const a = found[i - 1], b = found[i];
      expect(fitStep(a.fit ?? 0) > fitStep(b.fit ?? 0) || (fitStep(a.fit ?? 0) === fitStep(b.fit ?? 0) && a.ovr >= b.ovr)).toBe(true);
    }
  });
});
