/**
 * Phase 12: cups, the European competition and promotion play-offs.
 *
 * Every knockout competition works the same way:
 *   - a `plan` lists the rounds to come (name and one or two dates);
 *   - a round is drawn only once the round before it has finished, so the fixtures list
 *     only ever holds matches whose teams are known;
 *   - a tie is one match (cups, finals) or two legs (European knockouts, play-off semis);
 *     level ties go to a penalty shootout (there is no extra time in this version).
 *
 * The three European competitions (europe.ts draws them) start with a league phase of 36
 * clubs: 8 matchdays in the Champions League and Europa League, 6 in the Conference League.
 * The top 8 go into the round of 16, 9th to 24th play two-legged knockout play-offs for the
 * other 8 places, and 25th to 36th are out. Then a fixed bracket: 1st meets the winner of
 * 16th v 17th, and 1st and 2nd can only meet in the final. The Super Cup in August is the
 * Champions League winners against the Europa League winners, one match.
 */
import { addDays, seasonName, weekday } from "./calendar";
import {
  EUROPE_COMPS, EUROPE_TUNING, SUPER_CUP, drawOpponents, europeCalendar, playedLeagues, realLeaguePhase, scheduleMatchdays,
  type EuropeCalendar, type EuropeId, type Entrants,
} from "./europe";
import { createRng, hashSeed, next } from "./rng";
import { buildTable } from "./table";
import type { Fixture, NewsItem, SnapshotEurope, TableRow } from "./types";
import type { GameWorld } from "./world";
import { postNews } from "./news";
import { windowDays } from "./international";
import { isYearLeague, moveAroundEurope } from "./formats";

export type CompetitionKind = "cup" | "europe" | "super" | "playoff";

export interface Tie {
  id: string;
  /** First-named club: at home in a single match and in the first leg. */
  aId: string;
  /** null = a bye (aId goes through without playing). */
  bId: string | null;
  legs: string[];          // fixture ids
  winnerId: string | null;
  penalties?: { a: number; b: number };
}

export interface KnockoutRound {
  name: string;
  dates: string[];         // one date, or two for two legs
  ties: Tie[];
}

export interface Competition {
  id: string;
  name: string;
  shortName: string;
  kind: CompetitionKind;
  country: string | null;
  season: string;
  clubIds: string[];
  leaguePhase?: { dates: string[] };
  /** Knockout rounds still to be drawn, in order. */
  plan: { name: string; dates: string[] }[];
  rounds: KnockoutRound[];
  winnerId: string | null;
  /** Europe: the clubs that went straight into the knockouts, best first. */
  direct?: string[];
  /** Europe: league-phase places into the knockouts, and the last knockout play-off place. */
  format?: { direct: number; playoffTo: number };
  /** Play-offs: what winning means. */
  promotion?: { fromLeagueId: string; toLeagueId: string; tier1Position?: number };
}

export type CompWorld = GameWorld & { competitions?: Competition[] };

export const COMPETITION_TUNING = {
  /** A European competition with fewer clubs than the full 36 (a small test world): 4 straight to the quarter-finals, 5th to 12th in the play-offs. */
  smallDirect: 4,
  smallPlayoffTo: 12,
  smallMin: 12,
  /** Penalty shootouts: chance a kick is scored. */
  penaltyConversion: 0.76,
  /** A stronger side (by reputation) wins slightly more shootouts: per reputation point. */
  shootoutEdgePerRep: 0.004,
};

/** Domestic cup names by country code. */
export const CUP_NAMES: Record<string, { name: string; short: string }> = {
  ENG: { name: "FA Cup", short: "FA Cup" },
  ESP: { name: "Copa del Rey", short: "Copa" },
  GER: { name: "DFB-Pokal", short: "Pokal" },
  ITA: { name: "Coppa Italia", short: "Coppa" },
  FRA: { name: "Coupe de France", short: "CdF" },
  NED: { name: "KNVB Cup", short: "KNVB" },
  POR: { name: "Taça de Portugal", short: "Taça" },
  TUR: { name: "Turkish Cup", short: "Kupa" },
  BEL: { name: "Belgian Cup", short: "Cup" },
  SCO: { name: "Scottish Cup", short: "Cup" },
  AUT: { name: "ÖFB Cup", short: "ÖFB" },
  SUI: { name: "Swiss Cup", short: "Cup" },
  GRE: { name: "Greek Cup", short: "Cup" },
  NOR: { name: "Norwegian Cup", short: "NM" },
  CZE: { name: "Czech Cup", short: "Pohár" },
  DEN: { name: "Danish Cup", short: "Pokal" },
};
export const EUROPE_NAME = { id: "ucl", name: "Champions League", short: "UCL" };
export const EUROPE_IDS = new Set<string>([...EUROPE_COMPS.map((c) => c.id), SUPER_CUP.id]);

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function seasonTag(season: string): string {
  return season.slice(0, 4);
}

