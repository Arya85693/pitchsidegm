/**
 * Injury check: plays seasons with the real match engine and compares injuries with the real
 * figures (docs/Injury Report.md): injuries per club-season, the match/training split, how long
 * they last, the type mix, recurrences, share of the squad out, and whether injury-prone and
 * overused players get hurt more.
 *
 *   npx tsx scripts/sim-injuries.ts [seasons=1] [seed=7]
 */
import { readFileSync } from "node:fs";
import { daysBetween } from "../src/engine/calendar";
import { INJURY_TUNING, isMuscle } from "../src/engine/injuries";
import { newGame, playDay, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 1);
const seed = Number(process.argv[3] ?? 7);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });

const REAL = {
  perClubSeason: 44.6, matchShare: 0.5, bands: [0.37, 0.43, 0.2], muscleShare: 0.44, hamstringShare: 0.2,
  hamstringPerSquad: 8, squadOut: 0.11, hamstringRecurrence: 0.12, pairRatio: 1.83,
};

interface Hit { id: string; date: string; type: string; description: string; days: number; match: boolean; recurrence: boolean; tier: number; fragility: number; load: number }
const allHits: Hit[] = [];
const tierOf = new Map<string, number>();
for (const l of world.leagues) for (const c of l.clubIds) tierOf.set(c, l.tier);
let outSum = 0, squadSum = 0, daysCounted = 0;
const exposure = new Map<string, number>(); // player-days at a club
const before = new Map<string, string | undefined>();
const apps: Record<string, number> = {};
const loadBand = (l: number) => (l < 120 ? "<120" : l < 200 ? "120-200" : l < 260 ? "200-260" : "260+");

for (let s = 0; s < seasons; s++) {
  const t0 = Date.now();
  let guard = 0;
  while (!seasonComplete(world) && guard++ < 420) {
    const date = world.meta.date;
    for (const p of Object.values(world.players)) before.set(p.id, p.injury?.since === date ? "x" : p.injury?.until);
    const loads = new Map(Object.values(world.players).map((p) => [p.id, p.medical?.load ?? 0]));
    const report = playDay(world, engineSimulator);
    for (const fid of report.played) {
      for (const pid of Object.keys(world.results[fid]?.ratings ?? {})) {
        const b = loadBand(loads.get(pid) ?? 0);
        apps[b] = (apps[b] ?? 0) + 1;
      }
    }
    let out = 0, squad = 0;
    for (const p of Object.values(world.players)) {
      if (!p.clubId || p.retired) continue;
      squad++;
      exposure.set(p.id, (exposure.get(p.id) ?? 0) + 1);
      const inj = p.injury;
      if (inj && inj.until > date) out++;
      if (inj?.since === date && before.get(p.id) !== inj.until) {
        const log = p.medical?.log ?? [];
        const prev = log.length >= 2 ? log[log.length - 2] : null;
        const recurrence = !!prev && prev.type === inj.type && daysBetween(prev.from, date) - prev.days <= INJURY_TUNING.reinjuryDays;
        allHits.push({
          id: p.id, date, type: inj.type ?? "other", description: inj.description, days: daysBetween(date, inj.until), match: !!inj.fixtureId,
          recurrence, tier: tierOf.get(p.clubId) ?? 1, fragility: p.medical?.fragility ?? 1, load: loads.get(p.id) ?? 0,
        });
      }
    }
    const md = date.slice(5);
    if (md >= "09-01" || md <= "05-15") { outSum += out; squadSum += squad; daysCounted++; }
  }
  console.log(`season ${world.meta.season} played in ${Math.round((Date.now() - t0) / 1000)} s`);
  if (s < seasons - 1) playDay(world, engineSimulator);
}

