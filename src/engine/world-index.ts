/**
 * The new-game page's view of the world (Phase 14): leagues, clubs, the real tables and
 * each club's strength, without the 5,000+ players. Built at build time by
 * scripts/make-world-index.ts, or from the full snapshot if the index is missing.
 */
import { boardTargets, lowestTarget, squadStrength } from "./expectations";
import { overall } from "./ratings";
import type { Club, League, TableRow, WorldSnapshot } from "./types";
import { seasonGames } from "./formats";

export interface ClubSummary {
  /** Average overall of the best eleven. */
  strength: number;
  /** Total market value of the squad. */
  value: number;
  size: number;
  /** The league place the board will expect in a save started today, as setExpectations (managers.ts) works it out. */
  target?: number;
  /** The same in a save started at the start of the season (world-index-start.ts). */
  targetStart?: number;
  /** The three best players: name, position and overall. */
  best?: { name: string; pos: string; ovr: number }[];
}

export interface WorldIndex {
  version: string;
  season: string;
  seasonStart: string;
  leagues: League[];
  clubs: Club[];
  tables: Record<string, TableRow[]>;
  summary: Record<string, ClubSummary>;
}

export function buildWorldIndex(snap: WorldSnapshot): WorldIndex {
  const squads = new Map<string, { name: string; pos: string; ovr: number }[]>();
  const values = new Map<string, number>();
  for (const p of snap.players) {
    if (!p.clubId) continue;
    (squads.get(p.clubId) ?? squads.set(p.clubId, []).get(p.clubId)!).push({ name: p.name, pos: p.positions[0] ?? "", ovr: overall(p) });
    values.set(p.clubId, (values.get(p.clubId) ?? 0) + p.value);
  }
  const summary: Record<string, ClubSummary> = {};
  const boardStrength = new Map<string, number>();
  for (const [id, list] of squads) {
    const sorted = [...list].sort((a, b) => b.ovr - a.ovr);
    const avg = (n: number) => sorted.slice(0, n).reduce((s, x) => s + x.ovr, 0) / Math.max(1, Math.min(n, sorted.length));
    boardStrength.set(id, squadStrength(list.map((x) => x.ovr)));
    summary[id] = { strength: Math.round(avg(11)), value: values.get(id) ?? 0, size: list.length, best: sorted.slice(0, 3) };
  }
  for (const league of snap.leagues) {
    if (league.external) continue;
    const targets = boardTargets(league.clubIds, (id) => boardStrength.get(id) ?? 0, snap.tables[league.id] ?? [], seasonGames(league), lowestTarget(league));
    for (const id of league.clubIds) if (summary[id]) summary[id].target = targets.get(id)?.target;
  }
  return {
    version: snap.version, season: snap.season, seasonStart: snap.seasonStart,
    leagues: snap.leagues, clubs: snap.clubs, tables: snap.tables, summary,
  };
}
