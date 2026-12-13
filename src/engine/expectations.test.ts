import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { boardTargets, expectedPpg } from "./expectations";
import { boardStanding, userLeeway, userManager } from "./managers";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

const ids = Array.from({ length: 20 }, (_, i) => `c${i + 1}`);
const strength = (id: string) => 100 - Number(id.slice(1)); // c1 best, c20 worst

describe("the board's target", () => {
  it("is the squad's rank before a game is played", () => {
    const t = boardTargets(ids, strength, [], 38);
    expect(ids.map((id) => t.get(id)!.target)).toEqual(ids.map((_, i) => i + 1));
  });

  it("allows for a bad start: the 6th-best squad in 19th after 14 games isn't asked for Europe", () => {
    // Everyone on par for their squad after 14 games, except c6: 11 points, like Manchester United.
    const table = ids.map((id, i) => ({ clubId: id, played: 14, points: Math.round(14 * expectedPpg(i + 1, 20)) }));
    table[5].points = 11;
    const t = boardTargets(ids, strength, table, 38).get("c6")!;
    expect(t.squadRank).toBe(6);
    expect(t.target).toBeGreaterThan(8);
    expect(t.target).toBeLessThan(16);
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
  it("gives a new manager time, and less once he has been there a while", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.reputation = club.reputation;
    const first = userLeeway(w, club, m, w.meta.date);
    m.since = addDays(w.meta.date, -500);
    const second = userLeeway(w, club, m, w.meta.date);
    m.since = addDays(w.meta.date, -1000);
    const later = userLeeway(w, club, m, w.meta.date);
    expect(first.weekly).toBeLessThan(second.weekly);
    expect(second.weekly).toBeLessThan(later.weekly);
    expect(later.weekly).toBeCloseTo(1, 5);
    expect(first.reasons.some((r) => /first year/.test(r))).toBe(true);
  });

  it("wears thin with each missed target, and grows with targets beaten", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.reputation = club.reputation;
    m.since = addDays(w.meta.date, -1500);
    const year = Number(w.meta.season.slice(0, 4));
    const season = (back: number) => `${year - back}/${year - back + 1}`;
    m.seasons = [{ season: season(1), clubId: club.id, pos: 6, expected: 4, n: 20 }];
    const oneMiss = userLeeway(w, club, m, w.meta.date);
    m.seasons = [{ season: season(2), clubId: club.id, pos: 6, expected: 4, n: 20 }, { season: season(1), clubId: club.id, pos: 6, expected: 4, n: 20 }];
    const twoMisses = userLeeway(w, club, m, w.meta.date);
    m.seasons = [{ season: season(1), clubId: club.id, pos: 2, expected: 5, n: 20 }];
    const beaten = userLeeway(w, club, m, w.meta.date);
    expect(oneMiss.weekly).toBeGreaterThan(1);
    expect(twoMisses.weekly).toBeGreaterThan(oneMiss.weekly);
    expect(twoMisses.reasons.some((r) => /2 seasons in a row/.test(r))).toBe(true);
    expect(beaten.weekly).toBeLessThan(1);
  });

  it("counts a trophy, a big name and progress on last season", () => {
    const w = save();
    const m = userManager(w)!;
    const club = w.clubs.c11;
    m.since = addDays(w.meta.date, -1500);
    m.reputation = club.reputation;
    const year = Number(w.meta.season.slice(0, 4));
    m.seasons = [{ season: `${year - 1}/${year}`, clubId: club.id, pos: 5, expected: 3, n: 8 }];
    const base = userLeeway(w, club, m, w.meta.date, { pos: 3, n: 8 });
    expect(base.summer).toBeLessThan(base.weekly); // higher than last season
    w.history.push({ season: `${year - 1}/${year}`, tables: {}, champions: {}, topScorers: {}, userFinish: 5, cups: { "cup-x": club.id } });
    expect(userLeeway(w, club, m, w.meta.date).weekly).toBeLessThan(base.weekly);
    m.reputation = club.reputation + 30;
    expect(userLeeway(w, club, m, w.meta.date).reasons.some((r) => /bigger than the club/.test(r))).toBe(true);
  });

  it("shows in where the user stands", () => {
    const w = save();
    const st = boardStanding(w)!;
    expect(st.reasons.some((r) => /first year/.test(r))).toBe(true);
  });
});
