import { describe, expect, it } from "vitest";
import { addDays, daysBetween } from "./calendar";
import { roundRobin } from "./schedule";
import { leagueTable, newGame, playDay, playUntil, setLeagueTactics, userMatchToday } from "./season";
import { buildTable } from "./table";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { Fixture } from "./types";

describe("round robin", () => {
  it("every pair meets exactly twice, once at each ground, and nobody plays twice in a round", () => {
    const ids = Array.from({ length: 20 }, (_, i) => `c${i}`);
    const rounds = roundRobin(ids, 7);
    expect(rounds).toHaveLength(38);
    const meetings = new Map<string, number>();
    for (const pairs of rounds) {
      expect(pairs).toHaveLength(10);
      const seen = new Set<string>();
      for (const [h, a] of pairs) {
        expect(seen.has(h) || seen.has(a)).toBe(false);
        seen.add(h);
        seen.add(a);
        meetings.set(`${h}>${a}`, (meetings.get(`${h}>${a}`) ?? 0) + 1);
      }
    }
    expect(meetings.size).toBe(20 * 19);
    for (const n of meetings.values()) expect(n).toBe(1);
  });
});

describe("tables", () => {
  const f = (id: string, h: string, a: string, hg: number, ag: number): Fixture => ({
    id, competitionId: "L", season: "2026/2027", round: 1, date: "2026-08-15", homeId: h, awayId: a,
    result: { homeGoals: hg, awayGoals: ag }, real: false,
  });

  it("counts points, goals and applies deductions", () => {
    const fixtures = [f("1", "A", "B", 2, 0), f("2", "B", "C", 1, 1), f("3", "C", "A", 0, 3)];
    const table = buildTable(["A", "B", "C"], fixtures, { adjustments: { A: -10 } });
    const a = table.find((r) => r.clubId === "A")!;
    expect(a).toMatchObject({ played: 2, won: 2, goalsFor: 5, goalsAgainst: 0, points: -4 });
    expect(table[table.length - 1].clubId).toBe("A");
  });

  it("head-to-head beats goal difference where the league uses it", () => {
    // A and B finish level on 4 points; B won the meeting between them but A has the better goal difference.
    const fixtures = [f("1", "A", "B", 0, 1), f("2", "A", "C", 5, 0), f("3", "B", "C", 0, 0), f("4", "A", "D", 0, 0)];
    const ids = ["A", "B", "C", "D"];
    expect(buildTable(ids, fixtures, { tiebreak: "gd" })[0].clubId).toBe("A");
    const h2h = buildTable(ids, fixtures, { tiebreak: "h2h" });
    expect(h2h.findIndex((r) => r.clubId === "B")).toBeLessThan(h2h.findIndex((r) => r.clubId === "A"));
  });
});

