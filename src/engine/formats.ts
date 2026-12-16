/**
 * League formats: how a league's season is played when it is more than a double round robin.
 *
 * Six of the leagues split late in the season. After the regular phase the table is cut into
 * groups (a championship group at the top, one or two below), each group plays its own round
 * robin, and the points come with the clubs (halved in Greece's middle group). A club can't
 * finish above a club in a higher group, whatever its points. Scotland and Switzerland play the
 * regular phase three times round (33 rounds of 12 clubs).
 *
 * The groups' fixtures don't exist until the regular phase is over: they are made the day it
 * ends (splitDay), at weekends after it, as the leagues do.
 */
import { addDays, seasonStartYear, weekday } from "./calendar";
import { createRng, hashSeed, next } from "./rng";
import { roundRobin } from "./schedule";
import { buildTable } from "./table";
import type { Fixture, League } from "./types";
import type { GameWorld } from "./world";

export interface SplitGroup {
  name: string;
  size: number;
  /**
   * 1: everyone plays everyone once (home to the club with fewer home games so far), 2: home and
   * away, 0: no more league games, the regular phase's order stands (Czechia's 7th to 10th play a
   * knockout for prize money instead).
   */
  legs: 0 | 1 | 2;
  /** The regular phase's points are halved for this group: rounded down (a club rounded down goes ahead on a tie) or up (Greece's 5th to 8th). */
  halve?: "down" | "up";
}

export interface LeagueFormat {
  /** Rounds before the split. */
  regular: number;
  /** The groups after it, top to bottom; their sizes add up to the league's. None: no split. */
  groups: SplitGroup[];
  tiebreak?: "gd" | "h2h";
  /** Generated seasons: the first matchday's month-day (the Saturday on or after it), and the winter break's first and last Saturdays. */
  start?: string;
  winter?: [string, string];
  /**
   * Norway: the season is the calendar year (March to December), not the game's July to June.
   * It ends on its own (yearLeagueDay in season.ts) and the next one's fixtures are made in January.
   */
  calendar?: "year";
  /** A calendar-year league's breaks, as month-day Saturdays (international weekends, the summer break). */
  breaks?: string[];
  /** A calendar-year league's last weekend (month-day): rounds that don't fit before it go midweek. */
  end?: string;
}

export const LEAGUE_FORMATS: Record<string, LeagueFormat> = {
  // No winter break since 2025-26 (the SPFL plays through January).
  sco1: { regular: 33, groups: [{ name: "Top six", size: 6, legs: 1 }, { name: "Bottom six", size: 6, legs: 1 }], start: "08-01" },
  // Points were halved at the split from 2018-19 to 2025-26; the clubs voted to stop from 2026-27.
  aut1: { regular: 22, groups: [{ name: "Championship group", size: 6, legs: 2 }, { name: "Qualification group", size: 6, legs: 2 }], start: "07-31", winter: ["12-19", "02-06"] },
  sui1: { regular: 33, groups: [{ name: "Championship group", size: 6, legs: 1 }, { name: "Relegation group", size: 6, legs: 1 }], start: "07-24", winter: ["12-26", "01-16"] },
  den1: { regular: 22, groups: [{ name: "Championship group", size: 6, legs: 2 }, { name: "Relegation group", size: 6, legs: 2 }], start: "07-24", winter: ["12-12", "02-13"] },
  gre1: { regular: 26, groups: [{ name: "Championship play-offs", size: 4, legs: 2 }, { name: "Europe play-offs", size: 4, legs: 2, halve: "up" }, { name: "Relegation play-outs", size: 6, legs: 2 }], tiebreak: "h2h", start: "08-22", winter: ["12-26", "01-02"] },
  // A normal year: late March to early December, off for the international weekends and two
  // summer weeks (2026 started early, 14 March, only to fit the World Cup break).
  nor1: { regular: 30, groups: [], calendar: "year", start: "04-01", end: "12-05",
    breaks: ["06-05", "06-12", "07-03", "07-10", "09-04", "10-09", "11-13"] },
  cze1: { regular: 30, groups: [{ name: "Championship group", size: 6, legs: 1 }, { name: "Play-off group", size: 4, legs: 0 }, { name: "Relegation group", size: 6, legs: 1 }], tiebreak: "h2h", start: "07-25", winter: ["12-19", "01-30"] },
};

export function formatOf(league: Pick<League, "id">): LeagueFormat | undefined {
  return LEAGUE_FORMATS[league.id];
}

export function isYearLeague(league: Pick<League, "id">): boolean {
  return formatOf(league)?.calendar === "year";
}

