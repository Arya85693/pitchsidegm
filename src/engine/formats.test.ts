import { describe, expect, it } from "vitest";
import { formatFixtures, seasonGames, yearFixtures } from "./formats";
import { leagueTable, newGame, playDay, seasonComplete } from "./season";
import { buildTable } from "./table";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { Fixture, WorldSnapshot } from "./types";

/** One league of 12 clubs, renamed to a league with a format. */
function snapshot(id: string, clubs = 12): WorldSnapshot {
  const snap = syntheticSnapshot(1, clubs, 4);
  snap.leagues[0].id = id;
  for (const c of snap.clubs) c.leagueId = id;
  for (const f of snap.fixtures) f.competitionId = id;
  if (snap.tables) snap.tables = { [id]: Object.values(snap.tables)[0] ?? [] };
  return snap;
}

const games = (fixtures: Fixture[], id: string) => fixtures.filter((f) => f.homeId === id || f.awayId === id).length;

describe("league formats", () => {
  it("Scotland: a third round is added to the real list, then a split into two groups of six", () => {
    const w = newGame(snapshot("sco1"), { userClubId: "c11", startMode: "season-start", seed: 2 });
    const league = w.leagues[0];
    const own = () => w.fixtures.filter((f) => f.competitionId === "sco1");
    expect(own().length).toBe(33 * 6);
    for (const id of league.clubIds) expect(games(own(), id)).toBe(33);
    // Home games stay even: 16 or 17 each.
    for (const id of league.clubIds) expect(own().filter((f) => f.homeId === id).length).toBeGreaterThanOrEqual(16);
    for (let i = 0; i < 400 && !league.split; i++) playDay(w, fakeSimulator);
    expect(league.split?.groups.map((g) => g.length)).toEqual([6, 6]);
    for (const id of league.clubIds) expect(games(own(), id)).toBe(38);
    expect(seasonGames(league)).toBe(38);
    for (let i = 0; i < 400 && !seasonComplete(w); i++) playDay(w, fakeSimulator);
    // The top six finish above the bottom six, whatever their points.
    const table = leagueTable(w, "sco1").map((r) => r.clubId);
    expect(new Set(table.slice(0, 6))).toEqual(new Set(league.split!.groups[0]));
  });

  /** Plays to the split; returns the regular phase's points and the points the table shows that day. */
  function toSplit(id: string, clubs: number, seed: number, regular: number) {
    const w = newGame(snapshot(id, clubs), { userClubId: "c11", startMode: "season-start", seed });
    const league = w.leagues[0];
    for (let i = 0; i < 400 && !league.split; i++) playDay(w, fakeSimulator);
    expect(league.split).toBeTruthy();
    const before = new Map(buildTable(league.clubIds, w.fixtures.filter((f) => f.competitionId === id && f.round <= regular)).map((r) => [r.clubId, r.points]));
    // The day of the split no group game has been played yet.
    const now = new Map(leagueTable(w, id).map((r) => [r.clubId, r.points]));
    return { w, league, before, now, own: () => w.fixtures.filter((f) => f.competitionId === id) };
  }

  it("Austria: points carry over in full since 2026-27, 32 games each", () => {
    const { league, before, now, own } = toSplit("aut1", 12, 3, 22);
    for (const [id, p] of before) expect(now.get(id)).toBe(p);
    for (const id of league.clubIds) expect(games(own(), id)).toBe(32);
  });

  it("Greece: 4, 4 and 6 after 26 rounds; only the 5th to 8th have their points halved, rounded up", () => {
    const { league, before, now, own } = toSplit("gre1", 14, 4, 26);
    const [top, mid, low] = league.split!.groups;
    expect([top.length, mid.length, low.length]).toEqual([4, 4, 6]);
    for (const id of [...top, ...low]) expect(now.get(id)).toBe(before.get(id));
    for (const id of mid) expect(now.get(id)).toBe(Math.ceil(before.get(id)! / 2));
    for (const id of top) expect(games(own(), id)).toBe(32);
    for (const id of low) expect(games(own(), id)).toBe(36);
  });

  it("Czechia: the 7th to 10th play no more league games and keep their places", () => {
    const { w, league, own } = toSplit("cze1", 16, 5, 30);
    const mid = league.split!.groups[1];
    for (const id of mid) expect(games(own(), id)).toBe(30);
    for (const id of league.split!.groups[0]) expect(games(own(), id)).toBe(35);
    for (let i = 0; i < 400 && !seasonComplete(w); i++) playDay(w, fakeSimulator);
    expect(leagueTable(w, "cze1").slice(6, 10).map((r) => r.clubId)).toEqual(mid);
  });

  it("generated seasons fit the regular phase in before the split, with a winter break", () => {
    const snap = snapshot("den1");
    const w = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 1 });
    const f = formatFixtures(w.leagues[0], "2027/2028", 1);
    expect(f.length).toBe(22 * 6);
    const dates = [...new Set(f.map((x) => x.date))].sort();
    expect(dates[0] >= "2027-07-24").toBe(true);
    // Nothing between the winter break's Saturdays (mid-December to mid-February).
    expect(f.some((x) => x.date > "2027-12-13" && x.date < "2028-02-12")).toBe(false);
    expect(dates[dates.length - 1] < "2028-04-15").toBe(true);
  });
});

