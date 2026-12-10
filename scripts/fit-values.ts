/**
 * Fit the market-value formula (src/engine/value.ts) to the real values in world.json
 * by least squares on log(value). Run again whenever the data changes.
 *
 *   npx tsx scripts/fit-values.ts
 */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import type { WorldSnapshot } from "../src/engine/types";
import { VALUE_MODEL, modelValue } from "../src/engine/value";

const w = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const rows = w.players
  .filter((p) => p.clubId && p.value > 0)
  .map((p) => {
    const age = ageOn(p.birthDate, w.version);
    const ovr = overall(p);
    return { p, age, ovr, y: Math.log(p.value), x: [1, ovr, (age - 27) ** 2, Math.max(0, age - 29), Math.max(0, p.potential - ovr)] };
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
console.log(`intercept ${b[0].toFixed(5)} perOverall ${b[1].toFixed(5)} agePrimeSquared ${b[2].toFixed(5)} perYearOver29 ${b[3].toFixed(5)} perGrowthPoint ${b[4].toFixed(5)}`);

// How the model currently in value.ts compares, for the best players.
const top = [...rows].sort((a, b2) => b2.p.value - a.p.value).slice(0, 8);
for (const r of top) {
  console.log(`${r.p.name.padEnd(24)} ovr ${r.ovr} age ${r.age} real €${(r.p.value / 1e6).toFixed(0)}M  model(now) €${(modelValue(r.ovr, r.age, r.p.potential) / 1e6).toFixed(0)}M`);
}
console.log("current", VALUE_MODEL);
