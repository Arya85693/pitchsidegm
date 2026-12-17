/**
 * Similar players.
 *
 * Each player becomes a vector of their 12 outfield attributes (goalkeepers add
 * goalkeeping). Attributes are standardised within the position group, z = (value − mean)
 * / standard deviation, so "fast for a centre-back" counts as much as "fast for a winger"
 * and no attribute dominates just because its spread is wider.
 *
 * Distance is Euclidean between the z-vectors, compared only within the same position
 * group. The style profile matters, not overall level: two players with the same shape
 * but one stronger are still "similar", because each vector is centred on the player's
 * own mean before comparing.
 *
 * similarity = 100 × exp(−distance / 3), so identical profiles score 100 and very
 * different ones approach 0.
 */
import { positionWeights } from "../ratings";
import { ATTRIBUTE_KEYS, POSITION_GROUP, type Attributes, type Player, type PositionGroup } from "../types";

const OUTFIELD_KEYS = ATTRIBUTE_KEYS.filter((k) => k !== "goalkeeping");

export interface GroupStats {
  mean: Record<keyof Attributes, number>;
  sd: Record<keyof Attributes, number>;
}

export function groupStats(players: Player[]): Record<PositionGroup, GroupStats> {
  const groups: Record<PositionGroup, Player[]> = { GK: [], DEF: [], MID: [], ATT: [] };
  for (const p of players) groups[POSITION_GROUP[p.positions[0]]].push(p);
  const out = {} as Record<PositionGroup, GroupStats>;
  for (const g of Object.keys(groups) as PositionGroup[]) {
    const list = groups[g];
    const mean = {} as Record<keyof Attributes, number>;
    const sd = {} as Record<keyof Attributes, number>;
    for (const k of ATTRIBUTE_KEYS) {
      const vals = list.map((p) => p.attrs[k]);
      const m = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
      const v = vals.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, vals.length);
      mean[k] = m;
      sd[k] = Math.sqrt(v) || 1;
    }
    out[g] = { mean, sd };
  }
  return out;
}

function keysFor(p: Player): (keyof Attributes)[] {
  return p.positions[0] === "GK" ? ATTRIBUTE_KEYS : OUTFIELD_KEYS;
}

/** Standardised, self-centred profile vector. */
export function profile(p: Player, stats: GroupStats): number[] {
  const keys = keysFor(p);
  const z = keys.map((k) => (p.attrs[k] - stats.mean[k]) / stats.sd[k]);
  const centre = z.reduce((s, v) => s + v, 0) / z.length;
  return z.map((v) => v - centre);
}

export function similarity(a: Player, b: Player, stats: Record<PositionGroup, GroupStats>): number {
  const ga = POSITION_GROUP[a.positions[0]];
  if (ga !== POSITION_GROUP[b.positions[0]]) return 0;
  const va = profile(a, stats[ga]);
  const vb = profile(b, stats[ga]);
  let d = 0;
  for (let i = 0; i < va.length; i++) d += (va[i] - vb[i]) ** 2;
  return Math.round(100 * Math.exp(-Math.sqrt(d) / 3));
}

/** The attributes that stand out most in a player's profile (highest z-scores). */
export function signatureAttributes(p: Player, stats: GroupStats, count = 3): (keyof Attributes)[] {
  const keys = keysFor(p);
  return keys
    .map((k) => ({ k, z: (p.attrs[k] - stats.mean[k]) / stats.sd[k] }))
    .sort((a, b) => b.z - a.z)
    .slice(0, count)
    .map((x) => x.k);
}

/**
 * What a player is best at, for the scout's "Best at": among the attributes that matter in his
 * position (those with a real weight in its rating), his highest, with a small nudge for those that
 * stand out among players of his group. Not the signature attributes above, which pick whatever is
 * most unusual for the group: that gave a winger "tackling (77)" ahead of his dribbling of 98.
 */
export function bestAttributes(p: Player, stats: GroupStats, count = 2): (keyof Attributes)[] {
  const w = positionWeights(p.positions[0]);
  return (Object.keys(w) as (keyof Attributes)[])
    .filter((k) => (w[k] ?? 0) >= BEST.minWeight)
    .map((k) => ({ k, score: p.attrs[k] + BEST.standOut * Math.max(-2, Math.min(2, (p.attrs[k] - stats.mean[k]) / stats.sd[k])) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((x) => x.k);
}

/** An attribute counts for "Best at" if it carries at least this weight in the position's rating; a z-score adds this many points. */
const BEST = { minWeight: 0.06, standOut: 2 };
