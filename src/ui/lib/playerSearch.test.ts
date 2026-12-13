import { describe, expect, it } from "vitest";
import { newGame } from "../../engine/season";
import { syntheticSnapshot } from "../../engine/testing/synthetic";
import { POSITION_GROUP } from "../../engine/types";
import { isoOf } from "./flags";
import { candidates, NO_FILTERS, searchPlayers } from "./playerSearch";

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
    const found = searchPlayers(w, all, { ...NO_FILTERS, group: "DEF", minAge: 20, maxAge: 30, league: w.leagues[0].id, club, minRating: 50 });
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
});