/** The game season (July to June) a date falls in. */
export function gameSeasonOf(date: string): string {
  const y = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 7 ? y : y - 1;
  return `${start}/${start + 1}`;
}

/**
 * A calendar-year league's season: a double round robin from March to December at weekends,
 * clear of its breaks; rounds that don't fit before its last weekend are played on Wednesdays
 * spread through the summer and autumn. Each fixture carries the game season of its date.
 */
export function yearFixtures(league: League, year: number, seed: number): Fixture[] {
  const f = formatOf(league)!;
  const pairs = roundRobin(league.clubIds, hashSeed(seed, league.id, String(year)));
  const breaks = new Set((f.breaks ?? []).map((md) => saturdayOnOrAfter(`${year}-${md}`)));
  const end = `${year}-${f.end ?? "12-06"}`;
  const sats = saturdays(`${year}-${f.start ?? "03-13"}`, end).filter((d) => !breaks.has(d));
  const midweek = Math.max(0, pairs.length - sats.length);
  // Midweek rounds: evenly through the season, on the Wednesday after a weekend round.
  const dates: string[] = [];
  const every = midweek ? Math.floor(sats.length / (midweek + 1)) : 0;
  let left = midweek;
  for (let i = 0; dates.length < pairs.length; i++) {
    const sat = sats[Math.min(i, sats.length - 1)];
    dates.push(sat);
    if (left > 0 && every > 0 && (i + 1) % every === 0 && dates.length < pairs.length) { dates.push(addDays(sat, 4)); left--; }
  }
  const out: Fixture[] = [];
  pairs.forEach((round, i) => {
    const date = dates[i];
    const midweekRound = weekday(date) === 3;
    round.forEach(([homeId, awayId], k) => {
      const day = !midweekRound && k >= Math.ceil(round.length * 0.6) ? addDays(date, 1) : date;
      out.push({ id: `${league.id}-${year}-r${i + 1}-${homeId}-${awayId}`, competitionId: league.id, season: gameSeasonOf(day), round: i + 1, date: day, homeId, awayId, result: null, real: false });
    });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
}

/** Tie-breaks: head-to-head in Spain, Italy and the leagues that say so; goal difference elsewhere. */
export function tiebreakOf(league: Pick<League, "id" | "country">): "gd" | "h2h" {
  return formatOf(league)?.tiebreak ?? (league.country === "ESP" || league.country === "ITA" ? "h2h" : "gd");
}

/** League games a club plays in a season (the top group's, in a split league). */
export function seasonGames(league: Pick<League, "id" | "clubIds">): number {
  const f = formatOf(league);
  if (!f) return (league.clubIds.length - 1) * 2;
  const top = f.groups[0];
  return f.regular + (top ? (top.size - 1) * top.legs : 0);
}

/** Rounds the regular phase needs from these clubs' pairings: a double round robin, then a third time round if the format asks. */
function regularPairings(clubIds: string[], rounds: number, seed: number): [string, string][][] {
  const double = roundRobin(clubIds, seed);
  const out = double.slice(0, rounds);
  if (rounds <= double.length) return out;
  // The third time round: the first half's pairings, at home to the club with fewer home games so far.
  const home = new Map<string, number>();
  for (const r of out) for (const [h] of r) home.set(h, (home.get(h) ?? 0) + 1);
  for (let i = 0; out.length < rounds; i++) {
    const pairs = double[i % double.length].map(([a, b]) => {
      const pair: [string, string] = (home.get(a) ?? 0) <= (home.get(b) ?? 0) ? [a, b] : [b, a];
      home.set(pair[0], (home.get(pair[0]) ?? 0) + 1);
      return pair;
    });
    out.push(pairs);
  }
  return out;
}

function saturdayOnOrAfter(date: string): string {
  let d = date;
  while (weekday(d) !== 6) d = addDays(d, 1);
  return d;
}

/** Every Saturday from `from` to `to` (inclusive). */
function saturdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = saturdayOnOrAfter(from); d <= to; d = addDays(d, 7)) out.push(d);
  return out;
}

/** Fixtures for rounds played on these weekends, Saturday and Sunday. */
function datedRounds(leagueId: string, season: string, rounds: [string, string][][], firstRound: number, dates: string[], tag: string): Fixture[] {
  const out: Fixture[] = [];
  rounds.forEach((pairs, i) => {
    const date = dates[i];
    pairs.forEach(([homeId, awayId], k) => {
      const day = k >= Math.ceil(pairs.length * 0.6) ? addDays(date, 1) : date;
      out.push({
        id: `${leagueId}-${season.slice(0, 4)}-${tag}${firstRound + i}-${homeId}-${awayId}`,
        competitionId: leagueId, season, round: firstRound + i, date: day, homeId, awayId, result: null, real: false,
      });
    });
  });
  return out;
}

