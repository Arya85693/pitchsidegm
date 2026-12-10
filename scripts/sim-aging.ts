/**
 * Aging check: run many seasons and compare who still plays at 30+, 33+ and 35+ with the
 * real big-5 figures (2012/13-2025/26, see docs/Player Ratings Report.md).
 *
 *   WORLD=public/data/world.json npx tsx scripts/sim-aging.ts [seasons=12]
 */
import { readFileSync } from "node:fs";
import { ageOn } from "../src/engine/ratings";
import { newGame, playDay, playUntil, seasonComplete } from "../src/engine/season";
import { fakeSimulator } from "../src/engine/testing/synthetic";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 12);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 11 });
const topTier = new Set(world.leagues.filter((l) => l.tier === 1).map((l) => l.id));

const GROUP: Record<string, string> = {
  GK: "GK", CB: "CB", LB: "FB", RB: "FB", LWB: "FB", RWB: "FB", DM: "CM", CM: "CM",
  AM: "W/AM", LM: "W/AM", RM: "W/AM", LW: "W/AM", RW: "W/AM", ST: "ST",
};
// Real targets: share of top-flight minutes by age, and share of 29-year-old regulars still regulars.
const REAL_SHARE: Record<string, [number, number, number]> = {
  all: [23.5, 8, 3], GK: [41.2, 19.3, 8.8], CB: [26.1, 8.9, 3.5], ST: [24.6, 9.3, 3.8],
  FB: [21.5, 5.8, 1.6], CM: [21.4, 6.4, 1.7], "W/AM": [16.1, 4.2, 1.3],
};
const REAL_SURVIVAL: Record<number, number> = { 31: 58, 33: 32, 35: 14, 37: 5 };

/** Top-flight minutes per player per finished season, with the player's age that season. */
const log: { season: number; id: string; age: number; group: string; minutes: number }[] = [];
function record(s: number, season: string) {
  const start = Number(season.slice(0, 4));
  for (const p of Object.values(world.players) as Player[]) {
    const minutes = p.stats.filter((r) => r.season === season && topTier.has(r.competitionId)).reduce((n, r) => n + r.minutes, 0);
    if (minutes <= 0) continue;
    log.push({ season: s, id: p.id, age: ageOn(p.birthDate, `${start + 1}-01-01`), group: GROUP[p.positions[0]] ?? "CM", minutes });
  }
}

for (let s = 0; s < seasons; s++) {
  const season = world.meta.season;
  playUntil(world, fakeSimulator, seasonComplete, 420);
  record(s, season);
  playDay(world, fakeSimulator); // summer: development, retirements, intake
  const rows = log.filter((r) => r.season === s);
  const total = rows.reduce((n, r) => n + r.minutes, 0);
  const share = (a: number) => ((100 * rows.filter((r) => r.age >= a).reduce((n, r) => n + r.minutes, 0)) / total).toFixed(1);
  const u23 = ((100 * rows.filter((r) => r.age <= 23).reduce((n, r) => n + r.minutes, 0)) / total).toFixed(1);
  console.log(`${season}: minutes to 30+ ${share(30)}%, 33+ ${share(33)}%, 23 and under ${u23}%`);
}
// Minutes share by age, simulated seasons after a three-season burn-in vs real.
const late = log.filter((r) => r.season >= 3);
console.log("share of top-flight minutes, sim (real):    30+          33+          35+");
for (const g of Object.keys(REAL_SHARE)) {
  const rows = g === "all" ? late : late.filter((r) => r.group === g);
  const total = rows.reduce((n, r) => n + r.minutes, 0);
  const share = (a: number) => (100 * rows.filter((r) => r.age >= a).reduce((n, r) => n + r.minutes, 0)) / total;
  const [r30, r33, r35] = REAL_SHARE[g];
  console.log(`  ${g.padEnd(5)} ${share(30).toFixed(1).padStart(5)} (${r30})   ${share(33).toFixed(1).padStart(5)} (${r33})   ${share(35).toFixed(1).padStart(5)} (${r35})`);
}

// Survival: regulars (1,500+ minutes) at 29, still 900+ minutes at 31/33/35/37.
const byKey = new Map(log.map((r) => [`${r.id}:${r.season}`, r]));
const line: string[] = [];
for (const later of [31, 33, 35, 37]) {
  const gap = later - 29;
  const base = log.filter((r) => r.age === 29 && r.minutes >= 1500 && r.season + gap < seasons);
  if (base.length < 20) continue;
  const kept = base.filter((r) => (byKey.get(`${r.id}:${r.season + gap}`)?.minutes ?? 0) >= 900).length;
  line.push(`${later}: ${((100 * kept) / base.length).toFixed(0)}% (real ${REAL_SURVIVAL[later]}%, n ${base.length})`);
}
console.log("regulars at 29 still regulars at", line.join(" · "));
