/**
 * Weekly refresh gate, engine side: can the game start and play a new world file?
 * Starts a save in both modes, plays three weeks with the real match engine, and checks
 * that matches were played and (for Start of Season) that the cups and Europe exist.
 *
 *   npx tsx scripts/smoke-world.ts [path=public/data/world.json]
 */
import { readFileSync } from "node:fs";
import { addDays } from "../src/engine/calendar";
import { newGame, playUntil } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import type { WorldSnapshot } from "../src/engine/types";
import { isExternalClub } from "../src/engine/world";

const path = process.argv[2] ?? "public/data/world.json";
const snap = JSON.parse(readFileSync(path, "utf8")) as WorldSnapshot;
const failures: string[] = [];

for (const startMode of ["season-start", "live"] as const) {
  const user = snap.leagues[0].clubIds[0];
  const world = newGame(snap, { userClubId: user, startMode, seed: 7 });
  const before = world.fixtures.filter((f) => f.result).length;
  const start = world.meta.date;
  // The first league weekend can be up to three weeks after a Start of Season save begins.
  const stopAt = addDays(start, 35);
  playUntil(world, engineSimulator, (w) => w.meta.date >= stopAt, 40);
  const played = world.fixtures.filter((f) => f.result).length - before;
  const comps = world.competitions?.length ?? 0;
  console.log(`${startMode}: ${start} → ${world.meta.date}, ${played} matches played, ${comps} competitions`);
  if (played < 50) failures.push(`${startMode}: only ${played} matches played in five weeks`);
  if (startMode === "season-start" && comps < 6) failures.push(`season-start: ${comps} competitions (expected 5 cups + Europe)`);
  // Clubs from the rest of Europe only play in Europe and have no budget.
  if (Object.values(world.clubs).some((c) => !isExternalClub(world, c.id) && !c.finances?.plan)) failures.push(`${startMode}: a club has no budget plan`);
}

if (failures.length) {
  console.error("FAILED\n  " + failures.join("\n  "));
  process.exit(1);
}
console.log("OK");
