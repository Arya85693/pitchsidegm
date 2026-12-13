/**
 * The board's target for a save started at the start of the season, for the new-game index.
 * That save adds players to squads first (academy intakes, filled squads), so its targets
 * differ from today's squads'. Worked out by making that save once (it doesn't depend on the
 * seed or the club chosen); kept out of world-index.ts so the page doesn't load the season code.
 */
import { newGame } from "./season";
import type { WorldSnapshot } from "./types";
import type { WorldIndex } from "./world-index";

export function addStartTargets(index: WorldIndex, snap: WorldSnapshot): void {
  const first = snap.leagues.find((l) => !l.external)?.clubIds[0];
  if (!first) return;
  const world = newGame(structuredClone(snap), { userClubId: first, startMode: "season-start", seed: 1 });
  for (const [id, s] of Object.entries(index.summary)) {
    const expected = world.clubs[id]?.board?.expected;
    if (expected) s.targetStart = expected;
  }
}