describe("a calendar-year league (Norway)", () => {
  function world() {
    const snap = syntheticSnapshot(2, 16, 5);
    const nor = snap.leagues[1];
    nor.id = "nor1";
    nor.country = "NOR";
    for (const c of snap.clubs) if (c.leagueId === "L2") { c.leagueId = "nor1"; c.country = "NOR"; }
    // Its real season: March to December 2026, played up to the save's start.
    const real = yearFixtures(nor, 2026, 9).map((f) => ({ ...f, season: "2026" }));
    for (const f of real) if (f.date < snap.seasonStart) f.result = { homeGoals: 1, awayGoals: 0 };
    snap.fixtures = [...snap.fixtures.filter((f) => f.competitionId !== "L2"), ...real];
    return newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 6 });
  }

  it("plays March to December, ends on its own, and carries on across the game's summer", () => {
    const w = world();
    const nor = w.leagues.find((l) => l.id === "nor1")!;
    const own = () => w.fixtures.filter((f) => f.competitionId === "nor1");
    // Played before the save began, kept; the rest to play; every fixture in the game's season.
    expect(own().some((f) => f.result && f.real)).toBe(true);
    expect(own().every((f) => f.season === w.meta.season)).toBe(true);
    for (let i = 0; i < 200 && !nor.final; i++) playDay(w, fakeSimulator);
    expect(nor.final?.season).toBe("2026");
    expect(["2026-11", "2026-12"]).toContain(nor.final!.date.slice(0, 7));
    expect(w.news.some((n) => n.headline.includes("crowned") && n.clubIds.includes(nor.final!.table[0].clubId))).toBe(true);
    // January: next season's fixtures, April to December 2027, none played.
    for (let i = 0; i < 40 && own().some((f) => f.result); i++) playDay(w, fakeSimulator);
    expect(own().length).toBe(30 * 8);
    const dates = own().map((f) => f.date).sort();
    expect(dates[0] >= "2027-04-01").toBe(true);
    expect(dates[dates.length - 1] <= "2027-12-07").toBe(true);
    // The game's season ends without waiting for Norway, and Norway's goes on.
    const season = w.meta.season;
    for (let i = 0; i < 400 && w.meta.season === season; i++) playDay(w, fakeSimulator);
    expect(w.history[w.history.length - 1].champions.nor1).toBe(nor.final!.table[0].clubId);
    expect(own().length).toBe(30 * 8);
    expect(own().some((f) => f.result) && own().some((f) => !f.result)).toBe(true);
    // The games after the summer are in the new game season.
    expect(own().filter((f) => f.date >= "2027-07-01").every((f) => f.season === "2027/2028")).toBe(true);
   }, 60_000);
});
