/**
 * The learned pass-target model: which team-mate a passer picks. Learned from StatsBomb's 360
 * frames (every visible player at the moment of 164,000 real passes) by
 * pipeline/decisions/train_passes.py, which exports pass-model.json. Each team-mate gets a score from
 * the pass he'd need (how far, how far forward or back, how far across), how free he is and where he
 * stands; the engine picks among them by those scores (a softmax), so only the differences matter.
 */
import model from "./pass-model.json";

export type PassKind = "short_pass" | "long_pass" | "through_ball";

const INDEX = new Map(model.features.map((n, i) => [n, i]));
const W = model.coef;

function band(v: number, edges: number[]): number {
  for (let i = 0; i < edges.length; i++) if (v < edges[i]) return i;
  return edges.length;
}

/**
 * How strongly a passer at x (attack frame, 0 to 100) favours a team-mate at (rx, ry): exp(score).
 * `dist` is the pass in metres, `forward` the metres it gains towards goal (negative going back),
 * `lateral` the metres across, `free` the metres from the team-mate to the nearest opponent.
 */
export function passWeight(kind: PassKind, x: number, rx: number, ry: number, dist: number, forward: number, lateral: number, free: number): number {
  const k = kind + ":";
  let s = 0;
  const add = (name: string, v: number) => {
    const i = INDEX.get(k + name);
    if (i != null) s += W[i] * v;
  };
  add("dist", dist / 30);
  add("dist2", (dist / 30) ** 2);
  add("forward", Math.max(0, forward) / 30);
  add("backward", Math.max(0, -forward) / 30);
  add("lateral", lateral / 30);
  add("free", Math.min(free, 10) / 10);
  const box = rx >= 84.3 && ry >= 20.3 && ry <= 79.7;
  if (box) {
    add("r_box", 1);
    if (x >= 66) add("box_from_third", 1);
  }
  if (ry < 24 || ry > 76) add("r_wide", 1);
  const b = band(rx, model.rxBands);
  if (b) add(`rx${b}`, 1);
  return Math.exp(s);
}