function fixtureFor(comp: Competition, round: number, leg: number, date: string, homeId: string, awayId: string): Fixture {
  return {
    id: `${comp.id}-${seasonTag(comp.season)}-r${round}${leg > 1 ? `-l${leg}` : ""}-${homeId}-${awayId}`,
    competitionId: comp.id,
    season: comp.season,
    round,
    date,
    homeId,
    awayId,
    result: null,
    real: false,
  };
}

function addFixtures(world: CompWorld, fixtures: Fixture[]): void {
  world.fixtures.push(...fixtures);
  world.fixtures.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function shuffle<T>(items: T[], seed: number): T[] {
  const rng = createRng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next(rng) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Bracket order of seeds 1..n: 1 and 2 can only meet in the final (n = 8: 1, 8, 4, 5, 2, 7, 3, 6). */
export function bracketOrder(n: number): number[] {
  if (n <= 2) return [1, 2].slice(0, n);
  return bracketOrder(n / 2).flatMap((s) => [s, n + 1 - s]);
}

function roundName(teams: number): string {
  if (teams === 2) return "Final";
  if (teams === 4) return "Semi-finals";
  if (teams === 8) return "Quarter-finals";
  return `Round of ${teams}`;
}

/** Fixtures of a competition, optionally only one round. */
export function competitionFixtures(world: CompWorld, compId: string, round?: number): Fixture[] {
  return world.fixtures.filter((f) => f.competitionId === compId && (round === undefined || f.round === round));
}

export function isCompetitionId(world: CompWorld, id: string): boolean {
  return (world.competitions ?? []).some((c) => c.id === id);
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/**
 * Wednesdays from `from` to `to` with no league football from Tuesday to Thursday, so a
 * cup or European night never lands two days from a league match. `competitionIds`
 * limits which fixtures count (a country's cup only cares about that country's leagues).
 */
export function freeWednesdays(world: CompWorld, from: string, to: string, competitionIds?: Set<string>): string[] {
  const busy = new Set(
    world.fixtures.filter((f) => !competitionIds || competitionIds.has(f.competitionId)).map((f) => f.date),
  );
  // International windows too (international.ts).
  const year = Number(from.slice(0, 4)) - (from.slice(5) < "07-01" ? 1 : 0);
  for (const y of [year, year + 1]) for (const day of windowDays(world, y)) busy.add(day);
  let d = from;
  while (weekday(d) !== 3) d = addDays(d, 1);
  const out: string[] = [];
  for (; d <= to; d = addDays(d, 7)) {
    if (!busy.has(addDays(d, -1)) && !busy.has(d) && !busy.has(addDays(d, 1))) out.push(d);
  }
  return out;
}

/** Pick `n` dates spread evenly through a sorted list (taking them out of the list). */
function spread(dates: string[], n: number): string[] {
  if (n <= 0 || dates.length === 0) return [];
  if (n >= dates.length) return dates.splice(0, dates.length);
  const picked: string[] = [];
  const step = dates.length / n;
  const idx = Array.from({ length: n }, (_, i) => Math.floor(i * step + step / 2));
  for (const i of idx) picked.push(dates[i]);
  for (const p of picked) dates.splice(dates.indexOf(p), 1);
  return picked;
}

function firstSaturdayAfter(date: string): string {
  let d = addDays(date, 1);
  while (weekday(d) !== 6) d = addDays(d, 1);
  return d;
}

// ---------------------------------------------------------------------------
// Creating competitions
// ---------------------------------------------------------------------------

export interface SeasonCompetitionOptions {
  /** The real draw of the snapshot's season (used when it is this save's season). */
  real?: SnapshotEurope;
  /** A Live save: real results so far count, and the domestic cups wait for next season. */
  live?: boolean;
}

/**
 * Create this season's European competitions, the Super Cup and the domestic cups. `entrants`
 * are each European competition's clubs (best first). Called when a season's league fixtures
 * are in place.
 */
export function createSeasonCompetitions(world: CompWorld, entrants: Entrants, opts: SeasonCompetitionOptions = {}): Competition[] {
  const season = world.meta.season;
  const startYear = Number(seasonTag(season));
  // Norway's season runs to December: the other leagues' end decides the cup finals' dates.
  const yearIds = new Set(world.leagues.filter(isYearLeague).map((l) => l.id));
  const lastLeagueDate = world.fixtures.filter((f) => !yearIds.has(f.competitionId)).reduce((m, f) => (f.date > m ? f.date : m), `${startYear}-08-01`);
  const from = `${startYear}-09-10`;
  const to = `${startYear + 1}-05-15`;
  const created: Competition[] = [];

  const real = opts.real?.season === season ? opts.real : undefined;
  const realEnd = real ? Object.values(real.competitions).flatMap((c) => c?.fixtures ?? []).reduce((m, f) => (f.date > m ? f.date : m), "") : undefined;
  const made = europeCalendar(world, startYear, realEnd || undefined);
  // The first season keeps UEFA's real knockout dates, each round whose weeks are free of
  // top-flight football from Tuesday to Thursday.
  const cal = made && real?.calendar ? withRealDates(world, made, real.calendar) : made;
  // The smaller leagues move their midweek games out of the European weeks.
  if (cal) moveAroundEurope(world as GameWorld, [...cal.leaguePhase, ...cal.playoff, ...cal.r16, ...cal.quarters, ...cal.semis]);
  if (cal) {
    for (const def of EUROPE_COMPS) {
      const comp = createEurope(world, def, entrants[def.id] ?? [], cal, opts);
      if (comp) created.push(comp);
    }
    const superCup = createSuperCup(world, cal, opts);
    if (superCup) created.push(superCup);
  }
  // A domestic cup night never lands in a European week: the league phase, and the knockout
  // weeks still to be drawn.
  const europeDates = new Set<string>();
  const nights = [
    ...world.fixtures.filter((f) => EUROPE_IDS.has(f.competitionId)).map((f) => f.date),
    ...created.flatMap((c) => c.plan.flatMap((p) => p.dates)),
  ];
  for (const n of nights) for (const d of [-2, -1, 0, 1, 2]) europeDates.add(addDays(n, d));

  if (opts.live) {
    world.competitions = [...(world.competitions ?? []).filter((c) => c.season !== season), ...created];
    return created;
  }
  // Domestic cups: every club of the country, top and second tier.
  const countries = [...new Set(playedLeagues(world).map((l) => l.country))];
  for (const country of countries) {
    const names = CUP_NAMES[country];
    if (!names) continue;
    const leagues = playedLeagues(world).filter((l) => l.country === country).sort((a, b) => a.tier - b.tier);
    const clubIds = leagues.flatMap((l) => l.clubIds);
    if (clubIds.length < 4) continue;
    let size = 1;
    while (size * 2 <= clubIds.length) size *= 2;
    const roundsNeeded = Math.log2(size) + (clubIds.length > size ? 1 : 0);
    // Each country has its own calendar: free of its own league football and of European nights.
    const countryPool = freeWednesdays(world, from, to, new Set(leagues.map((l) => l.id)))
      .filter((d) => !europeDates.has(d));
    const dates = spread(countryPool, roundsNeeded - 1);
    // A calendar-year league (Norway) is left out here too: its last game is in December, and the
    // season can't end until every cup has a winner.
    const countryLast = world.fixtures
      .filter((f) => !yearIds.has(f.competitionId) && leagues.some((l) => l.id === f.competitionId))
      .reduce((m, f) => (f.date > m ? f.date : m), lastLeagueDate);
    const final = firstSaturdayAfter([countryLast, ...dates].sort().pop()!);
    if (dates.length < roundsNeeded - 1) continue;
    const plan: Competition["plan"] = [];
    let teams = clubIds.length > size ? size * 2 : size;
    const allDates = [...dates, final];
    for (let i = 0; i < roundsNeeded; i++) {
      plan.push({ name: i === 0 && clubIds.length > size ? "First round" : roundName(teams), dates: [allDates[i]] });
      teams = i === 0 && clubIds.length > size ? size : teams / 2;
    }
    const comp: Competition = {
      id: `${country.toLowerCase()}-cup`, name: names.name, shortName: names.short, kind: "cup",
      country, season, clubIds, plan, rounds: [], winnerId: null,
    };
    // Round one: the weakest clubs play, the strongest get byes so the next round has `size` clubs.
    const strength = (id: string) => {
      const league = leagues.find((l) => l.clubIds.includes(id));
      return (league ? (3 - league.tier) * 100 : 0) + (world.clubs[id]?.reputation ?? 0);
    };
    const ranked = [...clubIds].sort((a, b) => strength(b) - strength(a));
    const playing = clubIds.length > size ? (clubIds.length - size) * 2 : clubIds.length;
    const byes = ranked.slice(0, clubIds.length - playing);
    drawRound(world, comp, ranked.slice(clubIds.length - playing), byes, false);
    created.push(comp);
  }

  world.competitions = [...(world.competitions ?? []).filter((c) => c.season !== season), ...created];
  return created;
}

/**
 * One European competition. The first season of a save uses the real draw if the snapshot has
 * it; otherwise 36 clubs drawn from pots, or (a world with fewer clubs) a smaller one.
 */
function createEurope(
  world: CompWorld, def: (typeof EUROPE_COMPS)[number], entrants: string[], cal: EuropeCalendar, opts: SeasonCompetitionOptions,
): Competition | null {
  const t = COMPETITION_TUNING;
  const season = world.meta.season;
  const lpDates = def.matchdays === 8 ? cal.leaguePhase : cal.leaguePhase.slice(1, 1 + def.matchdays);
  const real = realLeaguePhase(world, opts.real, def.id, !!opts.live);
  // A Live save joins mid-season: only a real draw can be picked up part-way through.
  if (opts.live && !real) return null;
  let clubs: string[];
  if (real) clubs = [...new Set(real.flatMap((f) => [f.homeId, f.awayId]))];
  else if (entrants.length >= EUROPE_TUNING.clubs) clubs = entrants.slice(0, EUROPE_TUNING.clubs);
  else clubs = entrants.slice(0, entrants.length - (entrants.length % 2));
  if (clubs.length < t.smallMin) return null;
  const full = clubs.length >= EUROPE_TUNING.clubs;
  const format = full ? { direct: EUROPE_TUNING.direct, playoffTo: EUROPE_TUNING.playoffTo } : { direct: t.smallDirect, playoffTo: t.smallPlayoffTo };
  // Knockout weeks: the Champions League on Wednesday (half the ties Tuesday), the others on Thursday.
  const night = (dates: string[]) => dates.map((d) => (def.id === "ucl" ? d : addDays(d, 1)));
  const plan: Competition["plan"] = [{ name: "Knockout play-offs", dates: night(cal.playoff) }];
  if (format.direct === 8) plan.push({ name: "Round of 16", dates: night(cal.r16) });
  plan.push(
    { name: "Quarter-finals", dates: night(cal.quarters) },
    { name: "Semi-finals", dates: night(cal.semis) },
    { name: "Final", dates: [cal.finals[def.id]] },
  );
  const comp: Competition = {
    id: def.id, name: def.name, shortName: def.short, kind: "europe", country: null, season,
    clubIds: clubs, leaguePhase: { dates: real ? realRoundDates(real) : night(lpDates) },
    plan, rounds: [], winnerId: null, format,
  };
  if (real) {
    // A real match that should have been played by now but has no result (postponed) is played tomorrow.
    for (const f of real) if (!f.result && f.date <= world.meta.date) f.date = addDays(world.meta.date, 1);
    addFixtures(world, real);
    return comp;
  }
  const seed = hashSeed(world.meta.seed, comp.id, season);
  const matchdays = Math.min(def.matchdays, clubs.length - 1);
  let fixtures: Fixture[] | null = null;
  if (full) {
    const pairs = drawOpponents(world, clubs, def.pots, def.matchdays, seed);
    const day = pairs && scheduleMatchdays(pairs, def.matchdays, seed);
    if (pairs && day) fixtures = balanceHomeAway(comp, pairs.map(([a, b], i) => fixtureFor(comp, day[i] + 1, 1, comp.leaguePhase!.dates[day[i]], a, b)));
  }
  if (!fixtures) {
    comp.leaguePhase = { dates: comp.leaguePhase!.dates.slice(0, matchdays) };
    fixtures = leaguePhaseFixtures(world, comp);
  }
  addFixtures(world, def.id === "ucl" ? splitNights(fixtures) : fixtures);
  return comp;
}

function realRoundDates(fixtures: Fixture[]): string[] {
  const first = new Map<number, string>();
  for (const f of fixtures) if (!first.has(f.round) || f.date < first.get(f.round)!) first.set(f.round, f.date);
  return [...first.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d);
}

function withRealDates(world: CompWorld, made: EuropeCalendar, real: NonNullable<SnapshotEurope["calendar"]>): EuropeCalendar {
  const tops = new Set(playedLeagues(world).filter((l) => l.tier === 1).map((l) => l.id));
  const busy = new Set(world.fixtures.filter((f) => tops.has(f.competitionId)).map((f) => f.date));
  const free = (wed: string) => [-1, 0, 1].every((d) => !busy.has(addDays(wed, d)));
  const pick = (r: string[], m: string[]) => (r.length === m.length && r.every(free) ? r : m);
  const out = {
    ...made,
    playoff: pick(real.playoff, made.playoff), r16: pick(real.r16, made.r16),
    quarters: pick(real.quarters, made.quarters), semis: pick(real.semis, made.semis), finals: real.finals,
  };
  // Rounds still in order (a made-up round may sit between real ones).
  const seq = [...out.playoff, ...out.r16, ...out.quarters, ...out.semis];
  return seq.every((d, i) => i === 0 || d > seq[i - 1]) ? out : made;
}

/** Champions League weeks: half of each matchday's games on the Tuesday. */
function splitNights(fixtures: Fixture[]): Fixture[] {
  const seen = new Map<number, number>();
  return fixtures.map((f) => {
    const i = seen.get(f.round) ?? 0;
    seen.set(f.round, i + 1);
    return i % 2 === 0 ? { ...f, date: addDays(f.date, -1) } : f;
  });
}

/** The Super Cup: last season's Champions League winners against its Europa League winners. */
function createSuperCup(world: CompWorld, cal: EuropeCalendar, opts: SeasonCompetitionOptions): Competition | null {
  const season = world.meta.season;
  const real = opts.real?.season === season ? opts.real.superCup : undefined;
  let pair: [string, string] | null = null;
  let date = cal.superCup;
  let result: Fixture["result"] = null;
  if (real && world.clubs[real.homeId] && world.clubs[real.awayId]) {
    pair = [real.homeId, real.awayId];
    date = real.date;
    if (opts.live && real.result && real.date <= world.meta.date) result = real.result;
  } else {
    const last = seasonName(Number(seasonTag(season)) - 1);
    const winner = (id: EuropeId) => (world.competitions ?? []).find((c) => c.id === id && c.season === last)?.winnerId;
    const a = winner("ucl");
    const b = winner("uel");
    if (a && b && a !== b) pair = [a, b];
  }
  if (!pair || (date <= world.meta.date && !result) || (opts.live && !real)) return null;
  const comp: Competition = {
    id: SUPER_CUP.id, name: SUPER_CUP.name, shortName: SUPER_CUP.short, kind: "super", country: null, season,
    clubIds: pair, plan: [{ name: "Final", dates: [date] }], rounds: [], winnerId: null,
  };
  drawRoundInOrder(world, comp, pair, true);
  if (result) {
    const f = world.fixtures.find((x) => x.id === comp.rounds[0].ties[0].legs[0])!;
    f.result = result;
    f.real = true;
    resolveTie(world, comp.rounds[0].ties[0]);
    comp.winnerId = comp.rounds[0].ties[0].winnerId;
  }
  return comp;
}

/** League-phase fixtures for a small competition: each club meets `matchdays` different opponents, half at home. */
function leaguePhaseFixtures(world: CompWorld, comp: Competition): Fixture[] {
  const dates = comp.leaguePhase!.dates;
  const country = (id: string) => world.clubs[id]?.country ?? "";
  const seed = hashSeed(world.meta.seed, comp.id, comp.season);
  for (let attempt = 0; attempt < 200; attempt++) {
    const met = new Set<string>();
    const homes = new Map<string, number>();
    const fixtures: Fixture[] = [];
    let ok = true;
    for (let md = 0; md < dates.length && ok; md++) {
      const order = shuffle(comp.clubIds, seed + attempt * 101 + md);
      const used = new Set<string>();
      for (const a of order) {
        if (used.has(a)) continue;
        // Prefer an opponent from another country; fall back to anyone not yet met.
        const options = order.filter((b) => b !== a && !used.has(b) && !met.has([a, b].sort().join("|")));
        const b = options.find((x) => country(x) !== country(a)) ?? options[0];
        if (!b) { ok = false; break; }
        used.add(a); used.add(b);
        met.add([a, b].sort().join("|"));
        const [home, away] = (homes.get(a) ?? 0) <= (homes.get(b) ?? 0) ? [a, b] : [b, a];
        homes.set(home, (homes.get(home) ?? 0) + 1);
        fixtures.push(fixtureFor(comp, md + 1, 1, dates[md], home, away));
      }
    }
    if (!ok) continue;
    return balanceHomeAway(comp, fixtures);
  }
  throw new Error("Could not draw the league phase.");
}

/**
 * Give every club exactly half its league-phase games at home. Every club plays an even
 * number of games, so the fixtures (as a graph) have an Euler circuit: a walk using each
 * fixture once. Walking it and making the club we leave from the home side means every
 * club is left as often as it is arrived at: half home, half away.
 */
function balanceHomeAway(comp: Competition, fixtures: Fixture[]): Fixture[] {
  const adj = new Map<string, number[]>();
  fixtures.forEach((f, i) => {
    adj.set(f.homeId, [...(adj.get(f.homeId) ?? []), i]);
    adj.set(f.awayId, [...(adj.get(f.awayId) ?? []), i]);
  });
  const used = new Array(fixtures.length).fill(false);
  const home: (string | null)[] = new Array(fixtures.length).fill(null);
  for (const start of adj.keys()) {
    // Hierholzer's algorithm, iterative.
    const stack: string[] = [start];
    while (stack.length) {
      const v = stack[stack.length - 1];
      const edges = adj.get(v)!;
      while (edges.length && used[edges[edges.length - 1]]) edges.pop();
      if (!edges.length) { stack.pop(); continue; }
      const e = edges.pop()!;
      used[e] = true;
      const f = fixtures[e];
      const other = f.homeId === v ? f.awayId : f.homeId;
      home[e] = v;
      stack.push(other);
    }
  }
  return fixtures.map((f, i) =>
    home[i] === f.homeId ? f : fixtureFor(comp, f.round, 1, f.date, f.awayId, f.homeId));
}

/**
 * A safety net: if a planned date has already passed when the round is drawn (a round
 * before it ran late), move the legs to the next days instead of losing the matches.
 */
function futureDates(world: CompWorld, dates: string[]): string[] {
  const today = world.meta.date;
  if (dates.every((d) => d > today)) return dates;
  return dates.map((_, i) => addDays(today, 2 + i * 3));
}

/**
 * Draw the next planned round. `clubs` are paired off (randomly unless `seeded`, in which
 * case first plays last, second plays second-to-last...). `byes` go straight through.
 */
function drawRound(world: CompWorld, comp: Competition, clubs: string[], byes: string[], seeded: boolean): KnockoutRound {
  const planned = comp.plan.shift();
  if (!planned) throw new Error(`${comp.name} has no round left to draw.`);
  const step = { ...planned, dates: comp.rounds.length === 0 && !comp.leaguePhase ? planned.dates : futureDates(world, planned.dates) };
  const roundNo = 100 + comp.rounds.length + 1;
  const order = seeded ? clubs : shuffle(clubs, hashSeed(world.meta.seed, comp.id, comp.season, roundNo));
  const round: KnockoutRound = { name: step.name, dates: step.dates, ties: [] };
  const fixtures: Fixture[] = [];
  const pairs: [string, string][] = [];
  if (seeded) for (let i = 0; i < order.length / 2; i++) pairs.push([order[i], order[order.length - 1 - i]]);
  else for (let i = 0; i + 1 < order.length; i += 2) pairs.push([order[i], order[i + 1]]);

  pairs.forEach(([x, y], i) => {
    // Cups: a lower-division club gets home advantage against a bigger one.
    let [a, b] = [x, y];
    if (comp.kind === "cup") {
      const tier = (id: string) => world.leagues.find((l) => l.clubIds.includes(id))?.tier ?? 1;
      if (tier(b) > tier(a)) [a, b] = [b, a];
    }
    const tie: Tie = { id: `${comp.id}-${seasonTag(comp.season)}-${roundNo}-${i}`, aId: a, bId: b, legs: [], winnerId: null };
    step.dates.forEach((date, leg) => {
      const f = leg === 0 ? fixtureFor(comp, roundNo, 1, date, a, b) : fixtureFor(comp, roundNo, 2, date, b, a);
      tie.legs.push(f.id);
      fixtures.push(f);
    });
    round.ties.push(tie);
  });
  byes.forEach((id, i) => round.ties.push({ id: `${comp.id}-${seasonTag(comp.season)}-${roundNo}-bye${i}`, aId: id, bId: null, legs: [], winnerId: id }));
  comp.rounds.push(round);
  addFixtures(world, fixtures);
  return round;
}

/** A two-legged or one-match play-off. `seededClubs` best first; 1 v 4, 2 v 3. */
export function createPlayoff(
  world: CompWorld,
  opts: { id: string; name: string; shortName: string; country: string; clubs: string[]; afterDate: string; twoLegs: boolean; promotion: Competition["promotion"] },
): Competition {
  const wed = (() => { let d = addDays(opts.afterDate, 1); while (weekday(d) !== 3) d = addDays(d, 1); return d; })();
  const plan: Competition["plan"] = [];
  if (opts.clubs.length === 4) {
    plan.push({ name: "Play-off semi-finals", dates: opts.twoLegs ? [wed, addDays(wed, 3)] : [wed] });
    plan.push({ name: "Play-off final", dates: [addDays(wed, 10)] });
  } else {
    plan.push({ name: "Play-off", dates: opts.twoLegs ? [wed, addDays(wed, 3)] : [wed] });
  }
  const comp: Competition = {
    id: opts.id, name: opts.name, shortName: opts.shortName, kind: "playoff", country: opts.country,
    season: world.meta.season, clubIds: opts.clubs, plan, rounds: [], winnerId: null, promotion: opts.promotion,
  };
  world.competitions = [...(world.competitions ?? []), comp];
  drawRound(world, comp, opts.clubs, [], true);
  return comp;
}

// ---------------------------------------------------------------------------
// Playing on
// ---------------------------------------------------------------------------

/** The league-phase table. */
export function leaguePhaseTable(world: CompWorld, comp: Competition): TableRow[] {
  return buildTable(comp.clubIds, world.fixtures.filter((f) => f.competitionId === comp.id && f.round < 100), { tiebreak: "gd" });
}

function shootout(world: CompWorld, tie: Tie): { a: number; b: number } {
  const t = COMPETITION_TUNING;
  const rng = createRng(hashSeed(world.meta.seed, tie.id, "pens"));
  const edge = ((world.clubs[tie.aId]?.reputation ?? 70) - (world.clubs[tie.bId ?? ""]?.reputation ?? 70)) * t.shootoutEdgePerRep;
  const pA = t.penaltyConversion + edge;
  const pB = t.penaltyConversion - edge;
  let a = 0;
  let b = 0;
  for (let k = 0; k < 5; k++) {
    if (next(rng) < pA) a++;
    if (next(rng) < pB) b++;
  }
  while (a === b) {
    const sa = next(rng) < pA;
    const sb = next(rng) < pB;
    a += sa ? 1 : 0;
    b += sb ? 1 : 0;
  }
  return { a, b };
}

/** Decide a tie whose legs have all been played. */
export function resolveTie(world: CompWorld, tie: Tie): void {
  if (tie.winnerId || !tie.bId) return;
  const legs = tie.legs.map((id) => world.fixtures.find((f) => f.id === id));
  if (legs.some((f) => !f?.result)) return;
  let a = 0;
  let b = 0;
  for (const f of legs as Fixture[]) {
    a += f.homeId === tie.aId ? f.result!.homeGoals : f.result!.awayGoals;
    b += f.homeId === tie.aId ? f.result!.awayGoals : f.result!.homeGoals;
  }
  if (a !== b) tie.winnerId = a > b ? tie.aId : tie.bId;
  else {
    tie.penalties = shootout(world, tie);
    tie.winnerId = tie.penalties.a > tie.penalties.b ? tie.aId : tie.bId;
  }
}

/**
 * After each day's matches: decide finished ties, draw the next rounds, finish
 * competitions, and write the news. Returns competitions that finished today.
 */
export function advanceCompetitions(world: CompWorld): Competition[] {
  const finished: Competition[] = [];
  const t = COMPETITION_TUNING;
  for (const comp of world.competitions ?? []) {
    if (comp.winnerId || comp.season !== world.meta.season) continue;
    // League phase finished: seed the knockouts from the table.
    if (comp.leaguePhase && comp.rounds.length === 0) {
      const lp = world.fixtures.filter((f) => f.competitionId === comp.id && f.round < 100);
      if (lp.length === 0 || lp.some((f) => !f.result)) continue;
      const table = leaguePhaseTable(world, comp).map((r) => r.clubId);
      const f = comp.format ?? { direct: t.smallDirect, playoffTo: t.smallPlayoffTo };
      const direct = table.slice(0, f.direct);
      // Play-offs: 9th v 24th, 10th v 23rd... the lower-placed club at home first.
      const po = table.slice(f.direct, f.playoffTo);
      const order: string[] = [];
      for (let i = 0; i < po.length / 2; i++) order.push(po[po.length - 1 - i], po[i]);
      drawRoundInOrder(world, comp, order);
      comp.direct = direct;
      const stage = f.direct === 8 ? "round of 16" : "quarter-finals";
      news(world, comp, `${comp.name}: league phase complete`,
        `${direct.map((id) => world.clubs[id]?.shortName).join(", ")} go straight into the ${stage}. ` +
        `${table.slice(f.playoffTo).map((id) => world.clubs[id]?.shortName).join(", ")} are out.`, 2, direct);
      continue;
    }
    const round = comp.rounds[comp.rounds.length - 1];
    if (!round) continue;
    for (const tie of round.ties) resolveTie(world, tie);
    if (round.ties.some((x) => !x.winnerId)) continue;
    const winners = round.ties.map((x) => x.winnerId!);

    if (comp.plan.length === 0) {
      comp.winnerId = winners[0];
      finished.push(comp);
      const tie = round.ties[0];
      const loser = tie.aId === comp.winnerId ? tie.bId : tie.aId;
      const pens = tie.penalties ? ` on penalties (${Math.max(tie.penalties.a, tie.penalties.b)}-${Math.min(tie.penalties.a, tie.penalties.b)})` : "";
      const w = world.clubs[comp.winnerId];
      const headline = `${w?.name} win the ${comp.name}${pens}`;
      news(world, comp, headline, `${w?.name} beat ${world.clubs[loser ?? ""]?.name ?? "their opponents"} in the ${round.name.toLowerCase()}.`, 3, [comp.winnerId, ...(loser ? [loser] : [])]);
      continue;
    }

    // Europe: after the play-offs, a fixed bracket. Play-off tie i was place (d+1+i) v (3d-i)
    // for d clubs straight through; its winner meets place (d-i), so 1st meets the winner of
    // 16th v 17th. Ties in bracket order, so 1st and 2nd can only meet in the final.
    const direct = comp.direct;
    if (comp.kind === "europe" && direct && comp.rounds.length === 1) {
      const order: string[] = [];
      for (const seed of bracketOrder(direct.length)) order.push(winners[direct.length - seed], direct[seed - 1]);
      drawRoundInOrder(world, comp, order);
    } else if (comp.kind === "playoff" || comp.kind === "europe") {
      // A fixed bracket: winners meet in order (1 v 2, 3 v 4).
      drawRoundInOrder(world, comp, winners);
    } else {
      drawRound(world, comp, winners, [], false);
    }
    if (comp.kind !== "playoff" && comp.plan.length === 0) {
      const last = comp.rounds[comp.rounds.length - 1].ties[0];
      news(world, comp, `${comp.name} final set: ${world.clubs[last.aId]?.name} v ${world.clubs[last.bId ?? ""]?.name}`,
        `The final is on ${comp.rounds[comp.rounds.length - 1].dates[0]}.`, 2, [last.aId, last.bId ?? ""]);
    }
  }
  return finished;
}

/** Draw the next planned round in a fixed order: pairs 0-1, 2-3, ... */
function drawRoundInOrder(world: CompWorld, comp: Competition, order: string[], keepDates = false): void {
  const planned = comp.plan.shift()!;
  const step = { ...planned, dates: keepDates ? planned.dates : futureDates(world, planned.dates) };
  const roundNo = 100 + comp.rounds.length + 1;
  const round: KnockoutRound = { name: step.name, dates: step.dates, ties: [] };
  const fixtures: Fixture[] = [];
  for (let i = 0; i + 1 < order.length; i += 2) {
    const [a, b] = [order[i], order[i + 1]];
    const tie: Tie = { id: `${comp.id}-${seasonTag(comp.season)}-${roundNo}-${i / 2}`, aId: a, bId: b, legs: [], winnerId: null };
    // Champions League two-legged ties: half on the Tuesday.
    const tuesday = comp.id === "ucl" && step.dates.length === 2 && (i / 2) % 2 === 0 && !keepDates && step.dates === planned.dates;
    step.dates.forEach((date, leg) => {
      const day = tuesday ? addDays(date, -1) : date;
      const f = leg === 0 ? fixtureFor(comp, roundNo, 1, day, a, b) : fixtureFor(comp, roundNo, 2, day, b, a);
      tie.legs.push(f.id);
      fixtures.push(f);
    });
    round.ties.push(tie);
  }
  comp.rounds.push(round);
  addFixtures(world, fixtures);
}

function news(world: CompWorld, comp: Competition, headline: string, body: string, importance: NewsItem["importance"], clubIds: string[]): void {
  const userIn = clubIds.includes(world.meta.userClubId) || comp.clubIds.includes(world.meta.userClubId);
  const userCountry = world.clubs[world.meta.userClubId]?.country;
  // Domestic competitions of other countries stay out of the user's news.
  if (comp.country && comp.country !== userCountry && !userIn) return;
  postNews(world, {
    date: world.meta.date,
    category: "results",
    headline,
    body,
    clubIds: clubIds.filter(Boolean),
    playerIds: [],
    importance: userIn ? importance : (Math.max(1, importance - 1) as NewsItem["importance"]),
  });
}

/** Every competition of the current season has a winner. */
export function competitionsComplete(world: CompWorld): boolean {
  return (world.competitions ?? []).filter((c) => c.season === world.meta.season).every((c) => c.winnerId);
}

/** The display name for a competition id: a league or a cup. */
export function competitionName(world: CompWorld, id: string): string {
  return world.leagues.find((l) => l.id === id)?.name ?? world.competitions?.find((c) => c.id === id)?.name ?? id;
}
