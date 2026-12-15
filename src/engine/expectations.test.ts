import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { boardTargets, expectedPpg } from "./expectations";
import { boardStanding, boardLeeway, userManager } from "./managers";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

const ids = Array.from({ length: 20 }, (_, i) => `c${i + 1}`);
const strength = (id: string) => 100 - Number(id.slice(1)); // c1 best, c20 worst

describe("the board's target", () => {
  it("is the squad's rank before a game is played", () => {
    const t = boardTargets(ids, strength, [], 38);
    expect(ids.map((id) => t.get(id)!.target)).toEqual(ids.map((_, i) => i + 1));
  });

  it("allows for a bad start: the 6th-best squad in 19th after 14 games is asked to climb clear, not for Europe", () => {
    // Everyone on par for their squad after 14 games, except c6: 11 points, like Manchester United.
    const table = ids.map((id, i) => ({ clubId: id, played: 14, points: Math.round(14 * expectedPpg(i + 1, 20)) }));
    table[5].points = 11;
    const t = boardTargets(ids, strength, table, 38).get("c6")!;
    expect(t.squadRank).toBe(6);
    // Its own results count as much as its squad by now: it is judged as the side it has been.
    expect(t.target).toBeGreaterThan(12);
    expect(t.target).toBeLessThan(18);
  });

  it("raises it for a flying start", () => {
    const table = ids.map((id, i) => ({ clubId: id, played: 14, points: Math.round(14 * expectedPpg(i + 1, 20)) }));
    table[11].points = 32;
    expect(boardTargets(ids, strength, table, 38).get("c12")!.target).toBeLessThanOrEqual(8);
  });
});

function save() {
  return newGame(syntheticSnapshot(2, 8, 3), {
    userClubId: "c11", startMode: "season-start", seed: 3,
    manager: { name: "You", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
  });
}

describe("the user's leeway", () => {
  it("gives a first season time, but not a manager who was already there, nor on Hard", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.reputation = club.reputation;
    const first = boardLeeway(w, club, m, w.meta.date);
    expect(first.weekly).toBeLessThan(1);
    expect(first.reasons.some((r) => /first season/.test(r))).toBe(true);
    m.since = addDays(w.meta.date, -300);
    expect(boardLeeway(w, club, m, w.meta.date).weekly).toBeCloseTo(1, 5);
    m.since = addDays(w.meta.date, -1000);
    expect(boardLeeway(w, club, m, w.meta.date).weekly).toBeLessThan(1); // established
    m.since = w.meta.date;
    w.meta.difficulty = "hard";
    expect(boardLeeway(w, club, m, w.meta.date).weekly).toBeCloseTo(1, 5);
  });

  it("wears thin with missed targets, grows with targets beaten, and a season on target wipes the slate", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.reputation = club.reputation;
    m.since = addDays(w.meta.date, -600);
    const year = Number(w.meta.season.slice(0, 4));
    const season = (back: number) => `${year - back}/${year - back + 1}`;
    m.seasons = [{ season: season(1), clubId: club.id, pos: 6, expected: 4, n: 20 }];
    const oneMiss = boardLeeway(w, club, m, w.meta.date);
    m.seasons = [{ season: season(2), clubId: club.id, pos: 6, expected: 4, n: 20 }, { season: season(1), clubId: club.id, pos: 6, expected: 4, n: 20 }];
    const twoMisses = boardLeeway(w, club, m, w.meta.date);
    m.seasons = [{ season: season(1), clubId: club.id, pos: 2, expected: 5, n: 20 }];
    const beaten = boardLeeway(w, club, m, w.meta.date);
    m.seasons = [{ season: season(2), clubId: club.id, pos: 12, expected: 4, n: 20 }, { season: season(1), clubId: club.id, pos: 4, expected: 4, n: 20 }];
    const clean = boardLeeway(w, club, m, w.meta.date);
    expect(oneMiss.weekly).toBeGreaterThan(1);
    expect(twoMisses.weekly).toBeGreaterThan(oneMiss.weekly);
    expect(twoMisses.weekly).toBeLessThanOrEqual(1.5);
    expect(twoMisses.reasons.some((r) => /2 seasons in a row/.test(r))).toBe(true);
    expect(beaten.weekly).toBeLessThan(1);
    expect(clean.weekly).toBeCloseTo(1, 5);
    // Hard counts past success for less.
    w.meta.difficulty = "hard";
    m.seasons = [{ season: season(1), clubId: club.id, pos: 2, expected: 5, n: 20 }];
    expect(boardLeeway(w, club, m, w.meta.date).weekly).toBeGreaterThan(beaten.weekly);
  });

  it("counts a trophy, a big name and progress on last season", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.since = addDays(w.meta.date, -1500);
    m.reputation = club.reputation;
    const year = Number(w.meta.season.slice(0, 4));
    m.seasons = [{ season: `${year - 1}/${year}`, clubId: club.id, pos: 5, expected: 3, n: 8 }];
    const base = boardLeeway(w, club, m, w.meta.date, { pos: 3, n: 8 });
    expect(base.summer).toBeLessThan(base.weekly); // higher than last season
    w.history.push({ season: `${year - 1}/${year}`, tables: {}, champions: {}, topScorers: {}, userFinish: 5, cups: { "cup-x": club.id } });
    expect(boardLeeway(w, club, m, w.meta.date).weekly).toBeLessThan(base.weekly);
    m.reputation = club.reputation + 30;
    expect(boardLeeway(w, club, m, w.meta.date).reasons.some((r) => /bigger than the club/.test(r))).toBe(true);
  });

  it("shows in where the user stands", () => {
    const w = save();
    const st = boardStanding(w)!;
    expect(st.reasons.some((r) => /first season/.test(r))).toBe(true);
  });
});
