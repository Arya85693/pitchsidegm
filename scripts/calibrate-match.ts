/**
 * Phase 2 calibration check.
 *   npx tsx scripts/calibrate-match.ts [matches]
 *
 * 1. Evenly matched teams (both ~75 overall): league averages against real ranges.
 * 2. A stronger home team (+8 overall) and a stronger away team: how often the better side wins.
 * 3. Several strength levels (60, 70, 80) to check the averages hold across leagues.
 */
import { formatTable, runCalibration } from "../src/engine/match/calibration";

const n = Number(process.argv[2] ?? 10000);

console.log(`\nEven teams (75 v 75), ${n} matches\n`);
const even = runCalibration(n, 75, 75, 1);
console.log(formatTable(even));
console.log(`\nExtra: injuries/match ${even.injuriesPerMatch.toFixed(2)}, time per match ${even.msPerMatch.toFixed(2)} ms\n`);

const m = Math.max(2000, Math.round(n / 4));
const strongHome = runCalibration(m, 83, 75, 2);
const strongAway = runCalibration(m, 75, 83, 3);
const strongWin = (strongHome.homeWin + strongAway.awayWin) / 2;
console.log(`Stronger side (+8 overall), ${m} matches each way`);
console.log(`| Case                 | Better side wins | Draw  | Better side loses |`);
console.log(`|----------------------|------------------|-------|-------------------|`);
console.log(`| Better team at home  | ${(strongHome.homeWin * 100).toFixed(1).padStart(15)}% | ${(strongHome.draw * 100).toFixed(1)}% | ${(strongHome.awayWin * 100).toFixed(1).padStart(16)}% |`);
console.log(`| Better team away     | ${(strongAway.awayWin * 100).toFixed(1).padStart(15)}% | ${(strongAway.draw * 100).toFixed(1)}% | ${(strongAway.homeWin * 100).toFixed(1).padStart(16)}% |`);
console.log(`| Average (target 48-70%; real 8-11 gap: 70%) | ${(strongWin * 100).toFixed(1)}% |\n`);

console.log(`Different league levels, ${m} matches each`);
console.log(`| Level | Goals | Home | Draw | Away | Shots | xG |`);
console.log(`|-------|-------|------|------|------|-------|----|`);
for (const lvl of [60, 70, 80]) {
  const r = runCalibration(m, lvl, lvl, 10 + lvl);
  console.log(`| ${lvl} | ${r.goalsPerMatch.toFixed(2)} | ${(r.homeWin * 100).toFixed(1)}% | ${(r.draw * 100).toFixed(1)}% | ${(r.awayWin * 100).toFixed(1)}% | ${r.shotsPerTeam.toFixed(1)} | ${r.xgPerTeam.toFixed(2)} |`);
}
