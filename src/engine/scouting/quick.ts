/**
 * The quick filters beside the scouting search (position, max age, max value) on top of what the
 * typed search understood. A quick filter the user hasn't touched (null) keeps the search's own
 * limit; one he has set replaces it; one he has cleared, or filled with nonsense or 0, removes it.
 */
import { POSITION_GROUP, type Position, type PositionGroup } from "../types";
import type { ScoutFilters } from "./filters";

export interface QuickFilters {
  /** null: untouched; "": any position; else that group. */
  pos: PositionGroup | "" | null;
  /** null: untouched; "": any spot in the group; else that exact spot. */
  spot?: Position | "" | null;
  /** null: untouched; otherwise what is in the box (years). */
  age: string | null;
  /** null: untouched; otherwise what is in the box (€M). */
  value: string | null;
}

/** A positive number from a box, or undefined for empty, nonsense ("1.2.3") or 0. */
export function parseLimit(s: string | null | undefined): number | undefined {
  if (s === null || s === undefined || s.trim() === "") return undefined;
  const n = Number(s.trim());
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** The search's filters with the quick filters laid over them. */
export function applyQuick(base: ScoutFilters, q: QuickFilters): ScoutFilters {
  const f: ScoutFilters = { ...base };
  if (q.pos !== null) {
    if (q.pos === "") {
      delete f.groups;
      delete f.positions;
    } else {
      const group = q.pos;
      f.groups = [group];
      const keep = (f.positions ?? []).filter((p) => POSITION_GROUP[p] === group);
      if (keep.length) f.positions = keep;
      else delete f.positions;
    }
  }
  if (q.spot) {
    f.positions = [q.spot];
    f.groups = [POSITION_GROUP[q.spot]];
  } else if (q.spot === "") delete f.positions;
  if (q.age !== null) {
    const a = parseLimit(q.age);
    if (a === undefined) delete f.maxAge;
    else f.maxAge = Math.floor(a);
  }
  if (q.value !== null) {
    const v = parseLimit(q.value);
    if (v === undefined) delete f.maxValue;
    else f.maxValue = v * 1e6;
  }
  return f;
}

/** What the boxes show before the user touches them: the search's own limits. */
export function quickDefaults(base: ScoutFilters): { pos: PositionGroup | ""; spot: Position | ""; age: string; value: string } {
  const groups = base.groups?.length === 1 ? base.groups[0]
    : base.positions?.length && new Set(base.positions.map((p) => POSITION_GROUP[p])).size === 1 ? POSITION_GROUP[base.positions[0]]
    : "";
  return {
    pos: groups,
    spot: base.positions?.length === 1 ? base.positions[0] : "",
    age: base.maxAge !== undefined ? String(base.maxAge) : "",
    value: base.maxValue !== undefined ? String(Math.round((base.maxValue / 1e6) * 100) / 100) : "",
  };
}
