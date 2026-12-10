import { describe, expect, it } from "vitest";
import { advanceCompetitions, competitionsComplete, type CompWorld } from "./competitions";
import { promoteAndRelegate, startPlayoffs } from "./pyramid";
import { createRng, hashSeed, int } from "./rng";
import { leagueTable, newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { SeasonRecord } from "./world";

/** An English pyramid: L1 is the top tier (20 clubs, bottom 3 down), L2 the second tier. */
function englishPyramid(country = "ENG"): CompWorld {
  const snap = syntheticSnapshot(2, 20, 6);
  snap.leagues[0].country = country;
  snap.leagues[0].relegation = country === "GER" ? [19, 20] : [18, 19, 20];
  snap.leagues[1].country = country;
  snap.leagues[1].tier = 2;
  snap.leagues[1].relegation = [];
  for (const c of snap.clubs) c.country = country;
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 6 });
}

function finishLeagues(w: CompWorld): void {
  for (const f of w.fixtures) {
    if (f.result) continue;
    const rng = createRng(hashSeed(2, f.id));
    f.result = { homeGoals: int(rng, 0, 3), awayGoals: int(rng, 0, 2) };
  }
  w.meta.date = w.fixtures[w.fixtures.length - 1].date;
}

function record(w: CompWorld): SeasonRecord {
  const tables = Object.fromEntries(w.leagues.map((l) => [l.id, leagueTable(w, l.id)]));
  return { season: w.meta.season, tables, champions: {}, topScorers: {}, userFinish: null };
}

describe("promotion and relegation", () => {
  it("runs a 3rd-6th play-off and moves three clubs each way", () => {
    const w = englishPyramid();
    finishLeagues(w);
    const [po] = startPlayoffs(w, (id) => leagueTable(w, id));
    expect(po.rounds[0].name).toBe("Play-off semi-finals");
    const second = leagueTable(w, "L2").map((r) => r.clubId);
    expect(po.rounds[0].ties.map((t) => [t.aId, t.bId])).toEqual([[second[2], second[5]], [second[3], second[4]]]);
    // Nothing starts twice.
    expect(startPlayoffs(w, (id) => leagueTable(w, id))).toHaveLength(0);

    // Play the play-off out.
    for (let i = 0; i < 10 && !competitionsComplete(w); i++) {
      finishLeagues(w);
      advanceCompetitions(w);
    }
    expect(po.winnerId).toBeTruthy();
    expect(second.slice(2, 6)).toContain(po.winnerId);

    const rec = record(w);
    const top = rec.tables.L1.map((r) => r.clubId);
    const moves = promoteAndRelegate(w, rec);
    expect(moves.filter((m) => m.to === "L2").map((m) => m.clubId).sort()).toEqual(top.slice(17).sort());
    expect(moves.filter((m) => m.to === "L1").map((m) => m.clubId).sort()).toEqual([second[0], second[1], po.winnerId].sort());
    expect(w.leagues[0].clubIds).toHaveLength(20);
    expect(w.leagues[1].clubIds).toHaveLength(20);
    for (const m of moves) expect(w.clubs[m.clubId].leagueId).toBe(m.to);
    // Relegated clubs get parachute payments only where the league has them (synthetic L1 has none).
    expect(w.news.some((n) => n.headline.includes(" up; "))).toBe(true);
  });

  it("a reserve side is skipped: the next club takes its promotion and play-off place", () => {
    const w = englishPyramid();
    finishLeagues(w);
    const second = leagueTable(w, "L2").map((r) => r.clubId);
    w.clubs[second[1]].name = "Second Tier B";
    const [po] = startPlayoffs(w, (id) => leagueTable(w, id));
    expect(po.clubIds).toEqual([second[3], second[4], second[5], second[6]]);
    for (let i = 0; i < 10 && !competitionsComplete(w); i++) {
      finishLeagues(w);
      advanceCompetitions(w);
    }
    const moves = promoteAndRelegate(w, record(w));
    const up = moves.filter((m) => m.to === "L1").map((m) => m.clubId);
    expect(up).toContain(second[0]);
    expect(up).toContain(second[2]);
    expect(up).not.toContain(second[1]);
  });

  it("in Germany, 16th plays 3rd of the second tier", () => {
    const w = englishPyramid("GER");
    finishLeagues(w);
    const [po] = startPlayoffs(w, (id) => leagueTable(w, id));
    const top = leagueTable(w, "L1").map((r) => r.clubId);
    const second = leagueTable(w, "L2").map((r) => r.clubId);
    expect(po.rounds[0].ties.map((t) => [t.aId, t.bId])).toEqual([[top[15], second[2]]]);
    expect(po.rounds[0].ties[0].legs).toHaveLength(2);
  });
});
