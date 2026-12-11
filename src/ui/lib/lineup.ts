/**
 * Line-up helpers for the squad screen.
 */
import { FORMATIONS } from "../../engine/match/formations";
import { ratingInPosition } from "../../engine/ratings";
import { isAvailable } from "../../engine/season";
import type { Formation, Player } from "../../engine/types";
import type { UserLineup } from "../../engine/world";

/**
 * Best XI for a formation. Each slot, hardest to fill first, takes the best remaining
 * available player for that position, using rating in position × a little for condition.
 * The remaining players fill the bench (as many as the competition allows): a goalkeeper first,
 * then the best others.
 */
export function autoLineup(players: Player[], formation: Formation, date: string, benchSize = BENCH_SIZE): UserLineup {
  const slots = FORMATIONS[formation];
  const pool = players.filter((p) => isAvailable(p, date));
  const used = new Set<string>();
  const starters: string[] = new Array(slots.length).fill("");
  const order = slots
    .map((s, i) => ({ i, pos: s.pos, best: Math.max(0, ...pool.map((p) => ratingInPosition(p, s.pos))) }))
    .sort((a, b) => (a.pos === "GK" ? -1 : b.pos === "GK" ? 1 : b.best - a.best));
  for (const { i, pos } of order) {
    let best: Player | null = null;
    let bestScore = -1;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const score = ratingInPosition(p, pos) * (0.85 + 0.15 * (p.condition / 100));
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best) {
      starters[i] = best.id;
      used.add(best.id);
    }
  }
  const rest = pool.filter((p) => !used.has(p.id));
  const bench: string[] = [];
  const gk = rest.filter((p) => p.positions[0] === "GK").sort((a, b) => ratingInPosition(b, "GK") - ratingInPosition(a, "GK"))[0];
  if (gk) bench.push(gk.id);
  for (const p of rest.sort((a, b) => ratingInPosition(b, b.positions[0]) - ratingInPosition(a, a.positions[0]))) {
    if (bench.length >= benchSize) break;
    if (!bench.includes(p.id)) bench.push(p.id);
  }
  return { starters, bench };
}

/** Problems with a line-up the user picked (injured, suspended, missing players). */
export function lineupProblems(lineup: UserLineup, players: Record<string, Player>, date: string): string[] {
  const issues: string[] = [];
  lineup.starters.forEach((id, i) => {
    const p = players[id];
    if (!id || !p) issues.push(`Slot ${i + 1} is empty.`);
    else if (!isAvailable(p, date)) issues.push(`${p.name} is ${p.injury ? "injured" : "suspended"}.`);
  });
  return issues;
}

/** Where a player sits in the line-up: a slot in the XI, a place on the bench, or in reserve. */
export type Spot = { kind: "slot"; index: number } | { kind: "bench"; index: number } | { kind: "reserves" };

export const BENCH_SIZE = 9;

export function spotOf(lineup: UserLineup, playerId: string): Spot {
  const s = lineup.starters.indexOf(playerId);
  if (s >= 0) return { kind: "slot", index: s };
  const b = lineup.bench.indexOf(playerId);
  if (b >= 0) return { kind: "bench", index: b };
  return { kind: "reserves" };
}

/**
 * Move a player to a spot. Whoever was there takes the moving player's old place (a swap), so
 * dragging a substitute onto a starter brings the starter to the bench, and dragging a reserve
 * onto the bench sends that substitute to the reserves. Dropping on the bench's empty space adds
 * him at the end (if there is room); dropping on the reserves takes him out of the squad for the
 * match, leaving his place in the XI empty.
 * `target.index` for the bench may be past the end: that means the empty space.
 */
export function moveInLineup(lineup: UserLineup, playerId: string, target: Spot, benchSize = BENCH_SIZE): UserLineup {
  const starters = [...lineup.starters];
  const bench = [...lineup.bench];
  const from = spotOf(lineup, playerId);
  const occupant =
    target.kind === "slot" ? starters[target.index] || "" :
    target.kind === "bench" ? bench[target.index] || "" : "";
  if (occupant === playerId) return lineup;
  // Take the mover out of where he was, leaving his place for the occupant.
  const put = (spot: Spot, id: string) => {
    if (spot.kind === "slot") starters[spot.index] = id;
    else if (spot.kind === "bench") {
      if (id) bench[spot.index] = id;
      else bench.splice(spot.index, 1);
    }
  };
  if (target.kind === "reserves") {
    if (from.kind === "reserves") return lineup;
    put(from, "");
    return { starters, bench };
  }
  if (target.kind === "bench" && !occupant) {
    // The bench's empty space.
    if (from.kind === "bench") return lineup;
    if (bench.length >= benchSize) return lineup;
    put(from, "");
    bench.push(playerId);
    return { starters, bench };
  }
  // A swap with whoever is in the target spot (the occupant goes where the mover was).
  if (target.kind === "slot") starters[target.index] = playerId;
  else bench[target.index] = playerId;
  if (from.kind === "reserves") return { starters, bench };
  if (from.kind === "slot") starters[from.index] = occupant;
  else if (occupant) bench[from.index] = occupant;
  else bench.splice(from.index, 1);
  return { starters, bench };
}
