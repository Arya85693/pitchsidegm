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
 * The European competition starts with a league phase: 20 clubs, 8 matchdays, each club
 * meets 8 different opponents (4 at home, 4 away, never one from its own country if it can
 * be avoided). The top 4 go straight to the quarter-finals, 5th to 12th play a two-legged
 * play-off round for the other four places, and 13th to 20th are out.
 */
import { addDays, weekday } from "./calendar";
import { createRng, hashSeed, next } from "./rng";
import { buildTable } from "./table";
import type { Fixture, NewsItem, TableRow } from "./types";
import type { GameWorld } from "./world";
import { postNews } from "./news";

export type CompetitionKind = "cup" | "europe" | "playoff";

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
  /** Europe: the clubs that went straight to the quarter-finals, best first. */
  direct?: string[];
  /** Play-offs: what winning means. */
  promotion?: { fromLeagueId: string; toLeagueId: string; tier1Position?: number };
}

export type CompWorld = GameWorld & { competitions?: Competition[] };

export const COMPETITION_TUNING = {
  europeClubs: 20,
  leaguePhaseMatchdays: 8,
  /** League-phase places going straight to the quarter-finals, and the last play-off place. */
  directToQuarters: 4,
  playoffTo: 12,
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
};
export const EUROPE_NAME = { id: "ucl", name: "Champions League", short: "UCL" };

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

/**
 * Create this season's domestic cups and the European competition. `europe` lists the
 * qualified clubs (best first). Called when a season's league fixtures are in place.
 */
export function createSeasonCompetitions(world: CompWorld, europe: string[]): Competition[] {
  const season = world.meta.season;
  const startYear = Number(seasonTag(season));
  const lastLeagueDate = world.fixtures.reduce((m, f) => (f.date > m ? f.date : m), `${startYear}-08-01`);
  const from = `${startYear}-09-10`;
  const to = `${startYear + 1}-05-15`;
  // Europe is for top-flight clubs, so only top-flight fixtures block its dates.
  const topFlights = new Set(world.leagues.filter((l) => l.tier === 1).map((l) => l.id));
  const pool = freeWednesdays(world, from, to, topFlights);
  const europeDates = new Set<string>();
  const created: Competition[] = [];
  const t = COMPETITION_TUNING;

  // Europe first: it has the fixed shape and the most dates.
  if (europe.length >= 10) {
    const clubs = europe.slice(0, t.europeClubs - (Math.min(europe.length, t.europeClubs) % 2));
    const lp = spread(pool.filter((d) => d < `${startYear + 1}-02-01`), t.leaguePhaseMatchdays);
    for (const d of lp) pool.splice(pool.indexOf(d), 1);
    // Each knockout round comes strictly after the one before it.
    const take = (after: string, before: string, n: number) =>
      spread(pool.filter((d) => d > after && d < before), n).map((d) => (pool.splice(pool.indexOf(d), 1), d));
    const lpEnd = lp[lp.length - 1] ?? `${startYear}-09-01`;
    const playoff = take(lpEnd, `${startYear + 1}-03-01`, 2);
    const quarters = take(playoff[1] ?? lpEnd, `${startYear + 1}-04-12`, 2);
    const semis = take(quarters[1] ?? lpEnd, `${startYear + 1}-05-16`, 2);
    // The final comes after the semi-finals and after the league season, whichever is later.
    const final = addDays(firstSaturdayAfter([lastLeagueDate, ...semis].sort().pop()!), 7);
    if (lp.length === t.leaguePhaseMatchdays && playoff.length === 2 && quarters.length === 2 && semis.length === 2) {
      const comp: Competition = {
        id: EUROPE_NAME.id, name: EUROPE_NAME.name, shortName: EUROPE_NAME.short, kind: "europe",
        country: null, season, clubIds: clubs,
        leaguePhase: { dates: lp },
        plan: [
          { name: "Knockout play-offs", dates: playoff },
          { name: "Quarter-finals", dates: quarters },
          { name: "Semi-finals", dates: semis },
          { name: "Final", dates: [final] },
        ],
        rounds: [], winnerId: null,
      };
      addFixtures(world, leaguePhaseFixtures(world, comp));
      created.push(comp);
      for (const d of [...lp, ...playoff, ...quarters, ...semis]) europeDates.add(d);
    }
  }

  // Domestic cups: every club of the country, top and second tier.
  const countries = [...new Set(world.leagues.map((l) => l.country))];
  for (const country of countries) {
    const names = CUP_NAMES[country];
    if (!names) continue;
    const leagues = world.leagues.filter((l) => l.country === country).sort((a, b) => a.tier - b.tier);
    const clubIds = leagues.flatMap((l) => l.clubIds);
    if (clubIds.length < 4) continue;
    let size = 1;
    while (size * 2 <= clubIds.length) size *= 2;
    const roundsNeeded = Math.log2(size) + (clubIds.length > size ? 1 : 0);
    // Each country has its own calendar: free of its own league football and of European nights.
    const countryPool = freeWednesdays(world, from, to, new Set(leagues.map((l) => l.id)))
      .filter((d) => !europeDates.has(d));
    const dates = spread(countryPool, roundsNeeded - 1);
    const countryLast = world.fixtures
      .filter((f) => leagues.some((l) => l.id === f.competitionId))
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

/** League-phase fixtures: each club meets `matchdays` different opponents, half at home. */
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
      const direct = table.slice(0, t.directToQuarters);
      drawRound(world, comp, table.slice(t.directToQuarters, t.playoffTo), [], true);
      comp.direct = direct;
      news(world, comp, `${comp.name}: league phase complete`,
        `${direct.map((id) => world.clubs[id]?.shortName).join(", ")} go straight to the quarter-finals. ` +
        `${table.slice(t.playoffTo).map((id) => world.clubs[id]?.shortName).join(", ")} are out.`, 2, direct);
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

    // Europe: the quarter-final draw is seeded (1st plays the winner of 8th v 9th, ...).
    const direct = comp.direct;
    if (comp.kind === "europe" && direct && comp.rounds.length === 1) {
      // Play-off tie i was seed (5+i) v (12-i); its winner meets direct seed (4-i), so
      // 1st meets the winner of 8th v 9th, 2nd the winner of 7th v 10th, and so on.
      const quarter: string[] = [];
      for (let i = 0; i < direct.length; i++) quarter.push(direct[i], winners[direct.length - 1 - i]);
      drawRoundInOrder(world, comp, quarter);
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
function drawRoundInOrder(world: CompWorld, comp: Competition, order: string[]): void {
  const planned = comp.plan.shift()!;
  const step = { ...planned, dates: futureDates(world, planned.dates) };
  const roundNo = 100 + comp.rounds.length + 1;
  const round: KnockoutRound = { name: step.name, dates: step.dates, ties: [] };
  const fixtures: Fixture[] = [];
  for (let i = 0; i + 1 < order.length; i += 2) {
    const [a, b] = [order[i], order[i + 1]];
    const tie: Tie = { id: `${comp.id}-${seasonTag(comp.season)}-${roundNo}-${i / 2}`, aId: a, bId: b, legs: [], winnerId: null };
    step.dates.forEach((date, leg) => {
      const f = leg === 0 ? fixtureFor(comp, roundNo, 1, date, a, b) : fixtureFor(comp, roundNo, 2, date, b, a);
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
