/**
 * Picking a team: the best XI for a formation plus a bench.
 *
 * Every (player, slot) pair gets a score: how well the player rates in that slot's
 * position, lowered a little if they are tired. Pairs are taken best-first, skipping a
 * pair if the player or the slot is already used. This greedy matching is not always
 * the mathematical optimum, but with 11 slots it is fast and picks what a manager
 * would: the obvious starters in their natural positions first.
 */
import type { Player, Position, Tactics } from "../types";
import { ratingInPosition } from "../ratings";
import { FORMATIONS } from "./formations";
import type { InjuryRisk, MatchPlayerInput, TeamSheet } from "./types";

export type LineupCandidate = Pick<Player, "id" | "name" | "attrs" | "positions" | "condition" | "morale" | "injury"> & {
  form?: number;
  risk?: InjuryRisk;
  /** Played three or fewer days ago: in a busy spell the manager rotates him if the
   *  alternative is nearly as good. */
  congested?: boolean;
  /** The manager's liking for him beyond his rating (youth trust, managers.ts). 1 = none. */
  pick?: number;
};

/** A player who played three or fewer days ago (or is carrying a heavy workload) counts this
 *  much less when picking the XI, for a manager who rotates the usual amount. */
export const ROTATION_PENALTY = 0.04;

/**
 * How much a computer manager rotates: the club's real habit (pipeline/rotation.py: PSG rotate
 * a lot, Barcelona little), or for a club without one, a draw from the usual range.
 */
export function clubRotation(club: { id: string; rotation?: number }): number {
  if (club.rotation !== undefined) return club.rotation;
  let h = 2166136261;
  for (let i = 0; i < club.id.length; i++) h = Math.imul(h ^ club.id.charCodeAt(i), 16777619);
  return 0.01 + 0.07 * (((h >>> 0) % 1000) / 1000);
}

export interface Lineup {
  starters: MatchPlayerInput[];
  bench: MatchPlayerInput[];
}

/** Is the player fit to be picked on `date`? Injured players are left out. */
export function isAvailable(p: LineupCandidate, date?: string): boolean {
  if (!p.injury) return true;
  if (!date) return false;
  return p.injury.until <= date;
}

function toInput(p: LineupCandidate): MatchPlayerInput {
  return { id: p.id, name: p.name, attrs: p.attrs, positions: p.positions, condition: p.condition, morale: p.morale, form: p.form, ...(p.risk ? { risk: p.risk } : {}) };
}

export function pickLineup(
  players: LineupCandidate[], tactics: Tactics, opts: { date?: string; benchSize?: number; rotation?: number } = {},
): Lineup {
  const rotation = opts.rotation ?? ROTATION_PENALTY;
  const slots = FORMATIONS[tactics.formation];
  const pool = players.filter((p) => isAvailable(p, opts.date));
  const pairs: { p: LineupCandidate; i: number; score: number }[] = [];
  for (const p of pool) {
    for (let i = 0; i < slots.length; i++) {
      const fit = ratingInPosition(p, slots[i].pos);
      pairs.push({ p, i, score: fit * (0.8 + 0.2 * (p.condition / 100)) * (p.congested ? 1 - rotation : 1) * (p.pick ?? 1) });
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  const bySlot: (LineupCandidate | null)[] = slots.map(() => null);
  const used = new Set<string>();
  for (const { p, i } of pairs) {
    if (used.has(p.id) || bySlot[i]) continue;
    bySlot[i] = p;
    used.add(p.id);
  }
  // A squad with fewer than 11 fit players: fill with injured players as a last resort.
  for (let i = 0; i < slots.length; i++) {
    if (bySlot[i]) continue;
    const spare = players.find((p) => !used.has(p.id));
    if (!spare) throw new Error("Not enough players to name a team");
    bySlot[i] = spare;
    used.add(spare.id);
  }
  const benchSize = opts.benchSize ?? 9;
  const rest = pool.filter((p) => !used.has(p.id));
  rest.sort((a, b) => ratingInPosition(b, b.positions[0]) - ratingInPosition(a, a.positions[0]));
  const bench: LineupCandidate[] = [];
  const spareKeeper = rest.find((p) => p.positions[0] === "GK");
  if (spareKeeper) bench.push(spareKeeper);
  for (const p of rest) {
    if (bench.length >= benchSize) break;
    if (p === spareKeeper) continue;
    if (p.positions[0] === "GK" && bench.some((b) => b.positions[0] === "GK")) continue;
    bench.push(p);
  }
  return { starters: bySlot.map((p) => toInput(p!)), bench: bench.map(toInput) };
}

/** pickLineup plus the club id and tactics: a ready-to-use team sheet. */
export function buildTeamSheet(
  clubId: string, players: LineupCandidate[], tactics: Tactics, opts: { date?: string; benchSize?: number; rotation?: number } = {},
): TeamSheet {
  const { starters, bench } = pickLineup(players, tactics, opts);
  return { clubId, tactics, starters, bench };
}

/** The position each starter plays, in slot order (handy for the UI). */
export function slotPositions(tactics: Tactics): Position[] {
  return FORMATIONS[tactics.formation].map((s) => s.pos);
}
