import { describe, expect, it } from "vitest";
import { closeSeasonFinances } from "./finance";
import { europeanRun } from "./legacy";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { SeasonRecord } from "./world";
import type { Competition } from "./competitions";

function save() {
  const snap = syntheticSnapshot(1, 8, 4);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  const league = w.leagues[0];
  // Reputations 80, 77, 74, ... down the league.
  league.clubIds.forEach((id, i) => { w.clubs[id].reputation = 80 - 3 * i; delete w.clubs[id].prestige; });
  return { w, ids: league.clubIds, league };
}

function record(w: ReturnType<typeof save>["w"], order: string[]): SeasonRecord {
  const rows = order.map((clubId) => ({ clubId, played: 14, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }));
  return { season: w.meta.season, tables: { [w.leagues[0].id]: rows }, champions: { [w.leagues[0].id]: order[0] }, topScorers: {}, userFinish: null, cups: {} };
}

describe("club reputation", () => {
  it("keeps climbing for a club that keeps finishing above its level, without stalling short", () => {
    const { w, ids } = save();
    const climber = ids[4]; // 68, finishing 2nd (worth 77) every season
    const reps: number[] = [];
    for (let s = 0; s < 8; s++) {
      const order = ids.filter((id) => id !== climber);
      order.splice(1, 0, climber);
      closeSeasonFinances(w, record(w, order));
      reps.push(w.clubs[climber].reputation);
    }
    expect(reps.every((r, i) => i === 0 || r >= reps[i - 1])).toBe(true);
    // It ends level with the club that would deserve 2nd, not two points short.
    const second = [...ids].map((id) => w.clubs[id].reputation).sort((a, b) => b - a)[1];
    expect(Math.abs(reps[7] - second)).toBeLessThanOrEqual(1);
  });

  it("falls more slowly for a club whose history is bigger than its present", () => {
    const fall = (prestige: number | undefined) => {
      const { w, ids } = save();
      const giant = ids[0];
      if (prestige) w.clubs[giant].prestige = prestige;
      const order = ids.filter((id) => id !== giant);
      order.splice(6, 0, giant); // 7th of 8: worth about 62
      closeSeasonFinances(w, record(w, order));
      return 80 - w.clubs[giant].reputation;
    };
    expect(fall(undefined)).toBeGreaterThan(fall(95));
    expect(fall(95)).toBeGreaterThan(0);
  });

  it("counts a European run beyond the last 16, the Champions League most", () => {
    const { w, ids } = save();
    const tie = (a: string, b: string) => ({ id: `${a}-${b}`, aId: a, bId: b, legs: [], winnerId: a });
    const comp = (id: string, rounds: [string, string, string][]): Competition => ({
      id, name: id, shortName: id, kind: "europe", country: null, season: w.meta.season, clubIds: ids, plan: [],
      rounds: rounds.map(([name, a, b]) => ({ name, dates: [], ties: [tie(a, b)] })), winnerId: null,
    });
    w.competitions = [
      comp("ucl", [["Round of 16", ids[0], ids[1]], ["Quarter-finals", ids[0], ids[2]]]),
      comp("uel", [["Semi-finals", ids[3], ids[4]]]),
    ];
    expect(europeanRun(w, w.meta.season, ids[0])).toBe(2);   // UCL quarter-final
    expect(europeanRun(w, w.meta.season, ids[1])).toBe(1);   // UCL last 16
    expect(europeanRun(w, w.meta.season, ids[3])).toBeCloseTo(1.2); // UEL semi-final, 0.4 of the UCL
    expect(europeanRun(w, w.meta.season, ids[5])).toBe(0);
    // The same finish is worth more with a run: the quarter-finalist ends higher than without one.
    const after = (run: boolean) => {
      const { w: v, ids: same } = save();
      if (run) v.competitions = [{ ...w.competitions![0], season: v.meta.season }];
      closeSeasonFinances(v, record(v, same));
      return v.clubs[same[0]].reputation - 2; // less the champion's bonus
    };
    expect(after(true)).toBeGreaterThan(after(false));
  });
});
