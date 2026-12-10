/**
 * Calibration: play many matches between synthetic teams and compare the averages with
 * real top-five-league numbers. Used by scripts/calibrate-match.ts (10,000 matches) and
 * by the tests (a smaller sample).
 */
import { playMatch } from "./engine";
import { makeSheet } from "./testkit";
import { hashSeed } from "../rng";
import type { Tactics } from "../types";

/**
 * A spread of playing styles in the same proportions as the real clubs in
 * public/data/world.json (mostly 4-2-3-1 / 3-4-3 / 4-3-3, balanced or attacking).
 */
const STYLES: Tactics[] = [
  { formation: "4-2-3-1", mentality: "attacking", pressing: "high", tempo: "normal", width: "normal" },
  { formation: "4-2-3-1", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "3-4-3", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "4-3-3", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "4-2-3-1", mentality: "attacking", pressing: "high", tempo: "normal", width: "normal" },
  { formation: "4-4-2", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "3-4-3", mentality: "attacking", pressing: "high", tempo: "normal", width: "normal" },
  { formation: "3-5-2", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "4-2-3-1", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
  { formation: "4-1-4-1", mentality: "defensive", pressing: "medium", tempo: "normal", width: "normal" },
];

export interface CalibrationStats {
  matches: number;
  goalsPerMatch: number;
  homeWin: number;
  draw: number;
  awayWin: number;
  shotsPerTeam: number;
  shotsOnTargetPerTeam: number;
  xgPerTeam: number;
  possessionSpread: number; // average |home possession - 50|
  passesPerTeam: number;
  passAccuracy: number;
  cornersPerTeam: number;
  foulsPerTeam: number;
  yellowsPerMatch: number;
  redsPerMatch: number;
  penaltiesPerMatch: number;
  injuriesPerMatch: number;
  meanRating: number;
  msPerMatch: number;
}

/** Play `n` matches between teams at `homeLevel` and `awayLevel`. */
export function runCalibration(n: number, homeLevel = 75, awayLevel = 75, seed = 1): CalibrationStats {
  let goals = 0, hw = 0, dr = 0, aw = 0, shots = 0, sot = 0, xg = 0, poss = 0, passes = 0, acc = 0;
  let corners = 0, fouls = 0, yellows = 0, reds = 0, pens = 0, injuries = 0, ratingSum = 0, ratingN = 0;
  // A pool of squads so results do not hinge on one random squad.
  const pool = 20;
  const homes = Array.from({ length: pool }, (_, i) => makeSheet(`h${i}_`, homeLevel, hashSeed("home", seed, i), STYLES[i % STYLES.length]));
  const aways = Array.from({ length: pool }, (_, i) => makeSheet(`a${i}_`, awayLevel, hashSeed("away", seed, i), STYLES[(i + 3) % STYLES.length]));
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const r = playMatch({ home: homes[i % pool], away: aways[(i * 7 + 3) % pool], seed: hashSeed(seed, i) });
    goals += r.homeGoals + r.awayGoals;
    if (r.homeGoals > r.awayGoals) hw++; else if (r.homeGoals === r.awayGoals) dr++; else aw++;
    shots += r.home.shots + r.away.shots;
    sot += r.home.shotsOnTarget + r.away.shotsOnTarget;
    xg += r.home.xg + r.away.xg;
    poss += Math.abs(r.home.possession - 50);
    passes += r.home.passes + r.away.passes;
    acc += r.home.passAccuracy + r.away.passAccuracy;
    corners += r.home.corners + r.away.corners;
    fouls += r.home.fouls + r.away.fouls;
    yellows += r.home.yellow + r.away.yellow;
    reds += r.home.red + r.away.red;
    pens += r.events.filter((e) => e.type === "penalty_goal" || e.type === "penalty_miss").length;
    injuries += r.injuries.length;
    for (const p of r.players) { ratingSum += p.rating; ratingN++; }
  }
  const ms = performance.now() - t0;
  return {
    matches: n,
    goalsPerMatch: goals / n,
    homeWin: hw / n,
    draw: dr / n,
    awayWin: aw / n,
    shotsPerTeam: shots / (2 * n),
    shotsOnTargetPerTeam: sot / (2 * n),
    xgPerTeam: xg / (2 * n),
    possessionSpread: poss / n,
    passesPerTeam: passes / (2 * n),
    passAccuracy: acc / (2 * n),
    cornersPerTeam: corners / (2 * n),
    foulsPerTeam: fouls / (2 * n),
    yellowsPerMatch: yellows / n,
    redsPerMatch: reds / n,
    penaltiesPerMatch: pens / n,
    injuriesPerMatch: injuries / n,
    meanRating: ratingSum / ratingN,
    msPerMatch: ms / n,
  };
}

