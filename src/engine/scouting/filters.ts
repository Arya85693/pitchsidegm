/**
 * Scouting filters: one structured description of "what kind of player", shared by the
 * filter panel, the plain-English search box and the similar-player search.
 */
import { overall, ageOn } from "../ratings";
import { spotMatch, spotsFor } from "./positions";
import { type Attributes, type Player, type Position, type PositionGroup } from "../types";
import type { GameWorld } from "../world";

export interface ScoutFilters {
  positions?: Position[];          // any of these spots (main position, or another he plays: positions.ts)
  groups?: PositionGroup[];        // any spot in these groups, when no exact spot is given
  mainOnly?: boolean;              // only players whose main position is one of them
  minAge?: number;
  maxAge?: number;
  maxValue?: number;               // euros
  minValue?: number;
  maxWage?: number;                // euros per week
  minOverall?: number;
  minPotential?: number;
  minAttrs?: Partial<Attributes>;  // e.g. { pace: 80 }
  minHeight?: number;
  leagueIds?: string[];
  nationalities?: string[];        // country codes
  contractExpiresBy?: number;      // contract ends on or before this year
  minGoals?: number;               // this season, all competitions
  minAssists?: number;
  excludeClubId?: string;          // usually the user's own club
  /** Rank by similarity to this player instead of by overall. */
  similarTo?: string;
}

export interface ScoutRow {
  player: Player;
  overall: number;
  age: number;
  goals: number;
  assists: number;
  /** 0–100 similarity when the search is "like X". */
  similarity?: number;
  reasons: string[];
  /** How he matches the position searched: his main one, or another he plays (with his rating there). */
  match?: "main" | "also";
  posRating?: number;
}

export function matches(world: GameWorld, p: Player, f: ScoutFilters): boolean {
  if (f.excludeClubId && p.clubId === f.excludeClubId) return false;
  if (f.positions?.length || f.groups?.length) {
    const m = spotMatch(p, overall(p), spotsFor(f.positions, f.groups));
    if (!m || (f.mainOnly && m.match !== "main")) return false;
  }
  const age = ageOn(p.birthDate, world.meta.date);
  if (f.minAge !== undefined && age < f.minAge) return false;
  if (f.maxAge !== undefined && age > f.maxAge) return false;
  if (f.maxValue !== undefined && p.value > f.maxValue) return false;
  if (f.minValue !== undefined && p.value < f.minValue) return false;
  if (f.maxWage !== undefined && p.contract.wage > f.maxWage) return false;
  if (f.minOverall !== undefined && overall(p) < f.minOverall) return false;
  if (f.minPotential !== undefined && p.potential < f.minPotential) return false;
  if (f.minHeight !== undefined && (p.height ?? 0) < f.minHeight) return false;
  if (f.contractExpiresBy !== undefined && p.contract.expires > f.contractExpiresBy) return false;
  if (f.nationalities?.length && !f.nationalities.includes(p.nationality)) return false;
  if (f.leagueIds?.length) {
    const league = p.clubId ? world.clubs[p.clubId]?.leagueId : null;
    if (!league || !f.leagueIds.includes(league)) return false;
  }
  if (f.minAttrs) {
    for (const [k, v] of Object.entries(f.minAttrs) as [keyof Attributes, number][]) if (p.attrs[k] < v) return false;
  }
  if (f.minGoals !== undefined || f.minAssists !== undefined) {
    const season = p.stats.filter((s) => s.season === world.meta.season);
    const goals = season.reduce((n, s) => n + s.goals, 0);
    const assists = season.reduce((n, s) => n + s.assists, 0);
    if (f.minGoals !== undefined && goals < f.minGoals) return false;
    if (f.minAssists !== undefined && assists < f.minAssists) return false;
  }
  return true;
}
