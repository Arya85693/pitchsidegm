/**
 * The transfer search: the filters on the Search players tiles and the players they find.
 */
import { seasonStartYear } from "../../engine/calendar";
import { normalise } from "../../engine/scouting/query";
import { ageOn, overall } from "../../engine/ratings";
import { systemFit } from "../../engine/managers";
import type { Player, Position, PositionGroup } from "../../engine/types";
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
  /** Only players whose main position is the one searched (off: secondary positions count too). */
  mainOnly: boolean;
  /** Lowest system fit for your tactics, -1 for any (managers.ts fitLabel: Good is 0.15, Ideal 0.4). */
  minFit: number;
  minPotential: number;    // 0 for any
}

export const AGE_MIN = 15;
export const AGE_MAX = 40;

export const NO_FILTERS: SearchFilters = {
  name: "", group: "", position: "", nation: "", status: "any",
  minAge: AGE_MIN, maxAge: AGE_MAX, league: "", club: "", maxValue: 0, minRating: 0, mainOnly: false, minFit: -1, minPotential: 0,
};

export { NEAR_BEST, positionMatch } from "../../engine/scouting/positions";
import { positionMatch } from "../../engine/scouting/positions";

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
  /** Filled in by searchPlayers: how he matches the position searched, his rating there, his fit. */
  match?: "main" | "also";
  posRating?: number;
  fit?: number;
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
  if (f.position || f.group) {
    const m = positionMatch(p, c.ovr, f.position, f.group);
    if (!m || (f.mainOnly && m.match !== "main")) return false;
  }
  if (f.minPotential && p.potential < f.minPotential) return false;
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

export type SortKey = "fit" | "ovr" | "pot" | "age" | "value";

/** Fit in steps (Ideal, Good, OK, Poor, Bad), so "fit first" still leaves overall to decide inside a step. */
export const fitStep = (fit: number) => (fit >= 0.4 ? 4 : fit >= 0.15 ? 3 : fit > -0.15 ? 2 : fit > -0.4 ? 1 : 0);

/**
 * The players matching the filters. Searching a position puts his main-position players first,
 * then those who also play there; inside each, the order picked: by default fit for your tactics
 * (in steps), then overall, potential and value.
 */
export function searchPlayers(world: GameWorld, all: Candidate[], f: SearchFilters, sort: SortKey = "fit"): Candidate[] {
  const me = world.meta.userClubId;
  const useFit = !!world.managers;
  const tail = (a: Candidate, b: Candidate) => b.ovr - a.ovr || b.p.potential - a.p.potential || b.p.value - a.p.value;
  const by: Record<SortKey, (a: Candidate, b: Candidate) => number> = {
    fit: (a, b) => fitStep(b.fit ?? 0) - fitStep(a.fit ?? 0) || tail(a, b),
    ovr: (a, b) => b.ovr - a.ovr || b.p.potential - a.p.potential,
    pot: (a, b) => b.p.potential - a.p.potential || b.ovr - a.ovr,
    age: (a, b) => a.age - b.age || b.ovr - a.ovr,
    value: (a, b) => b.p.value - a.p.value,
  };
  const found: Candidate[] = [];
  for (const c of all) {
    if (!matchesSearch(world, c, f)) continue;
    const m = positionMatch(c.p, c.ovr, f.position, f.group)!;
    const fit = useFit ? systemFit(world, c.p, me, false) : 0;
    if (useFit && f.minFit > -1 && fit < f.minFit) continue;
    found.push({ ...c, match: m.match, posRating: m.rating, fit });
  }
  const tier = (c: Candidate) => (c.match === "main" ? 0 : 1);
  return found.sort((a, b) => tier(a) - tier(b) || by[sort](a, b));
}

/** Which filters differ from none, as short words for the results' chips. */
export function activeFilters(f: SearchFilters): (keyof SearchFilters)[] {
  return (Object.keys(NO_FILTERS) as (keyof SearchFilters)[]).filter((k) => f[k] !== NO_FILTERS[k]);
}
