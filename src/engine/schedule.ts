/**
 * Fixture generation for seasons after the first.
 *
 * The first season uses the real fixture list from the data snapshot. Later seasons
 * need their own: a double round robin (everyone plays everyone home and away),
 * built with the "circle method", spread over weekends from August to May with a
 * few midweek rounds and a winter break.
 */
import { addDays, weekday } from "./calendar";
import { createRng, hashSeed, next } from "./rng";
import type { Fixture } from "./types";

export interface ScheduleOptions {
  competitionId: string;
  season: string;           // "2027/2028"
  clubIds: string[];
  firstMatchday: string;    // ISO date, should be a Saturday
  /** Rounds to play midweek (Tuesday/Wednesday) instead of at the weekend, 1-based. */
  midweekRounds?: number[];
  /** Weekends with no league football (international breaks), as ISO Saturday dates. */
  breaks?: string[];
  seed: number;
}

/**
 * Round-robin pairings with the circle method. One club stays fixed and the others
 * rotate one place each round. With n clubs (n even) that gives n - 1 rounds in which
 * every pair meets exactly once. The second half of the season mirrors the first with
 * home and away swapped.
 */
export function roundRobin(clubIds: string[], seed: number): [string, string][][] {
  const rng = createRng(seed);
  const teams = [...clubIds];
  // Shuffle so the order of the source list doesn't decide the fixtures.
  for (let i = teams.length - 1; i > 0; i--) {
    const j = Math.floor(next(rng) * (i + 1));
    [teams[i], teams[j]] = [teams[j], teams[i]];
  }
  if (teams.length % 2 === 1) teams.push("BYE");
  const n = teams.length;
  const rounds: [string, string][][] = [];
  const rotating = teams.slice(1);
  for (let r = 0; r < n - 1; r++) {
    const order = [teams[0], ...rotating];
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = order[i];
      const b = order[n - 1 - i];
      if (a === "BYE" || b === "BYE") continue;
      // Alternate home and away so no club gets long home or away runs.
      pairs.push((r + i) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    rotating.unshift(rotating.pop()!);
  }
  const second = rounds.map((pairs) => pairs.map(([h, a]) => [a, h] as [string, string]));
  return [...rounds, ...second];
}

export function generateLeagueFixtures(opts: ScheduleOptions): Fixture[] {
  const rounds = roundRobin(opts.clubIds, hashSeed(opts.seed, opts.competitionId, opts.season));
  const midweek = new Set(opts.midweekRounds ?? []);
  const breaks = new Set(opts.breaks ?? []);
  const fixtures: Fixture[] = [];
  let saturday = opts.firstMatchday;
  while (weekday(saturday) !== 6) saturday = addDays(saturday, 1);

  rounds.forEach((pairs, index) => {
    const round = index + 1;
    let date: string;
    if (midweek.has(round)) {
      // Midweek round: the Tuesday after the previous weekend.
      date = addDays(saturday, -4);
    } else {
      while (breaks.has(saturday)) saturday = addDays(saturday, 7);
      date = saturday;
      saturday = addDays(saturday, 7);
    }
    pairs.forEach(([homeId, awayId], i) => {
      // Spread a weekend round over Saturday and Sunday.
      const matchDate = !midweek.has(round) && i >= Math.ceil(pairs.length * 0.6) ? addDays(date, 1) : date;
      fixtures.push({
        id: `${opts.competitionId}-${opts.season.slice(0, 4)}-r${round}-${homeId}-${awayId}`,
        competitionId: opts.competitionId,
        season: opts.season,
        round,
        date: matchDate,
        homeId,
        awayId,
        result: null,
        real: false,
      });
    });
  });
  return fixtures;
}

/**
 * A standard European calendar for a season starting in `startYear`: first matchday on the
 * second Saturday of August, international breaks in September, October, November and March,
 * a short winter pause, and midweek rounds in December and around the turn of the year.
 */
export function standardCalendar(startYear: number, rounds: number): { firstMatchday: string; breaks: string[]; midweekRounds: number[] } {
  let first = `${startYear}-08-08`;
  while (weekday(first) !== 6) first = addDays(first, 1);
  const breaks = [
    nthSaturday(startYear, 9, 1),
    nthSaturday(startYear, 10, 2),
    nthSaturday(startYear, 11, 3),
    nthSaturday(startYear + 1, 3, 4),
  ];
  return { firstMatchday: first, breaks, midweekRounds: midweekRoundsFor(rounds) };
}

/**
 * There are about 35 free weekends between mid-August and mid-May, so every round past 35
 * is played on a Tuesday. 38-round leagues need three midweek rounds and 34-round leagues
 * none; the Championship's 46 rounds need eleven, spread through the season, never two
 * in a row (two midweek rounds in a row would land on the same Tuesday).
 */
export function midweekRoundsFor(rounds: number): number[] {
  const weekends = 35;
  if (rounds <= weekends) return [];
  if (rounds === 38) return [15, 20, 30];
  const n = rounds - weekends;
  const first = 4;
  const last = rounds - 3;
  const step = (last - first) / Math.max(1, n - 1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let r = Math.round(first + i * step);
    if (out.length && r <= out[out.length - 1] + 1) r = out[out.length - 1] + 2;
    out.push(r);
  }
  return out;
}

function nthSaturday(year: number, month: number, n: number): string {
  let d = `${year}-${String(month).padStart(2, "0")}-01`;
  while (weekday(d) !== 6) d = addDays(d, 1);
  return addDays(d, 7 * (n - 1));
}
