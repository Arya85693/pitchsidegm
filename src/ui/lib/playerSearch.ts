/**
 * The transfer search: the filters on the Search players tiles and the players they find.
 */
import { seasonStartYear } from "../../engine/calendar";
import { normalise } from "../../engine/scouting/query";
import { ageOn, overall } from "../../engine/ratings";
import { POSITION_GROUP, type Player, type Position, type PositionGroup } from "../../engine/types";
import type { GameWorld } from "../../engine/world";

export type StatusPick = "any" | "listed" | "loanListed" | "wants" | "expiring" | "free";

export interface SearchFilters {
  name: string;
  group: PositionGroup | "";
  position: Position | "";
  nation: string;          // country code, "" for any
  status: StatusPick;
  minAge: number;
  maxAge: number;
  league: string;          // league id, "" for any
  club: string;            // club id, "" for any
  /** Highest market value in euros; 0 for any, -1 for "within my transfer budget". */
  maxValue: number;
  minRating: number;       // 0 for any
}

export const AGE_MIN = 15;
export const AGE_MAX = 40;

export const NO_FILTERS: SearchFilters = {
  name: "", group: "", position: "", nation: "", status: "any",
  minAge: AGE_MIN, maxAge: AGE_MAX, league: "", club: "", maxValue: 0, minRating: 0,
};

export const STATUS_PICKS: Record<StatusPick, string> = {
  any: "Any",
  listed: "Transfer listed",
  loanListed: "Loan listed",
  wants: "Wants to leave",
  expiring: "Contract ending",
  free: "Free agents",
};

/** One player, with what the search reads worked out once per world. */
export interface Candidate {
  p: Player;
  ovr: number;
  age: number;
  name: string;           // normalised
  league: string | null;
}

export function candidates(world: GameWorld): Candidate[] {
  const me = world.meta.userClubId;
  return Object.values(world.players)
    .filter((p) => !p.retired && p.clubId !== me && !p.loanFrom)
    .map((p) => ({
      p,
      ovr: overall(p),
      age: ageOn(p.birthDate, world.meta.date),
      name: normalise(p.name),
      league: p.clubId ? world.clubs[p.clubId]?.leagueId ?? null : null,
    }));
}

export function matchesSearch(world: GameWorld, c: Candidate, f: SearchFilters): boolean {
  const p = c.p;
  if (f.name) {
    const words = normalise(f.name).split(/\s+/).filter(Boolean);
    if (!words.every((w) => c.name.includes(w))) return false;
  }
  if (f.position && p.positions[0] !== f.position) return false;
  if (f.group && POSITION_GROUP[p.positions[0]] !== f.group) return false;
  if (f.nation && p.nationality !== f.nation) return false;
  if (c.age < f.minAge || c.age > f.maxAge) return false;
  if (f.club && p.clubId !== f.club) return false;
  if (f.league && c.league !== f.league) return false;
  if (f.minRating && c.ovr < f.minRating) return false;
  const cap = f.maxValue === -1 ? world.clubs[world.meta.userClubId].finances.transferBudget : f.maxValue;
  if (f.maxValue && p.clubId && p.value > cap) return false;
  switch (f.status) {
    case "free": return !p.clubId;
    case "listed": return !!p.clubId && p.transferStatus === "listed";
    case "loanListed": return !!p.clubId && p.transferStatus === "loanListed";
    case "wants": return !!p.clubId && (p.transferStatus === "requested" || p.transferStatus === "unsettled");
    case "expiring": return !!p.clubId && p.contract.expires <= seasonStartYear(world.meta.season) + 1;
    default: return true;
  }
}

export type SortKey = "ovr" | "pot" | "age" | "value";

export function searchPlayers(world: GameWorld, all: Candidate[], f: SearchFilters, sort: SortKey = "ovr"): Candidate[] {
  const by: Record<SortKey, (a: Candidate, b: Candidate) => number> = {
    ovr: (a, b) => b.ovr - a.ovr || b.p.potential - a.p.potential,
    pot: (a, b) => b.p.potential - a.p.potential || b.ovr - a.ovr,
    age: (a, b) => a.age - b.age || b.ovr - a.ovr,
    value: (a, b) => b.p.value - a.p.value,
  };
  return all.filter((c) => matchesSearch(world, c, f)).sort(by[sort]);
}

/** Which filters differ from none, as short words for the results' chips. */
export function activeFilters(f: SearchFilters): (keyof SearchFilters)[] {
  return (Object.keys(NO_FILTERS) as (keyof SearchFilters)[]).filter((k) => f[k] !== NO_FILTERS[k]);
}
