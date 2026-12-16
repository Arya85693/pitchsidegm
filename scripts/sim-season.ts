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
    const lg = world.fixtures.filter((f) => f.competitionId === league.id && f.result);
    const lgGoals = lg.reduce((n, f) => n + f.result!.homeGoals + f.result!.awayGoals, 0);
    console.log(`\n${league.name} · ${(lgGoals / Math.max(1, lg.length)).toFixed(2)} goals/match`);
    table.forEach((r, i) => {
      if (i < 5 || i >= table.length - 3)
        console.log(`${String(i + 1).padStart(2)}. ${world.clubs[r.clubId].name.padEnd(26)} P${r.played} W${r.won} D${r.drawn} L${r.lost} ${r.goalsFor}-${r.goalsAgainst} ${String(r.points).padStart(3)} pts  (str ${strength(r.clubId)})`);
      else if (i === 5) console.log("    …");
    });
    const scorers = Object.values(world.players)
      .map((p) => ({ p, g: p.stats.filter((x) => x.season === season && x.competitionId === league.id).reduce((n, x) => n + x.goals, 0) }))
      .sort((a, b) => b.g - a.g).slice(0, 3);
    console.log("   top scorers: " + scorers.map((x) => `${x.p.name} ${x.g}`).join(", "));
    // Each club's top scorer's share of its players' league goals (real top-five leagues: about 30%).
    const best = new Map<string, number>(), sum = new Map<string, number>();
    for (const p of Object.values(world.players)) for (const x of p.stats) if (x.season === season && x.competitionId === league.id && x.clubId) {
      best.set(x.clubId, Math.max(best.get(x.clubId) ?? 0, x.goals));
      sum.set(x.clubId, (sum.get(x.clubId) ?? 0) + x.goals);
    }
    const shares = [...sum].filter(([, g]) => g > 0).map(([id, g]) => best.get(id)! / g);
    if (shares.length) console.log(`   top scorer's share of club goals: ${(100 * shares.reduce((a, b) => a + b, 0) / shares.length).toFixed(0)}% (real about 30%)`);
  }
  // Cups, Europe and play-offs (Phase 12).
  for (const c of world.competitions ?? []) {
    if (c.season !== season) continue;
    const final = c.rounds[c.rounds.length - 1];
    const tie = final?.ties[0];
    const score = tie?.legs.map((id) => world.fixtures.find((f) => f.id === id)?.result).map((r) => r ? `${r.homeGoals}-${r.awayGoals}` : "?").join(", ");
    console.log(`${c.name.padEnd(24)} winner ${world.clubs[c.winnerId ?? ""]?.name ?? "-"} (${final?.name}: ${world.clubs[tie?.aId ?? ""]?.shortName} v ${world.clubs[tie?.bId ?? ""]?.shortName} ${score}${tie?.penalties ? `, pens ${tie.penalties.a}-${tie.penalties.b}` : ""})`);
  }
  console.log(`last day played: ${world.meta.date}`);
  if (s < seasons - 1) {
    playUntil(world, simulator, () => false, 1); // roll over
    const rec = world.history[world.history.length - 1];
    for (const m of rec?.moves ?? []) console.log(`  ${m.how.padEnd(9)} ${world.clubs[m.clubId].name}: ${m.from} → ${m.to}`);
  }
}
