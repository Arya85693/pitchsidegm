/**
 * Surprise scorers: each top-flight league's top 5 scorers per season, with their value rank
 * among the league's players before the season and whether they had just joined the club.
 * Real top five leagues 2013/14-2025/26: 24% of top-5 scorers were valued outside their
 * league's top 100 before the season, 11% outside the top 200; about a third of those had just
 * moved (Füllkrug, Balogun), the rest had a career year where they were (Chris Wood 2024/25,
 * Vardy 2015/16).
 *
 *   npx tsx scripts/sim-scorers.ts [seasons=2]
 */
import { readFileSync } from "node:fs";
import { newGame, playUntil, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 2);
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 2026 });
const rows: { rank: number; of: number; moved: boolean; name: string; goals: number; league: string; season: string }[] = [];

for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  // Value rank before the season, among each top-flight league's players.
  const rankIn = new Map<string, Map<string, number>>();
  for (const league of world.leagues.filter((l) => l.tier === 1)) {
    const ps = Object.values(world.players).filter((p) => !p.retired && p.clubId && league.clubIds.includes(p.clubId));
    rankIn.set(league.id, new Map([...ps].sort((a, b) => b.value - a.value).map((p, i) => [p.id, i + 1])));
  }
  playUntil(world, engineSimulator, seasonComplete, 420);
  for (const league of world.leagues.filter((l) => l.tier === 1)) {
    const ranks = rankIn.get(league.id)!;
    const scorers = (Object.values(world.players) as Player[])
      .map((p) => ({ p, goals: p.stats.filter((x) => x.season === season && x.competitionId === league.id).reduce((n, x) => n + x.goals, 0) }))
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 5);
    for (const { p, goals } of scorers) {
      rows.push({ rank: ranks.get(p.id) ?? 999, of: ranks.size, moved: !ranks.has(p.id) || p.joined >= `${season.slice(0, 4)}-05-15`, name: p.name, goals, league: league.name, season });
    }
  }
  if (s < seasons - 1) playUntil(world, engineSimulator, (w) => w.meta.season !== season && w.meta.date >= `${Number(season.slice(0, 4)) + 1}-08-01`, 120);
}
for (const cut of [50, 100, 200]) {
  const sel = rows.filter((r) => r.rank > cut);
  console.log(`top-5 scorers valued outside their league's top ${cut} before the season: ${sel.length} of ${rows.length} (${Math.round((100 * sel.length) / rows.length)}%); just moved ${sel.filter((r) => r.moved).length}`);
}
console.log("real 2013/14-2025/26: outside top 50 38%, top 100 24%, top 200 11%");
for (const r of [...rows].sort((a, b) => b.rank - a.rank).slice(0, 15)) console.log(`  ${r.season} ${r.league}: ${r.name} ${r.goals} goals, value rank #${r.rank} of ${r.of}${r.moved ? " · new signing" : ""}`);
