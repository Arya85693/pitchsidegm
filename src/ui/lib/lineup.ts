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
 * Seven of the remaining players fill the bench: a goalkeeper first, then the best others.
 */
export function autoLineup(players: Player[], formation: Formation, date: string): UserLineup {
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
    if (bench.length >= 9) break;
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
