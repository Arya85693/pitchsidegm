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
  return sortTable([...rows.values()], fixtures, options.tiebreak ?? "gd");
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
