/**
 * Simulate a full season of all five leagues with the real data and the real engine,
 * then print the tables, scoring rates and timing. This is the Phase 3 check.
 *
 *   npx tsx scripts/sim-season.ts [seasons=1] [mode=season-start|live] [engine|fake]
 */
import { readFileSync } from "node:fs";
import { overall } from "../src/engine/ratings";
import { leagueTable, newGame, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 1);
const mode = (process.argv[3] ?? "season-start") as "season-start" | "live";
const simulator = process.argv[4] === "fake" ? fakeSimulator : engineSimulator;
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const user = snap.leagues[0].clubIds[0];
const world = newGame(snap, { userClubId: user, startMode: mode, seed: 2026 });

for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  const t0 = performance.now();
  const before = world.fixtures.filter((f) => f.result).length;
  playUntil(world, simulator, seasonComplete, 420);
  const ms = performance.now() - t0;
  const played = world.fixtures.filter((f) => f.result && !f.real);
  const goals = played.reduce((n, f) => n + f.result!.homeGoals + f.result!.awayGoals, 0);
  const home = played.filter((f) => f.result!.homeGoals > f.result!.awayGoals).length;
  const draw = played.filter((f) => f.result!.homeGoals === f.result!.awayGoals).length;
  console.log(`\n=== ${season} (${mode}) · ${world.fixtures.length - before} matches simulated in ${(ms / 1000).toFixed(1)} s (${(ms / Math.max(1, world.fixtures.length - before)).toFixed(1)} ms each)`);
  console.log(`goals/match ${(goals / played.length).toFixed(2)} · home ${(100 * home / played.length).toFixed(1)}% · draw ${(100 * draw / played.length).toFixed(1)}% · away ${(100 * (played.length - home - draw) / played.length).toFixed(1)}%`);
  for (const league of world.leagues) {
    const table = leagueTable(world, league.id);
    const strength = (id: string) => {
      const r = Object.values(world.players).filter((p) => p.clubId === id).map(overall).sort((a, b) => b - a).slice(0, 11);
      return Math.round(r.reduce((x, y) => x + y, 0) / r.length);
    };
    console.log(`\n${league.name}`);
    table.forEach((r, i) => {
      if (i < 5 || i >= table.length - 3)
        console.log(`${String(i + 1).padStart(2)}. ${world.clubs[r.clubId].name.padEnd(26)} P${r.played} W${r.won} D${r.drawn} L${r.lost} ${r.goalsFor}-${r.goalsAgainst} ${String(r.points).padStart(3)} pts  (str ${strength(r.clubId)})`);
      else if (i === 5) console.log("    …");
    });
    const scorers = Object.values(world.players)
      .map((p) => ({ p, g: p.stats.filter((x) => x.season === season && x.competitionId === league.id).reduce((n, x) => n + x.goals, 0) }))
      .sort((a, b) => b.g - a.g).slice(0, 3);
    console.log("   top scorers: " + scorers.map((x) => `${x.p.name} ${x.g}`).join(", "));
  }
  if (s < seasons - 1) playUntil(world, engineSimulator, () => false, 1); // roll over
}
