/**
 * League tables.
 *
 * The table is never stored: it is recalculated from the fixtures every time it is
 * needed. That way it can never disagree with the results. Recalculating 380 fixtures
 * takes well under a millisecond.
 */
import type { Fixture, TableRow } from "./types";

export interface TableOptions {
  /** Points added or removed by sanctions, per club id (negative = deduction). */
  adjustments?: Record<string, number>;
  /**
   * Tie-break order after points. "gd" is the Premier League, Bundesliga and Ligue 1 rule
   * (goal difference, then goals scored). "h2h" is the La Liga and Serie A rule
   * (head-to-head between the tied clubs first, then goal difference).
   */
  tiebreak?: "gd" | "h2h";
  /**
   * A league after its split (formats.ts): rounds up to `regular` are the regular phase, the
   * groups rank top to bottom, and `halve` (per group) halves the regular phase's points,
   * rounded down or up.
   */
  split?: { regular: number; groups: string[][]; halve?: ("down" | "up" | undefined)[] };
}

export function emptyRow(clubId: string): TableRow {
  return { clubId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 };
}

/** Build a sorted table for one competition from its fixtures. */
export function buildTable(clubIds: string[], fixtures: Fixture[], options: TableOptions = {}): TableRow[] {
  const rows = new Map<string, TableRow>(clubIds.map((id) => [id, emptyRow(id)]));
  for (const f of fixtures) {
    if (!f.result) continue;
    const home = rows.get(f.homeId);
    const away = rows.get(f.awayId);
    if (!home || !away) continue;
    addResult(home, f.result.homeGoals, f.result.awayGoals);
    addResult(away, f.result.awayGoals, f.result.homeGoals);
  }
  const adj = options.adjustments ?? {};
  for (const row of rows.values()) row.points += adj[row.clubId] ?? 0;
  if (options.split) return splitTable(rows, fixtures, options.split, options.tiebreak ?? "gd");
  return sortTable([...rows.values()], fixtures, options.tiebreak ?? "gd");
}

/** After a split: each group ranked on its own, the top group first. */
function splitTable(rows: Map<string, TableRow>, fixtures: Fixture[], split: NonNullable<TableOptions["split"]>, tiebreak: "gd" | "h2h"): TableRow[] {
  const roundedDown = new Set<string>();
  if (split.halve?.some(Boolean)) {
    // The regular phase's points alone, halved; the groups' points are added in full.
    const regular = new Map(buildTable([...rows.keys()], fixtures.filter((f) => f.round <= split.regular)).map((r) => [r.clubId, r.points]));
    split.groups.forEach((group, gi) => {
      const mode = split.halve?.[gi];
      if (!mode) return;
      for (const id of group) {
        const row = rows.get(id);
        const points = regular.get(id) ?? 0;
        if (!row) continue;
        const half = mode === "up" ? Math.ceil(points / 2) : Math.floor(points / 2);
        if (mode === "down" && points % 2 === 1) roundedDown.add(id);
        row.points -= points - half;
      }
    });
  }
  const out: TableRow[] = [];
  const placed = new Set<string>();
  for (const group of split.groups) {
    const ranked = sortTable(group.map((id) => rows.get(id)!).filter(Boolean), fixtures, tiebreak);
    // Rounded down: level on points, the club whose half point was rounded away goes ahead.
    if (roundedDown.size) ranked.sort((a, b) => b.points - a.points || Number(roundedDown.has(b.clubId)) - Number(roundedDown.has(a.clubId)));
    for (const r of ranked) { out.push(r); placed.add(r.clubId); }
  }
  // Anyone not in a group (a club that joined mid-season) goes last.
  out.push(...sortTable([...rows.values()].filter((r) => !placed.has(r.clubId)), fixtures, tiebreak));
  return out;
}

function addResult(row: TableRow, scored: number, conceded: number): void {
  row.played += 1;
  row.goalsFor += scored;
  row.goalsAgainst += conceded;
  if (scored > conceded) {
    row.won += 1;
    row.points += 3;
  } else if (scored === conceded) {
    row.drawn += 1;
    row.points += 1;
  } else {
    row.lost += 1;
  }
}

function byGoals(a: TableRow, b: TableRow): number {
  const gd = b.goalsFor - b.goalsAgainst - (a.goalsFor - a.goalsAgainst);
  if (gd !== 0) return gd;
  if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
  return a.clubId.localeCompare(b.clubId); // stable, deterministic last resort
}

export function sortTable(rows: TableRow[], fixtures: Fixture[], tiebreak: "gd" | "h2h"): TableRow[] {
  if (tiebreak === "gd") return rows.sort((a, b) => b.points - a.points || byGoals(a, b));

  // Head-to-head: group clubs level on points, rank each group by a mini-table of
  // the matches between them, then fall back to overall goal difference.
  rows.sort((a, b) => b.points - a.points);
  const out: TableRow[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i + 1;
    while (j < rows.length && rows[j].points === rows[i].points) j++;
    const group = rows.slice(i, j);
    if (group.length === 1) out.push(group[0]);
    else {
      const ids = new Set(group.map((r) => r.clubId));
      const mini = buildMini(ids, fixtures);
      group.sort((a, b) => {
        const ma = mini.get(a.clubId)!;
        const mb = mini.get(b.clubId)!;
        return (
          mb.points - ma.points ||
          mb.goalsFor - mb.goalsAgainst - (ma.goalsFor - ma.goalsAgainst) ||
          byGoals(a, b)
        );
      });
      out.push(...group);
    }
    i = j;
  }
  return out;
}

function buildMini(ids: Set<string>, fixtures: Fixture[]): Map<string, TableRow> {
  const mini = new Map<string, TableRow>([...ids].map((id) => [id, emptyRow(id)]));
  for (const f of fixtures) {
    if (!f.result || !ids.has(f.homeId) || !ids.has(f.awayId)) continue;
    addResult(mini.get(f.homeId)!, f.result.homeGoals, f.result.awayGoals);
    addResult(mini.get(f.awayId)!, f.result.awayGoals, f.result.homeGoals);
  }
  return mini;
}

/** Last results for a club, newest first: "W", "D" or "L". */
export function form(clubId: string, fixtures: Fixture[], count = 5): ("W" | "D" | "L")[] {
  const played = fixtures
    .filter((f) => f.result && (f.homeId === clubId || f.awayId === clubId))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, count);
  return played.map((f) => {
    const home = f.homeId === clubId;
    const us = home ? f.result!.homeGoals : f.result!.awayGoals;
    const them = home ? f.result!.awayGoals : f.result!.homeGoals;
    return us > them ? "W" : us === them ? "D" : "L";
  });
}
