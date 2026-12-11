/**
 * Prospects and stars check: how today's top prospects and prime stars turn out over several
 * seasons with the real match engine, injuries included. Some prospects make it, some are held
 * back by injuries, some stall with no injury at all; some stars lose a step after a long injury,
 * a very few retire.
 *
 *   npx tsx scripts/sim-prospects.ts [seasons=5] [seed=7]
 */
import { readFileSync } from "node:fs";
import { newGame, playDay, seasonComplete } from "../src/engine/season";
import { engineSimulator } from "../src/engine/sim-adapter";
import { ageOn, overall } from "../src/engine/ratings";
import type { Player, WorldSnapshot } from "../src/engine/types";

const seasons = Number(process.argv[2] ?? 5);
const seed = Number(process.argv[3] ?? 7);
const snap = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const world = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
const start = world.meta.date;

interface Track { id: string; name: string; age: number; ovr: number; pot: number; best: number; longInjuries: number; daysOut: number; setbacks: number; seasonsSlumped: number; retired?: string }
const prospects: Track[] = [];
const stars: Track[] = [];
for (const p of Object.values(world.players)) {
  if (!p.clubId) continue;
  const age = ageOn(p.birthDate, start);
  const t = { id: p.id, name: p.name, age, ovr: overall(p), pot: p.potential, best: overall(p), longInjuries: 0, daysOut: 0, setbacks: 0, seasonsSlumped: 0 };
  if (age <= 20 && p.potential >= 82) prospects.push(t);
  else if (age >= 24 && age <= 29 && overall(p) >= 83) stars.push(t);
}
const tracked = [...prospects, ...stars];
const seen = new Set<string>();
let forcedRetirements = 0, neverSame = 0;
let worst = { fit: 99, club: "", date: "", squad: 0 };
function crisisCheck(): void {
  const by = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) if (p.clubId) (by.get(p.clubId) ?? by.set(p.clubId, []).get(p.clubId)!).push(p);
  for (const [cid, squad] of by) {
    const fit = squad.filter((p) => !p.injury || p.injury.until <= world.meta.date).length;
    if (fit < worst.fit) worst = { fit, club: world.clubs[cid]?.name ?? cid, date: world.meta.date, squad: squad.length };
  }
}

for (let s = 0; s < seasons; s++) {
  const t0 = Date.now();
  for (let guard = 0; guard < 430; guard++) {
    if (seasonComplete(world)) {
      for (const p of Object.values(world.players)) {
        if (p.medical?.setback) { neverSame++; const t = tracked.find((x) => x.id === p.id); if (t) t.setbacks++; }
        if (p.medical?.retiring && !p.retired) forcedRetirements++;
      }
      playDay(world, engineSimulator);
      break;
    }
    if (guard % 7 === 0) crisisCheck();
    playDay(world, engineSimulator);
  }
  for (const t of tracked) {
    const p = world.players[t.id] as Player | undefined;
    if (!p) continue;
    t.best = Math.max(t.best, overall(p));
    if ((p.seasonForm ?? 1) < 0.975) t.seasonsSlumped++;
    if (p.retired && !t.retired) t.retired = p.leftFor;
    for (const r of p.medical?.log ?? []) {
      const key = `${p.id}|${r.from}`;
      if (seen.has(key) || r.from < start) continue;
      seen.add(key);
      t.daysOut += r.days;
      if (r.days >= 120) t.longInjuries++;
    }
  }
  console.log(`season ${s + 1} done in ${Math.round((Date.now() - t0) / 1000)} s (now ${world.meta.season})`);
}

const pct = (x: number, n: number) => `${n ? Math.round((100 * x) / n) : 0}%`;
const outcome = (t: Track) => (t.best >= t.pot - 2 ? "made it" : t.best >= t.pot - 7 ? "fell a little short" : "fell well short");
console.log(`\nTop prospects (20 or under, potential 82+): ${prospects.length}, after ${seasons} seasons:`);
for (const [label, g] of [["all", prospects], ["a long injury (120+ days)", prospects.filter((t) => t.longInjuries > 0)], ["no long injury", prospects.filter((t) => t.longInjuries === 0)]] as [string, Track[]][]) {
  const c: Record<string, number> = { "made it": 0, "fell a little short": 0, "fell well short": 0 };
  for (const t of g) c[outcome(t)]++;
  console.log(`  ${label} (${g.length}): made it ${pct(c["made it"], g.length)}, a little short ${pct(c["fell a little short"], g.length)}, well short ${pct(c["fell well short"], g.length)}`);
}
const examples = (label: string, list: Track[]) => console.log(`  ${label}: ` + list.slice(0, 6).map((t) => `${t.name} (${t.ovr}/${t.pot} -> best ${t.best}${t.longInjuries ? `, ${t.longInjuries} long injur${t.longInjuries > 1 ? "ies" : "y"}` : ""})`).join("; "));
examples("made it", prospects.filter((t) => outcome(t) === "made it").sort((a, b) => b.best - a.best));
examples("held back by injury", prospects.filter((t) => t.longInjuries > 0 && outcome(t) !== "made it"));
examples("stalled with no long injury", prospects.filter((t) => t.longInjuries === 0 && outcome(t) === "fell well short"));

console.log(`\nPrime stars (24-29, overall 83+): ${stars.length}`);
const days = stars.map((t) => t.daysOut / seasons).sort((a, b) => a - b);
console.log(`  days out a season: median ${Math.round(days[Math.floor(days.length / 2)])}, most-injured fifth ${Math.round(days[Math.floor(days.length * 0.8)])}+`);
console.log(`  with a long injury: ${pct(stars.filter((t) => t.longInjuries > 0).length, stars.length)}; "never the same": ${stars.filter((t) => t.setbacks > 0).length}; a slump season: ${pct(stars.filter((t) => t.seasonsSlumped > 0).length, stars.length)}`);
examples("most days out", [...stars].sort((a, b) => b.daysOut - a.daysOut));
console.log(`\nWorst injury crisis: ${worst.club} with ${worst.fit} fit of ${worst.squad} on ${worst.date} (user club: ${world.clubs[world.meta.userClubId].name})`);
console.log(`\nWhole game: "never the same" after long injuries ${neverSame}; forced to retire ${forcedRetirements} (${(forcedRetirements / seasons).toFixed(1)} a season)`);
