/**
 * The learned decision model: the odds that a player on the ball passes short, passes long, plays a
 * through ball, takes his man on, crosses or shoots, from where he is, his position, the pressure on
 * him and the score. Learned from real matches (StatsBomb open data) by pipeline/decisions/train.py,
 * which exports decision-model.json; this file does the same sums, feature for feature.
 *
 * Pressure: the model learned from whether StatsBomb marked a player as pressured. The engine knows
 * the distance to the nearest opponent instead, so it takes the chance he'd count as pressured at
 * that distance (also learned, from the 360 frames) and mixes the two answers.
 */
import model from "./decision-model.json";
import type { Position } from "../types";

export const DECISION_CLASSES = ["short_pass", "long_pass", "through_ball", "dribble", "cross", "shot"] as const;
export type Decision = (typeof DECISION_CLASSES)[number];

const NAMES: string[] = model.features;
const INDEX = new Map(NAMES.map((n, i) => [n, i]));
const GROUP = model.groups as Record<string, string>;

function band(v: number, edges: number[]): number {
  for (let i = 0; i < edges.length; i++) if (v < edges[i]) return i;
  return edges.length;
}

const inBox = (x: number, y: number) => x >= 84.3 && y >= 20.3 && y <= 79.7;

/** The features the model was trained on, for one situation (train.py features()). */
function features(x: number, y: number, role: Position, pressured: number, score: number, minute: number): Float64Array {
  const f = new Float64Array(NAMES.length);
  const set = (name: string, v: number) => {
    const i = INDEX.get(name);
    if (i != null) f[i] = v;
  };
  const xb = band(x, model.xBands), yb = band(Math.abs(y - 50), model.yBands);
  if (xb) set(`xb${xb}`, 1);
  if (yb) set(`yb${yb}`, 1);
  const box = inBox(x, y) ? 1 : 0;
  set("box", box);
  set("wide", y < 24 || y > 76 ? 1 : 0);
  const dx = (100 - x) * 1.05, dy = (y - 50) * 0.68;
  set("dist", Math.hypot(dx, dy) / 50);
  const fx = Math.max(dx, 0.3);
  set("angle", Math.abs(Math.atan2(3.66 - dy, fx) - Math.atan2(-3.66 - dy, fx)));
  const g = GROUP[role] ?? "CM";
  if (g !== "GK") set(`r_${g}`, 1);
  set(`r_${g}_xb${xb}`, 1);
  set(`r_${g}_box`, box);
  set("pr", pressured);
  set(`pr_xb${xb}`, pressured);
  set("pr_box", pressured * box);
  const late = Math.min(1, Math.max(0, (minute - 60) / 30));
  set("lead", score > 0 ? 1 : 0);
  set("trail", score < 0 ? 1 : 0);
  set("minute", minute / 90);
  set("lead_late", score > 0 ? late : 0);
  set("trail_late", score < 0 ? late : 0);
  return f;
}

function softmax(f: Float64Array): number[] {
  const z = model.intercept.map((b, c) => {
    let s = b;
    const w = model.coef[c];
    for (let i = 0; i < f.length; i++) if (f[i]) s += w[i] * f[i];
    return s;
  });
  const m = Math.max(...z);
  const e = z.map((v) => Math.exp(v - m));
  const t = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / t);
}

/** Chance a real player would count as pressured with the nearest opponent this many metres away. */
export function pressuredChance(metres: number): number {
  const { a, b, c } = model.pressure;
  return 1 / (1 + Math.exp(-(a + b * metres + c * Math.log(metres + 0.5))));
}

/**
 * Odds of each decision, in DECISION_CLASSES order, for a player at (x, y) in his attack frame
 * (0 to 100, heading for x = 100), with the nearest opponent `opponentMetres` away.
 */
export function decisionOdds(x: number, y: number, role: Position, opponentMetres: number, score: number, minute: number): number[] {
  const p = pressuredChance(opponentMetres);
  const calm = softmax(features(x, y, role, 0, score, minute));
  const pressed = softmax(features(x, y, role, 1, score, minute));
  return calm.map((v, i) => (1 - p) * v + p * pressed[i]);
}