/** Weekends for `count` rounds from `from`, skipping the breaks. */
function weekends(from: string, count: number, breaks: Set<string>): string[] {
  const out: string[] = [];
  for (let d = saturdayOnOrAfter(from); out.length < count; d = addDays(d, 7)) if (!breaks.has(d)) out.push(d);
  return out;
}

/** International weekends: September, October, November and March. */
function intlBreaks(startYear: number): string[] {
  const nth = (y: number, m: number, n: number) => addDays(saturdayOnOrAfter(`${y}-${String(m).padStart(2, "0")}-01`), 7 * (n - 1));
  return [nth(startYear, 9, 1), nth(startYear, 10, 2), nth(startYear, 11, 3), nth(startYear + 1, 3, 4)];
}

function breaksFor(f: LeagueFormat, startYear: number): Set<string> {
  const out = new Set(intlBreaks(startYear));
  if (f.winter) for (const d of saturdays(`${startYear}-${f.winter[0]}`, `${startYear + (f.winter[1] < f.winter[0] ? 1 : 0)}-${f.winter[1]}`)) out.add(d);
  return out;
}

/** A generated season's regular phase for a league with a format. */
export function formatFixtures(league: League, season: string, seed: number): Fixture[] {
  const f = formatOf(league)!;
  const year = seasonStartYear(season);
  const rounds = regularPairings(league.clubIds, f.regular, hashSeed(seed, league.id, season));
  const dates = weekends(`${year}-${f.start ?? "08-08"}`, rounds.length, breaksFor(f, year));
  return datedRounds(league.id, season, rounds, 1, dates, "r");
}

/** The real fixture list may stop short of the regular phase (Switzerland's third round is drawn later): the rest is added after it. */
export function completeRegular(world: GameWorld): void {
  for (const league of world.leagues) {
    const f = formatOf(league);
    if (!f || f.calendar === "year") continue;
    const own = world.fixtures.filter((x) => x.competitionId === league.id);
    const last = own.reduce((m, x) => Math.max(m, x.round), 0);
    // A Live save after the real split: the groups are read off the regular phase's table.
    if (last > f.regular && f.groups.length && !splitGroups(league, world.meta.season)) {
      const order = buildTable(league.clubIds, own.filter((x) => x.round <= f.regular), { tiebreak: tiebreakOf(league) }).map((r) => r.clubId);
      const groups: string[][] = [];
      let at = 0;
      for (const g of f.groups) { groups.push(order.slice(at, at + g.size)); at += g.size; }
      league.split = { season: world.meta.season, groups };
    }
    if (!own.length || last >= f.regular) continue;
    const all = regularPairings(league.clubIds, f.regular, hashSeed(world.meta.seed, league.id, world.meta.season));
    // The missing rounds: the third time round, home to the club with fewer home games so far.
    const home = new Map<string, number>();
    for (const x of own) home.set(x.homeId, (home.get(x.homeId) ?? 0) + 1);
    const extra = all.slice(last).map((pairs) => pairs.map(([a, b]) => {
      const pair: [string, string] = (home.get(a) ?? 0) <= (home.get(b) ?? 0) ? [a, b] : [b, a];
      home.set(pair[0], (home.get(pair[0]) ?? 0) + 1);
      return pair;
    }));
    const lastDate = own.reduce((m, x) => (x.date > m ? x.date : m), own[0].date);
    const year = seasonStartYear(world.meta.season);
    const dates = weekends(addDays(lastDate, 5), extra.length, breaksFor(f, year));
    world.fixtures.push(...datedRounds(league.id, world.meta.season, extra, last + 1, dates, "r"));
  }
  world.fixtures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
}

/** The groups after the split, once it has happened this season. */
export function splitGroups(league: League, season: string): string[][] | null {
  return league.split && league.split.season === season ? league.split.groups : null;
}

/**
 * The day after the regular phase ends: the table is cut into its groups, and each group's
 * fixtures are made at the weekends that follow.
 */