export interface Target {
  key: keyof CalibrationStats;
  label: string;
  lo: number;
  hi: number;
  pct?: boolean;
}

/**
 * Ranges for the synthetic, evenly matched calibration.
 *
 * The acceptance test is scripts/real-calibration.ts, which plays every real fixture
 * and must hit real league averages (2.6-3.0 goals, 44/25/31 results, ...). These
 * synthetic ranges are a fast regression harness: they are centred on what the real
 * squads produce in evenly matched games (XI gap < 2: 2.56 goals, 46/26/28) with room
 * for the synthetic squads being flatter than real ones. Real per-match counts that do
 * not depend on team strength (shots, passes, fouls, cards, ratings) keep real targets.
 */
export const TARGETS: Target[] = [
  { key: "goalsPerMatch", label: "Goals per match", lo: 2.3, hi: 2.9 },
  { key: "homeWin", label: "Home win", lo: 0.40, hi: 0.48, pct: true },
  { key: "draw", label: "Draw", lo: 0.24, hi: 0.30, pct: true },
  { key: "awayWin", label: "Away win", lo: 0.26, hi: 0.33, pct: true },
  { key: "shotsPerTeam", label: "Shots per team", lo: 12, hi: 14 },
  { key: "shotsOnTargetPerTeam", label: "Shots on target per team", lo: 4, hi: 5 },
  { key: "xgPerTeam", label: "xG per team", lo: 1.15, hi: 1.5 },
  { key: "possessionSpread", label: "Avg |possession - 50|", lo: 2, hi: 10 },
  { key: "passesPerTeam", label: "Passes per team", lo: 380, hi: 520 },
  { key: "passAccuracy", label: "Pass accuracy %", lo: 78, hi: 86 },
  { key: "cornersPerTeam", label: "Corners per team", lo: 4.2, hi: 5.8 },
  { key: "foulsPerTeam", label: "Fouls per team", lo: 10, hi: 13 },
  { key: "yellowsPerMatch", label: "Yellow cards per match", lo: 3.5, hi: 4.5 },
  { key: "redsPerMatch", label: "Red cards per match", lo: 0.1, hi: 0.2 },
  { key: "penaltiesPerMatch", label: "Penalties per match", lo: 0.2, hi: 0.35 },
  { key: "meanRating", label: "Mean player rating", lo: 6.6, hi: 6.8 },
];

export function formatTable(stats: CalibrationStats, targets: Target[] = TARGETS): string {
  const rows = targets.map((t) => {
    const v = stats[t.key] as number;
    const show = (x: number) => (t.pct ? `${(x * 100).toFixed(1)}%` : x.toFixed(2));
    const ok = v >= t.lo && v <= t.hi ? "yes" : "NO";
    return `| ${t.label.padEnd(26)} | ${(show(t.lo) + " - " + show(t.hi)).padEnd(15)} | ${show(v).padStart(8)} | ${ok.padEnd(3)} |`;
  });
  return [
    `| ${"Metric".padEnd(26)} | ${"Target".padEnd(15)} | ${"Achieved".padStart(8)} | OK  |`,
    `|${"-".repeat(28)}|${"-".repeat(17)}|${"-".repeat(10)}|-----|`,
    ...rows,
  ].join("\n");
}