describe("season loop", () => {
  it("a Start of Season save plays the full season, with consistent tables and stats", () => {
    const snap = syntheticSnapshot(2, 6, 3);
    const world = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 42 });
    expect(world.fixtures.every((f) => f.result === null)).toBe(true);

    // Stop just before the season rolls over, to inspect the finished tables.
    const total = world.fixtures.length;
    playUntil(world, fakeSimulator, (w) => w.fixtures.filter((f) => f.result).length === total, 400);
    for (const league of world.leagues) {
      const table = leagueTable(world, league.id);
      expect(table).toHaveLength(6);
      for (const row of table) expect(row.played).toBe(10);
      const gf = table.reduce((s, r) => s + r.goalsFor, 0);
      const ga = table.reduce((s, r) => s + r.goalsAgainst, 0);
      expect(gf).toBe(ga);
      const leagueGoals = Object.values(world.players)
        .flatMap((p) => p.stats)
        .filter((s) => s.competitionId === league.id)
        .reduce((sum, s) => sum + s.goals, 0);
      expect(leagueGoals).toBe(gf);
    }
  });

  it("rolls over into the next season with fresh fixtures and a history record", () => {
    const world = newGame(syntheticSnapshot(1, 6, 5), { userClubId: "c11", startMode: "season-start", seed: 1 });
    playUntil(world, fakeSimulator, () => false, 400);
    expect(world.history).toHaveLength(1);
    expect(world.meta.season).toBe("2027/2028");
    const league = world.fixtures.filter((f) => f.competitionId === "L1");
    expect(league).toHaveLength(30);
    expect(world.fixtures.every((f) => f.result === null && f.season === "2027/2028")).toBe(true);
    expect(world.news.some((n) => n.headline.includes("champions"))).toBe(true);
  });

  it("is deterministic: same seed, same season", () => {
    const run = () => {
      const w = newGame(syntheticSnapshot(1, 6, 9), { userClubId: "c11", startMode: "season-start", seed: 77 });
      playUntil(w, fakeSimulator, (x) => x.fixtures.every((f) => f.result), 400);
      return leagueTable(w, "L1").map((r) => `${r.clubId}:${r.points}`).join(",");
    };
    expect(run()).toBe(run());
  });

  it("Live start keeps real results and points deductions; Start of Season clears results", () => {
    const snap = syntheticSnapshot(1, 6, 11);
    // Pretend the first three rounds were played for real, and one club has a deduction.
    const played = snap.fixtures.filter((f) => f.round <= 3);
    for (const f of played) f.result = { homeGoals: 1, awayGoals: 0 };
    snap.version = addDays(played[played.length - 1].date, 1);
    snap.adjustments = { c12: -6 };

    const live = newGame(snap, { userClubId: "c11", startMode: "live", seed: 1 });
    expect(live.meta.date).toBe(snap.version);
    expect(live.fixtures.filter((f) => f.real)).toHaveLength(played.length);
    const row = leagueTable(live, "L1").find((r) => r.clubId === "c12")!;
    expect(row.played).toBe(3);
    expect(row.points).toBe(-6 + 3 * (played.filter((f) => f.homeId === "c12").length));

    const fresh = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 1 });
    expect(fresh.fixtures.every((f) => !f.result && !f.real)).toBe(true);
  });

  it("a Start of Season save uses ratings as they stood when the season began; Live uses today's", () => {
    const snap = syntheticSnapshot(1, 6, 3);
    const p = snap.players[0];
    const startAttrs = { ...p.attrs, finishing: 40, passing: 41 };
    p.seasonStart = { attrs: startAttrs, potential: 77, value: 1_234_000 };

    const fresh = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 1 });
    expect(fresh.players[p.id].attrs).toEqual(startAttrs);
    expect(fresh.players[p.id].potential).toBe(77);
    expect(fresh.players[p.id].value).toBe(1_234_000);
    expect("seasonStart" in fresh.players[p.id]).toBe(false);

    const live = newGame(snap, { userClubId: "c11", startMode: "live", seed: 1 });
    expect(live.players[p.id].attrs).toEqual(p.attrs);
    expect("seasonStart" in live.players[p.id]).toBe(false);
  });

  it("injuries in a Start of Season save keep their remaining length", () => {
    const snap = syntheticSnapshot(1, 6, 2);
    const p = snap.players[0];
    p.injury = { description: "Knee injury", until: addDays(snap.version, 40) };
    const world = newGame(snap, { userClubId: "c11", startMode: "season-start", seed: 1 });
    const injury = world.players[p.id].injury!;
    expect(daysBetween(world.meta.date, injury.until)).toBe(40);
  });

  it("injuries picked up in a match record when and where they happened", () => {
    const world = newGame(syntheticSnapshot(1, 6, 4), { userClubId: "c13", startMode: "season-start", seed: 5 });
    const hurt = () => Object.values(world.players).find((p) => p.injury?.fixtureId);
    for (let i = 0; i < 200 && !hurt(); i++) playDay(world, fakeSimulator);
    const p = hurt()!;
    expect(p).toBeDefined();
    const fixture = world.fixtures.find((f) => f.id === p.injury!.fixtureId)!;
    expect(fixture.result).toBeTruthy();
    expect([fixture.homeId, fixture.awayId]).toContain(p.clubId);
    expect(p.injury!.since).toBe(fixture.date);
    expect(p.injury!.until).toBe(addDays(fixture.date, 10));
  });

  it("stops on the user's matchday so the UI can show the match first", () => {
    const world = newGame(syntheticSnapshot(1, 6, 4), { userClubId: "c13", startMode: "season-start", seed: 3 });
    playUntil(world, fakeSimulator, userMatchToday, 60);
    expect(userMatchToday(world)).toBe(true);
    const before = world.fixtures.filter((f) => f.result).length;
    playDay(world, fakeSimulator);
    expect(world.fixtures.filter((f) => f.result).length).toBeGreaterThan(before);
  });

  it("five yellow cards bring a one-match ban that is then served", () => {
    const world = newGame(syntheticSnapshot(1, 6, 8), { userClubId: "c11", startMode: "season-start", seed: 5 });
    // In the fake simulator, the second home starter gets a yellow in every home match.
    playUntil(world, fakeSimulator, (w) => Object.values(w.players).some((p) => (p.seasonYellows ?? 0) >= 5), 400);
    const booked = Object.values(world.players).find((p) => (p.seasonYellows ?? 0) >= 5)!;
    expect(booked.suspendedMatches).toBe(1);
    const club = booked.clubId!;
    const playedBefore = world.fixtures.filter((f) => f.result && (f.homeId === club || f.awayId === club)).length;
    playUntil(world, fakeSimulator, (w) => (w.players[booked.id].suspendedMatches ?? 0) === 0, 60);
    expect(world.players[booked.id].suspendedMatches).toBe(0);
    // The ban was served by sitting out one of the club's matches.
    const playedAfter = world.fixtures.filter((f) => f.result && (f.homeId === club || f.awayId === club)).length;
    expect(playedAfter).toBe(playedBefore + 1);
  });
});

describe("league tactics", () => {
  it("mentality follows reputation rank inside each league, and the user's club is left alone", () => {
    const snap = syntheticSnapshot(2, 20, 5);
    const user = snap.leagues[0].clubIds[0];
    const world = newGame(snap, { userClubId: user, startMode: "season-start", seed: 5 });
    for (const league of world.leagues) {
      const ranked = [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation);
      const m = ranked.map((id) => world.clubs[id].tactics.mentality);
      expect(m.slice(0, 5).every((x) => x === "attacking")).toBe(true);
      expect(m.slice(-2).every((x) => x === "defensive")).toBe(true);
      expect(m.slice(5, -2).every((x) => x === "balanced")).toBe(true);
    }
    world.clubs[user].tactics = { ...world.clubs[user].tactics, mentality: "defensive" };
    setLeagueTactics(world, user);
    expect(world.clubs[user].tactics.mentality).toBe("defensive");
  });
});