export function splitDay(world: GameWorld, date: string, table: (leagueId: string) => { clubId: string }[]): string[] {
  const done: string[] = [];
  for (const league of world.leagues) {
    const f = formatOf(league);
    if (!f || !f.groups.length || splitGroups(league, world.meta.season)) continue;
    const regular = world.fixtures.filter((x) => x.competitionId === league.id && x.round <= f.regular);
    if (!regular.length || regular.some((x) => !x.result)) continue;
    const order = table(league.id).map((r) => r.clubId);
    const groups: string[][] = [];
    let at = 0;
    for (const g of f.groups) { groups.push(order.slice(at, at + g.size)); at += g.size; }
    league.split = { season: world.meta.season, groups };
    const home = new Map<string, number>();
    for (const x of regular) home.set(x.homeId, (home.get(x.homeId) ?? 0) + 1);
    const lastDate = regular.reduce((m, x) => (x.date > m ? x.date : m), date);
    const year = seasonStartYear(world.meta.season);
    const rng = createRng(hashSeed(world.meta.seed, league.id, "split", world.meta.season));
    const rounds = Math.max(...f.groups.map((g) => (g.size - 1) * g.legs));
    if (!rounds) { done.push(league.id); continue; }
    const dates = weekends(addDays(lastDate, 5), rounds, breaksFor(f, year));
    groups.forEach((clubs, gi) => {
      const g = f.groups[gi];
      if (!g.legs) return;
      let pairs = roundRobin(clubs, Math.floor(next(rng) * 1e9)).slice(0, (clubs.length - 1) * g.legs);
      // One leg: at home to the club with fewer home games this season, the higher-placed on a tie.
      if (g.legs === 1) {
        const rank = new Map(order.map((id, i) => [id, i]));
        pairs = pairs.map((r) => r.map(([a, b]) => {
          const ha = home.get(a) ?? 0, hb = home.get(b) ?? 0;
          const pair: [string, string] = ha < hb || (ha === hb && rank.get(a)! < rank.get(b)!) ? [a, b] : [b, a];
          home.set(pair[0], (home.get(pair[0]) ?? 0) + 1);
          return pair;
        }));
      }
      world.fixtures.push(...datedRounds(league.id, world.meta.season, pairs, f.regular + 1, dates, `g${gi}-`));
    });
    done.push(league.id);
  }
  if (done.length) world.fixtures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  return done;
}

/** The table options a league's format adds: the split, once it has happened. */
export function splitOption(league: League, season: string): { regular: number; groups: string[][]; halve?: ("down" | "up" | undefined)[] } | undefined {
  const f = formatOf(league);
  const groups = splitGroups(league, season);
  if (!f || !groups) return undefined;
  return f.groups.some((g) => g.halve) ? { regular: f.regular, groups, halve: f.groups.map((g) => g.halve) } : { regular: f.regular, groups };
}

/** League games in a season for a league id (a double round robin of `n` when it isn't found). */
export function gamesIn(world: Pick<GameWorld, "leagues">, leagueId: string | null | undefined, n: number): number {
  const league = world.leagues.find((l) => l.id === leagueId);
  return league ? seasonGames(league) : (n - 1) * 2;
}

/**
 * The smaller leagues fit around Europe, as they do in real life: a midweek game of theirs in a
 * European week (Tuesday to Thursday) moves a week on, and on again, until it finds a midweek
 * with no European football and neither club playing within two days.
 */
export function moveAroundEurope(world: GameWorld, wednesdays: string[]): number {
  const euro = new Set<string>();
  for (const w of wednesdays) for (const d of [-1, 0, 1]) euro.add(addDays(w, d));
  const busy = new Map<string, Set<string>>();
  for (const f of world.fixtures) for (const id of [f.homeId, f.awayId]) (busy.get(id) ?? busy.set(id, new Set()).get(id)!).add(f.date);
  const near = (id: string, d: string) => [-2, -1, 0, 1, 2].some((k) => busy.get(id)?.has(addDays(d, k)));
  let moved = 0;
  for (const f of world.fixtures) {
    const league = world.leagues.find((l) => l.id === f.competitionId);
    // The smaller leagues' midweek games, and a big league's odd rescheduled game (its full
    // midweek rounds never fall in a European week: europeCalendar).
    if (!league || (!formatOf(league) && league.tier !== 1) || f.result || !euro.has(f.date)) continue;
    busy.get(f.homeId)?.delete(f.date);
    busy.get(f.awayId)?.delete(f.date);
    let d = addDays(f.date, 7);
    for (let i = 0; i < 30 && (euro.has(d) || near(f.homeId, d) || near(f.awayId, d)); i++) d = addDays(d, 7);
    f.date = d;
    busy.get(f.homeId)?.add(d);
    busy.get(f.awayId)?.add(d);
    moved++;
  }
  if (moved) world.fixtures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1));
  return moved;
}
