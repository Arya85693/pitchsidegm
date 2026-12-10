/**
 * Fit the market-value formula (src/engine/value.ts) to the real values in world.json
 * by least squares on log(value), with one price level per league. Run again whenever the
 * data changes.
 *
 *   npx tsx scripts/fit-values.ts
 */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import type { WorldSnapshot } from "../src/engine/types";
import { VALUE_MODEL, modelValue } from "../src/engine/value";

const w = JSON.parse(readFileSync(process.env.WORLD ?? "public/data/world.json", "utf8")) as WorldSnapshot;
const leagueOf = new Map(w.clubs.map((c) => [c.id, c.leagueId]));
const leagues = [...new Set(w.clubs.map((c) => c.leagueId))].sort();
const rows = w.players
  .filter((p) => p.clubId && p.value > 0 && leagueOf.has(p.clubId))
  .map((p) => {
    const age = ageOn(p.birthDate, w.version);
    const ovr = overall(p);
    const league = leagueOf.get(p.clubId!)!;
    const dummies = leagues.map((l) => (l === league ? 1 : 0));
    return { p, age, ovr, league, y: Math.log(p.value), x: [ovr, (age - 27) ** 2, Math.max(0, age - 29), Math.max(0, p.potential - ovr), ...dummies] };
  });
const k = rows[0].x.length;
const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
for (const r of rows) for (let i = 0; i < k; i++) { A[i][k] += r.x[i] * r.y; for (let j = 0; j < k; j++) A[i][j] += r.x[i] * r.x[j]; }
for (let i = 0; i < k; i++) {
  let piv = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
  [A[i], A[piv]] = [A[piv], A[i]];
  for (let r = 0; r < k; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= k; c++) A[r][c] -= f * A[i][c]; }
}
const b = A.map((r, i) => r[k] / r[i]);
const mean = rows.reduce((s, r) => s + r.y, 0) / rows.length;
let ssr = 0, sst = 0;
for (const r of rows) { const pr = r.x.reduce((s, v, i) => s + v * b[i], 0); ssr += (r.y - pr) ** 2; sst += (r.y - mean) ** 2; }
console.log(`n=${rows.length} R2=${(1 - ssr / sst).toFixed(3)}`);
// The intercept is the player-weighted average league; each league's price is its distance from it.
const levels = leagues.map((l, i) => ({ l, b: b[4 + i], n: rows.filter((r) => r.league === l).length }));
const intercept = levels.reduce((s, x) => s + x.b * x.n, 0) / rows.length;
console.log(`intercept ${intercept.toFixed(5)} perOverall ${b[0].toFixed(5)} agePrimeSquared ${b[1].toFixed(5)} perYearOver29 ${b[2].toFixed(5)} perGrowthPoint ${b[3].toFixed(5)}`);
console.log("leaguePrice", Object.fromEntries(levels.map((x) => [x.l, +Math.exp(x.b - intercept).toFixed(2)])));

// How the model currently in value.ts compares, for the best players.
const top = [...rows].sort((a, b2) => b2.p.value - a.p.value).slice(0, 8);
for (const r of top) {
  console.log(`${r.p.name.padEnd(24)} ovr ${r.ovr} age ${r.age} real €${(r.p.value / 1e6).toFixed(0)}M  model(now) €${(modelValue(r.ovr, r.age, r.p.potential, r.league) / 1e6).toFixed(0)}M`);
}
console.log("current", VALUE_MODEL);
