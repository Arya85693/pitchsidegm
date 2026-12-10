/**
 * The new-game page's view of the world (Phase 14): leagues, clubs, the real tables and
 * each club's strength, without the 5,000+ players. Built at build time by
 * scripts/make-world-index.ts, or from the full snapshot if the index is missing.
 */
import { overall } from "./ratings";
import type { Club, League, TableRow, WorldSnapshot } from "./types";

export interface ClubSummary {
  /** Average overall of the best eleven. */
  strength: number;
  /** Total market value of the squad. */
  value: number;
  size: number;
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
  const ratings = new Map<string, number[]>();
  const values = new Map<string, number>();
  for (const p of snap.players) {
    if (!p.clubId) continue;
    (ratings.get(p.clubId) ?? ratings.set(p.clubId, []).get(p.clubId)!).push(overall(p));
    values.set(p.clubId, (values.get(p.clubId) ?? 0) + p.value);
  }
  const summary: Record<string, ClubSummary> = {};
  for (const [id, list] of ratings) {
    const top = [...list].sort((a, b) => b - a).slice(0, 11);
    summary[id] = { strength: Math.round(top.reduce((s, x) => s + x, 0) / top.length), value: values.get(id) ?? 0, size: list.length };
  }
  return {
    version: snap.version, season: snap.season, seasonStart: snap.seasonStart,
    leagues: snap.leagues, clubs: snap.clubs, tables: snap.tables, summary,
  };
}
