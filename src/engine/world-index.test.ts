import { readFileSync } from "node:fs";
import { lowestTarget } from "./expectations";
import { describe, expect, it } from "vitest";
import { newGame } from "./season";
import type { WorldSnapshot } from "./types";
import { buildWorldIndex } from "./world-index";
import { addStartTargets } from "./world-index-start";

const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;

describe("new-game index", () => {
  const index = buildWorldIndex(snap);
  addStartTargets(index, snap);
  const played = snap.leagues.filter((l) => !l.external);

  it("gives every club the board's target a new save will set, today's or the season start's", () => {
    const live = newGame(structuredClone(snap), { userClubId: played[3].clubIds[2], startMode: "live", seed: 11 });
    const start = newGame(structuredClone(snap), { userClubId: played[3].clubIds[2], startMode: "season-start", seed: 11 });
    for (const league of played) {
      const places = league.clubIds.map((id) => index.summary[id].target!).sort((a, b) => a - b);
      // Every place once, except that no board asks for a relegation place: those share the last safe one.
      expect(places).toEqual(league.clubIds.map((_, i) => Math.min(i + 1, lowestTarget(league))));
      for (const id of league.clubIds) {
        expect(index.summary[id].target).toBe(live.clubs[id].board?.expected);
        expect(index.summary[id].targetStart).toBe(start.clubs[id].board?.expected);
      }
    }
  }, 60_000);

  it("lists each club's three best players, best first", () => {
    for (const league of played) for (const id of league.clubIds) {
      const best = index.summary[id].best!;
      expect(best).toHaveLength(3);
      expect(best[0].ovr).toBeGreaterThanOrEqual(best[2].ovr);
    }
  });
});
