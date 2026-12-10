/** Phase 7 check: morale spread and unsettled players after one season.  npx tsx scripts/morale-check.ts */
import { readFileSync } from "node:fs";
import { overall } from "../src/engine/ratings";
import { newGame, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import type { WorldSnapshot } from "../src/engine/types";

const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 5 });
playUntil(world, engineSimulator, seasonComplete, 420);
const ps = Object.values(world.players).filter((p) => p.clubId);
const buckets = [0, 20, 40, 60, 80, 101];
for (let i = 0; i < buckets.length - 1; i++) {
  console.log(`morale ${buckets[i]}-${buckets[i + 1] - 1}: ${ps.filter((p) => p.morale >= buckets[i] && p.morale < buckets[i + 1]).length}`);
}
const unsettled = ps.filter((p) => p.transferStatus === "unsettled").sort((a, b) => overall(b) - overall(a));
console.log(`unsettled ${unsettled.length}:`, unsettled.slice(0, 15).map((p) => `${p.name} (${world.clubs[p.clubId!].shortName}, ${overall(p)})`).join(", "));