const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
const illnesses = allHits.filter((x) => x.type === "illness");
const hits = allHits.filter((x) => x.type !== "illness");
const clubs = Object.values(world.clubs);
for (const tier of [1, 2]) {
  const n = clubs.filter((c) => tierOf.get(c.id) === tier).length * seasons;
  const h = hits.filter((x) => x.tier === tier);
  console.log(`tier ${tier}: ${(h.length / n).toFixed(1)} injuries per club-season (real top flight ${REAL.perClubSeason}); ` +
    `match ${pct(h.filter((x) => x.match).length / h.length)} (real ~${pct(REAL.matchShare)}); ` +
    `hamstrings per club ${(h.filter((x) => x.type === "hamstring").length / n).toFixed(1)} (real ~${REAL.hamstringPerSquad})`);
}
console.log(`illness: ${(illnesses.length / (clubs.length * seasons)).toFixed(1)} absences per club-season, median ${illnesses.map((x) => x.days).sort((a, b) => a - b)[Math.floor(illnesses.length / 2)] ?? 0} days`);
const days = hits.map((x) => x.days);
const band = (lo: number, hi: number) => days.filter((d) => d >= lo && d <= hi).length / days.length;
console.log(`lay-offs: <=7 days ${pct(band(0, 7))}, 8-28 ${pct(band(8, 28))}, >28 ${pct(band(29, 9999))} (real ${REAL.bands.map(pct).join(" / ")}); ` +
  `median ${days.sort((a, b) => a - b)[Math.floor(days.length / 2)]} days; >90 days ${pct(band(91, 9999))}`);
{
  // What fans see: public injury records, top five leagues 2020/21-2024/25 (absences per club-season).
  const top = hits.filter((x) => x.tier === 1);
  const n = clubs.filter((c) => tierOf.get(c.id) === 1).length * seasons;
  const per = (lo: number, hi: number) => (top.filter((x) => x.days >= lo && x.days <= hi).length / n).toFixed(1);
  console.log(`top flights per club-season: 1-7 days ${per(1, 7)} (public 4.8), 8-10 ${per(8, 10)} (2.7), 11-28 ${per(11, 28)} (10.0), 29+ ${per(29, 9999)} (10.9)`);
}
const types: Record<string, number> = {};
for (const x of hits) types[x.type] = (types[x.type] ?? 0) + 1;
console.log("types: " + Object.entries(types).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v / hits.length)}`).join(", "));
const names: Record<string, number[]> = {};
for (const x of allHits) (names[x.description] ??= []).push(x.days);
console.log(`${Object.keys(names).length} different diagnoses: ` + Object.entries(names).sort((a, b) => b[1].length - a[1].length)
  .map(([k, v]) => `${k} ${v.length} (${v.sort((a, b) => a - b)[Math.floor(v.length / 2)]}d)`).join(", "));
console.log(`muscle share ${pct(hits.filter((x) => isMuscle(x.type as never)).length / hits.length)} (real ~${pct(REAL.muscleShare)})`);
const ham = hits.filter((x) => x.type === "hamstring");
console.log(`hamstring recurrences ${pct(ham.filter((x) => x.recurrence).length / Math.max(1, ham.length))} (real ~${pct(REAL.hamstringRecurrence)} within two months)`);
console.log(`squad out injured on an average day (Sep-May): ${pct(outSum / Math.max(1, squadSum))} (real ~${pct(REAL.squadOut)})`);

// Proneness: injuries per player-season by fragility quartile.
const players = Object.values(world.players).filter((p) => (exposure.get(p.id) ?? 0) > 200);
const per = (p: Player) => hits.filter((x) => x.id === p.id).length / ((exposure.get(p.id) ?? 1) / 365);
const byFrag = [...players].sort((a, b) => (a.medical?.fragility ?? 1) - (b.medical?.fragility ?? 1));
const q = (i: number) => byFrag.slice(Math.floor(i * byFrag.length / 4), Math.floor((i + 1) * byFrag.length / 4));
console.log("injuries per player-season by fragility quartile: " + [0, 1, 2, 3].map((i) => {
  const g = q(i);
  return (g.reduce((n, p) => n + per(p), 0) / g.length).toFixed(2);
}).join(" / "));
// Overuse: match injuries for players carrying a heavy workload going in.
const matchHits = hits.filter((x) => x.match);
const bandHits: Record<string, number> = {};
for (const x of matchHits) bandHits[loadBand(x.load)] = (bandHits[loadBand(x.load)] ?? 0) + 1;
console.log("match injuries per 100 appearances by workload going in (minutes, fading): " +
  ["<120", "120-200", "200-260", "260+"].map((b) => `${b}: ${(100 * (bandHits[b] ?? 0) / Math.max(1, apps[b] ?? 0)).toFixed(2)} (${apps[b] ?? 0} apps)`).join(", "));
// Long injuries and what they cost.
const all = Object.values(world.players);
console.log(`long injuries (120+ days): ${hits.filter((x) => x.days >= 120).length}; ` +
  `"never the same" pending: ${all.filter((p) => (p.medical?.setback ?? 0) > 0).length}; ` +
  `forced to retire: ${all.filter((p) => p.medical?.retiring || (p.retired && p.medical?.retiring)).length}`);
