/**
 * Sackings check: simulates seasons on the real world and reports, per league and season,
 * in-season and summer sackings, the league position at the time and the month.
 *   npx tsx scripts/sim-managers.ts [seasons] [engine]
 */
import { readFileSync, existsSync } from "node:fs";
import { setManagerData } from "../src/engine/managers";
import { newGame, playUntil, seasonComplete, playDay } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 2);
const sim = process.argv[3] === "engine" ? engineSimulator : fakeSimulator;
if (existsSync("public/data/managers.json")) setManagerData(JSON.parse(readFileSync("public/data/managers.json", "utf8")));
const snap = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 11 });
const leagueOf = new Map<string, string>();

for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  for (const l of world.leagues) for (const c of l.clubIds) leagueOf.set(c, l.id);
  playUntil(world, sim, seasonComplete, 420);
  const inSeason = (world.managerMoves ?? []).filter((m) => m.season === season && m.how === "sacked");
  playDay(world, sim); // the summer verdicts
  const summer = (world.managerMoves ?? []).filter((m) => m.season === season && m.how === "sacked").length - inSeason.length;
  const per: Record<string, number> = {};
  for (const m of inSeason) per[leagueOf.get(m.clubId)!] = (per[leagueOf.get(m.clubId)!] ?? 0) + 1;
  // Serial sackers: clubs that went through two or more managers this season.
  const byClub: Record<string, number> = {};
  for (const m of inSeason) byClub[m.clubId] = (byClub[m.clubId] ?? 0) + 1;
  const twice = Object.values(byClub).filter((n) => n >= 2);
  console.log(`   clubs with 2+ in-season sackings ${twice.length} (3+ ${twice.filter((n) => n >= 3).length}), share of sackings at them ${(twice.reduce((a, b) => a + b, 0) / Math.max(1, inSeason.length)).toFixed(2)}`);
  const months: Record<string, number> = {};
  for (const m of inSeason) months[m.date.slice(5, 7)] = (months[m.date.slice(5, 7)] ?? 0) + 1;
  const pos = inSeason.map((m) => m.position ?? 0);
  const n = (id: string) => world.leagues.find((l) => l.id === leagueOf.get(id))!.clubIds.length;
  const bottom3 = inSeason.filter((m) => (m.position ?? 0) > n(m.clubId) - 3).length;
  const topHalf = inSeason.filter((m) => (m.position ?? 99) <= n(m.clubId) / 2).length;
  const poached = (world.managerMoves ?? []).filter((m) => m.season === season && m.how === "poached").length;
  console.log(`${season}: in-season sackings ${inSeason.length} ${JSON.stringify(per)} · summer ${summer} · poached ${poached}`);
  console.log(`   bottom three ${bottom3}, top half ${topHalf}, mean position ${(pos.reduce((a, b) => a + b, 0) / Math.max(1, pos.length)).toFixed(1)} · months ${JSON.stringify(months)}`);
}
const free = Object.values(world.managers ?? {}).filter((m) => !m.clubId && !m.retired).length;
console.log(`free agents now ${free}`);
