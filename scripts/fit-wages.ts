/**
 * Fit the market-wage formula (src/engine/transfers/pricing.ts) to the wages in
 * world.json by least squares on log(wage). Run again whenever the data changes.
 *
 *   npx tsx scripts/fit-wages.ts
 */
import { readFileSync } from "node:fs";
import { ageOn, overall } from "../src/engine/ratings";
import type { WorldSnapshot } from "../src/engine/types";

const w = JSON.parse(readFileSync("public/data/world.json", "utf8")) as WorldSnapshot;
const clubs = Object.fromEntries(w.clubs.map((c) => [c.id, c]));
const leagues = ["eng1", "esp1", "ger1", "ita1", "fra1"];
const rows = w.players
  .filter((p) => p.clubId && p.contract.wage > 0)
  .map((p) => {
    const c = clubs[p.clubId!];
    const age = ageOn(p.birthDate, w.version);
    return { y: Math.log(p.contract.wage), x: [1, overall(p), Math.max(0, age - 30), c.reputation, ...leagues.slice(1).map((l) => (c.leagueId === l ? 1 : 0))] };
  });
const k = rows[0].x.length;
const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
for (const r of rows) for (let i = 0; i < k; i++) { A[i][k] += r.x[i] * r.y; for (let j = 0; j < k; j++) A[i][j] += r.x[i] * r.x[j]; }
for (let i = 0; i < k; i++) {
  let p = i; for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
  [A[i], A[p]] = [A[p], A[i]];
  for (let r = 0; r < k; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= k; c++) A[r][c] -= f * A[i][c]; }
}
const b = A.map((r, i) => r[k] / r[i]);
const mean = rows.reduce((s, r) => s + r.y, 0) / rows.length;
let ssr = 0, sst = 0;
for (const r of rows) { const p = r.x.reduce((s, v, i) => s + v * b[i], 0); ssr += (r.y - p) ** 2; sst += (r.y - mean) ** 2; }
console.log(`n=${rows.length} R2=${(1 - ssr / sst).toFixed(3)}`);
console.log(`intercept ${b[0].toFixed(4)} perOverall ${b[1].toFixed(4)} perYearOver30 ${b[2].toFixed(4)} perReputation ${b[3].toFixed(4)}`);
console.log("league offsets", Object.fromEntries(leagues.map((l, i) => [l, i === 0 ? 0 : +b[3 + i].toFixed(4)])));
