/**
 * Build a save file that is already some seasons in, for testing screens that only
 * matter later in a career (player progression, history, retirements).
 *
 *   npx tsx scripts/make-test-save.ts <out.pitchside> [seasons=1] [engine|fake]
 *
 * Import the file from the title screen ("Import save").
 */
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import "../src/engine/testing/names-from-disk";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const [out, seasonsArg, simArg] = process.argv.slice(2);
if (!out) throw new Error("usage: make-test-save.ts <out.pitchside> [seasons] [engine|fake]");
const sim = simArg === "fake" ? fakeSimulator : engineSimulator;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 11, name: "Test save" });
for (let s = 0; s < Number(seasonsArg ?? 1); s++) {
  playUntil(world, sim, seasonComplete, 420);
  playDay(world, sim);
}
writeFileSync(out, gzipSync(JSON.stringify({ format: "pitchsidegm-save", version: 1, world })));
console.log(`wrote ${out}: ${world.meta.season}, ${world.meta.date}`);
