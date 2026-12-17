/**
 * Overall rating: one number summarising a player's attributes for a position.
 *
 * overall(position) = sum over attributes of weight(position, attribute) * attribute
 *
 * The weights live in position-weights.json so the Python pipeline can use the
 * same numbers when it calibrates attributes from real statistics.
 */
import weightsJson from "./position-weights.json";
import type { Attributes, Player, Position } from "./types";

type Weights = Partial<Record<keyof Attributes, number>>;

const WEIGHTS = weightsJson as unknown as Record<Position, Weights>;

/** How much each attribute counts towards the overall rating in a position. */
export function positionWeights(position: Position): Weights {
  return WEIGHTS[position];
}

/** Overall rating for a set of attributes played in one position (1 to 99). */
export function overallAt(attrs: Attributes, position: Position): number {
  const w = WEIGHTS[position];
  let total = 0;
  let weightSum = 0;
  for (const key of Object.keys(w) as (keyof Attributes)[]) {
    const weight = w[key] ?? 0;
    total += weight * attrs[key];
    weightSum += weight;
  }
  return clampRating(Math.round(total / weightSum));
}

/** A player's overall in their best (first-listed) position. */
export function overall(player: Pick<Player, "attrs" | "positions">): number {
  return overallAt(player.attrs, player.positions[0]);
}

/**
 * How well a player fits a position they are not listed for.
 * A listed position plays at full strength. An unlisted one in the same group loses 8%,
 * and one in a different group loses 25%. A goalkeeper outfield, or an outfielder in goal,
 * is rated very low.
 */
export function ratingInPosition(player: Pick<Player, "attrs" | "positions">, position: Position): number {
  const base = overallAt(player.attrs, position);
  if (player.positions.includes(position)) return base;
  const isGk = player.positions[0] === "GK";
  if (isGk !== (position === "GK")) return clampRating(Math.round(base * 0.35));
  const sameGroup = player.positions.some((p) => groupOf(p) === groupOf(position));
  return clampRating(Math.round(base * (sameGroup ? 0.92 : 0.75)));
}

function groupOf(p: Position): string {
  if (p === "GK") return "GK";
  if (["RB", "CB", "LB", "RWB", "LWB"].includes(p)) return "DEF";
  if (["DM", "CM", "AM", "RM", "LM"].includes(p)) return "MID";
  return "ATT";
}

export function clampRating(n: number): number {
  return Math.max(1, Math.min(99, n));
}

/** Age in whole years on a given ISO date. */
export function ageOn(birthDate: string, onDate: string): number {
  const b = new Date(birthDate + "T00:00:00Z");
  const d = new Date(onDate + "T00:00:00Z");
  let age = d.getUTCFullYear() - b.getUTCFullYear();
  const beforeBirthday =
    d.getUTCMonth() < b.getUTCMonth() ||
    (d.getUTCMonth() === b.getUTCMonth() && d.getUTCDate() < b.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}
