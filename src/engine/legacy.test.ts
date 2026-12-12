import { describe, expect, it } from "vitest";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { LEGACY_TUNING, finishScore, legacyScore, pull, rankPrestige, updateLegacies } from "./legacy";
import type { SeasonRecord } from "./world";

function world() {
  const snap = syntheticSnapshot(1, 6, 3);
  const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 3 });
  for (const c of Object.values(w.clubs)) c.legacy = { honours: 0, standing: 0 };
  return w;
}

/** A finished season with the clubs in this order (champions first). */
function season(w: ReturnType<typeof world>, order: string[], year: number): SeasonRecord {
  const league = w.leagues[0];
  return {
    season: `${year}-${String((year + 1) % 100).padStart(2, "0")}`,
    tables: { [league.id]: order.map((clubId) => ({ clubId, played: 38, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 })) },
    champions: { [league.id]: order[0] },
    topScorers: {},
    userFinish: null,
  };
}

describe("club legacy", () => {
  it("scores a finish by the share of the table below, with bonuses for the top four and the title", () => {
    expect(finishScore(1, 20)).toBe(2);
    expect(finishScore(4, 20)).toBeCloseTo(16 / 19 + 0.5);
    expect(finishScore(20, 20)).toBe(0);
  });

  it("blends reputation and prestige into pull, and uses reputation alone without a legacy", () => {
    const w = world();
    const c = Object.values(w.clubs)[0];
    c.reputation = 70;
    delete c.prestige;
    expect(pull(c)).toBe(70);
    c.prestige = 90;
    expect(pull(c)).toBeCloseTo(70 + LEGACY_TUNING.pullWeight * 20);
  });

  it("raises a club that keeps finishing high, and a giant in a slump keeps its trophies", () => {
    const w = world();
    const ids = w.leagues[0].clubIds;
    const [riser, giant] = [w.clubs[ids[0]], w.clubs[ids[1]]];
    giant.legacy = { honours: 20, standing: 5 };
    const below = w.clubs[ids[3]]; // finishes just below the riser every season
    riser.reputation = 60;
    below.reputation = 80;
    rankPrestige(w);
    expect(riser.prestige!).toBeLessThan(below.prestige!);
    let giantBefore = legacyScore(giant);
    const giantFall: number[] = [];
    for (let y = 0; y < 5; y++) {
      // The riser finishes second every season; the giant finishes bottom.
      const order = [ids[2], ids[0], ...ids.slice(3), ids[1]];
      updateLegacies(w, season(w, order, 2026 + y));
      giantFall.push(giantBefore - legacyScore(giant));
      giantBefore = legacyScore(giant);
    }
    expect(riser.prestige!).toBeGreaterThan(below.prestige!);
    // The giant's standing goes, its honours stay: it loses less each year and keeps most of its legacy.
    expect(giantFall[4]).toBeLessThan(giantFall[0]);
    expect(giant.legacy!.honours).toBeGreaterThan(18);
    expect(legacyScore(giant)).toBeGreaterThan(legacyScore(riser));
  });

  it("counts a title and a Champions League win at once", () => {
    const w = world();
    const ids = w.leagues[0].clubIds;
    const c = w.clubs[ids[0]];
    w.competitions = [{ ...(w.competitions?.find((x) => x.kind === "europe") ?? ({} as never)), id: "ucl", kind: "europe", season: "2026-27", winnerId: c.id }];
    updateLegacies(w, season(w, ids, 2026));
    expect(c.legacy!.honours).toBeCloseTo(LEGACY_TUNING.leagueTitle + LEGACY_TUNING.europeanCup);
    expect(c.legacy!.standing).toBeCloseTo(finishScore(1, ids.length) + LEGACY_TUNING.europeanCupStanding);
    expect(c.prestige).toBe(Math.max(...Object.values(w.clubs).map((x) => x.reputation)));
  });
});
