/**
 * The three European competitions: who qualifies, the clubs from countries outside the game,
 * the European weeks of the calendar, and the league-phase draw. competitions.ts plays them.
 *
 * - **Clubs from outside the game** (Celtic, Salzburg, Slavia...) come from the real draw of the
 *   snapshot's season (pipeline/europe.py). They sit in a league that is never played
 *   (`external`), with their real squads, rated on the game's scale and set at their real
 *   strength by ClubElo (pipeline/build_world.py). Reputation comes from ClubElo by a straight
 *   line fitted on the game's own clubs. Each summer, positions their squads have lost are filled
 *   with new players at their level, the way they keep producing and buying players.
 * - **Qualification** follows the access list for the game's nine countries (ALLOCATION), the
 *   domestic cup winner goes to the Europa League, and the holders of the Champions League and
 *   Europa League enter the Champions League (the Conference League holder, the Europa League).
 *   The other places go to clubs from outside the game, the strongest first.
 * - **The first season** uses the real draw and dates, and in a Live save the real results so far.
 * - **The draw** (from the second season): 36 clubs in pots by standing; Champions League and
 *   Europa League clubs meet two clubs from each of four pots, Conference League clubs one from
 *   each of six; never a club from their own country, at most two from any one country.
 */
import { addDays, weekday } from "./calendar";
import { pull } from "./legacy";
import { ageOn, clampRating, overall } from "./ratings";
import { createRng, hashSeed, int, next, normal, pick, type Rng } from "./rng";
import { contractYears, wageDemand } from "./transfers/pricing";
import { freeShirtNumber } from "./development";
import type { Club, Fixture, League, Player, Position, SnapshotEurope } from "./types";
import { modelValue, roundMoney } from "./value";
import { windowDays } from "./international";
import { formatOf, isYearLeague } from "./formats";
import { playedLeagues, isExternalClub as isGuest, type GameWorld, type SeasonRecord } from "./world";

export type EuropeId = "ucl" | "uel" | "uecl";
export type QualRound = "po" | "q3" | "q2" | "q1";
export interface Allocation {
  ucl: number;
  uel: number;
  uecl: number;
  qual?: [EuropeId, QualRound][];
  cup?: [EuropeId, QualRound];
}

export const EUROPE_COMPS: { id: EuropeId; name: string; short: string; matchdays: number; pots: number; day: number }[] = [
  { id: "ucl", name: "Champions League", short: "UCL", matchdays: 8, pots: 4, day: 3 },
  { id: "uel", name: "Europa League", short: "UEL", matchdays: 8, pots: 4, day: 4 },
  { id: "uecl", name: "Conference League", short: "UECL", matchdays: 6, pots: 6, day: 4 },
];
export const SUPER_CUP = { id: "usc", name: "UEFA Super Cup", short: "Super Cup" };

export const EUROPE_TUNING = {
  clubs: 36,
  /** League-phase places straight into the round of 16, and the last place in the knockout play-offs. */
  direct: 8,
  playoffTo: 24,
  /**
   * Places for each country's top flight, by league position (the domestic cup winner adds a
   * Europa League place). The seven smaller countries (2026 association ranking, the 2024-27
   * access list) mostly enter qualifying: `qual` gives the places after the direct ones, each a
   * competition and the round it enters at, and `cup` the cup winner's.
   */
  allocation: {
    ENG: { ucl: 4, uel: 1, uecl: 1 }, ESP: { ucl: 4, uel: 1, uecl: 1 }, ITA: { ucl: 4, uel: 1, uecl: 1 },
    GER: { ucl: 4, uel: 1, uecl: 1 }, FRA: { ucl: 3, uel: 1, uecl: 1 }, NED: { ucl: 2, uel: 1, uecl: 1 },
    POR: { ucl: 2, uel: 1, uecl: 1 }, BEL: { ucl: 1, uel: 1, uecl: 1 }, TUR: { ucl: 1, uel: 1, uecl: 1 },
    CZE: { ucl: 1, uel: 0, uecl: 0, qual: [["ucl", "q2"], ["uel", "q2"], ["uecl", "q2"]], cup: ["uel", "po"] },
    GRE: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "po"], ["ucl", "q2"], ["uel", "q2"], ["uecl", "q2"]], cup: ["uel", "po"] },
    DEN: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "po"], ["ucl", "q2"], ["uecl", "q2"], ["uecl", "q2"]], cup: ["uel", "q3"] },
    NOR: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "po"], ["ucl", "q2"], ["uecl", "q2"], ["uecl", "q2"]], cup: ["uel", "q3"] },
    SUI: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "q2"], ["uecl", "q2"], ["uecl", "q2"]], cup: ["uel", "q1"] },
    AUT: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "q2"], ["uecl", "q2"], ["uecl", "q2"]], cup: ["uel", "q1"] },
    SCO: { ucl: 0, uel: 0, uecl: 0, qual: [["ucl", "q2"], ["uecl", "q2"], ["uecl", "q2"]], cup: ["uel", "q1"] },
  } as Record<string, Allocation>,
  /** Qualifying: a club entering later has fewer ties to win (standing points added to its chance). */
  roundHead: { po: 4, q3: 2, q2: 0, q1: -2 } as Record<QualRound, number>,
  /** Clubs from outside the game: the season's form on top of their standing, and at most this many per country in one competition. */
  guestForm: 3,
  guestPerCountry: 2,
  /** Their squads: a first twelve, then the rest of a squad of 24; and the levels against the
   *  squad's, shared out at random within the first twelve and within the rest. */
  guestSquad: [
    "GK", "CB", "CB", "LB", "RB", "DM", "CM", "CM", "AM", "LW", "RW", "ST",
    "GK", "CB", "CB", "LB", "RB", "DM", "CM", "AM", "LW", "RW", "ST", "GK",
  ] as Position[],
  guestLevels: [5, 4, 3, 2, 2, 1, 1, 0, 0, -1, -1, -2, -2, -3, -4, -5, -6, -7, -8, -9, -10, -12, -13, -15],
  /** A squad smaller than this (players lost to retirement, moves abroad and transfers) is filled
   *  to the shape of guestSquad with new players at the club's level; a bigger one is left alone. */
  guestMinSquad: 22,
  /** A club from outside the game with no ClubElo rating counts as this. */
  guestDefaultElo: 1500,
};

export const GUEST_LEAGUE: Omit<League, "clubIds"> = {
  id: "eur", name: "Rest of Europe", shortName: "Europe", country: "EUR", tier: 1,
  europe: { ucl: [], uel: [], uecl: [] }, relegation: [], external: true,
};

export { playedLeagues, isExternalClub as isGuest } from "./world";

// ---------------------------------------------------------------------------
// Clubs from outside the game
// ---------------------------------------------------------------------------

/** Best-14 average overall of a squad. */
function squadLevel(squad: Player[]): number {
  const best = squad.map((p) => overall(p)).sort((a, b) => b - a).slice(0, 14);
  return best.length ? best.reduce((a, b) => a + b, 0) / best.length : 0;
}

function fitLine(xs: number[], ys: number[]): { a: number; b: number } {
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, y) => s + y, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  const b = sxx ? sxy / sxx : 0;
  return { a: my - b * mx, b };
}

/** Squad level and reputation for a ClubElo rating, fitted on the game's top-flight clubs that have one. */
export function eloScale(world: GameWorld): { level: (elo: number) => number; reputation: (elo: number) => number } {
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) if (p.clubId && !p.retired) (squads.get(p.clubId) ?? squads.set(p.clubId, []).get(p.clubId)!).push(p);
  const clubs = playedLeagues(world).filter((l) => l.tier === 1).flatMap((l) => l.clubIds.map((id) => world.clubs[id])).filter((c) => c?.elo);
  const elo = clubs.map((c) => c.elo!);
  // Too few rated clubs to fit a line (a test world): a fixed scale.
  const few = clubs.length < 10;
  const lv = few ? { a: 72 - 1700 / 25, b: 1 / 25 } : fitLine(elo, clubs.map((c) => squadLevel(squads.get(c.id) ?? [])));
  const rp = few ? { a: 70 - 1700 / 8, b: 1 / 8 } : fitLine(elo, clubs.map((c) => c.reputation));
  return {
    level: (e) => lv.a + lv.b * e,
    reputation: (e) => Math.round(Math.max(35, Math.min(85, rp.a + rp.b * e))),
  };
}

const PALETTE = ["#1E5AA8", "#C8102E", "#00843D", "#111111", "#6A1B9A", "#F2A900", "#00A3E0", "#7A263A", "#FFFFFF", "#E35205"];

function abbrevOf(name: string, taken: Set<string>): string {
  const letters = name.normalize("NFKD").replace(/[^A-Za-z]/g, "").toUpperCase();
  for (const c of [letters.slice(0, 3), letters[0] + letters.slice(-2), letters.slice(0, 2) + letters.slice(-1)]) {
    if (c.length === 3 && !taken.has(c)) {
      taken.add(c);
      return c;
    }
  }
  return letters.slice(0, 3);
}

function guestRevenue(rep: number): number {
  return roundMoney(8_000_000 + 4_000_000 * Math.exp((rep - 60) / 7));
}

/** Make up a squad of 24 at a club's level, or top an existing one up to it. */
export function fillGuestSquad(world: GameWorld, club: Club, level: number, date: string, rng: Rng, generate: GeneratePlayer): void {
  const t = EUROPE_TUNING;
  const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired);
  const have = new Map<Position, number>();
  for (const p of squad) have.set(p.positions[0], (have.get(p.positions[0]) ?? 0) + 1);
  const want = new Map<Position, number>();
  for (const pos of t.guestSquad) want.set(pos, (want.get(pos) ?? 0) + 1);
  // A squad raided by bigger clubs: new signings make up part of the gap (a new squad has none).
  const gap = squad.length >= 14 ? Math.max(0, level - squadLevel(squad)) : 0;
  const levels = [...t.guestLevels];
  for (const [from, to] of [[0, 12], [12, levels.length]]) {
    for (let i = to - 1; i > from; i--) {
      const j = from + Math.floor(next(rng) * (i - from + 1));
      [levels[i], levels[j]] = [levels[j], levels[i]];
    }
  }
  t.guestSquad.forEach((position, rank) => {
    if ((have.get(position) ?? 0) > 0) {
      have.set(position, have.get(position)! - 1);
      return;
    }
    const current = clampRating(Math.round(level + levels[rank] + gap * 0.5 + normal(rng, 0, 1.5)));
    const age = rank < 14 ? int(rng, 21, 31) : int(rng, 18, 33);
    const potential = clampRating(Math.max(current, current + Math.round(Math.max(0, 25 - age) * 0.8 + normal(rng, 0, 1.5))));
    const nation = next(rng) < 0.65 && club.country !== "EUR" ? club.country : pick(rng, ["BRA", "ARG", "SRB", "CRO", "NGA", "GHA", "SEN", "CIV", "POR", "ESP", "FRA", "COL", "URU"]);
    const value = roundMoney(modelValue(current, age, potential, club.leagueId) * 0.7);
    const p = generate(world, { position, age, current, potential, value, nation, date, rng });
    p.clubId = club.id;
    p.contract = { wage: wageDemand(p, club, date, null), expires: Number(date.slice(0, 4)) + contractYears(age) };
    p.shirtNumber = freeShirtNumber(squad);
    world.players[p.id] = p;
    squad.push(p);
  });
}

export type GeneratePlayer = (
  world: GameWorld,
  o: { position: Position; age: number; current: number; potential: number; value: number; nation: string; date: string; rng: Rng },
) => Player;

/** Add the clubs from outside the game that this season's real draw needs, with their real
 *  players when the snapshot has them (a squad short of a position is filled at the club's level). */
export function addGuestClubs(world: GameWorld, europe: SnapshotEurope | undefined, generate: GeneratePlayer, players: Record<string, Player> = {}): void {
  if (!europe?.others.length || world.leagues.some((l) => l.id === GUEST_LEAGUE.id)) return;
  const scale = eloScale(world);
  const rng = createRng(hashSeed(world.meta.seed, "guests"));
  const taken = new Set(Object.values(world.clubs).map((c) => c.abbrev));
  const league: League = { ...GUEST_LEAGUE, clubIds: [] };
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(players)) if (p.clubId) (squads.get(p.clubId) ?? squads.set(p.clubId, []).get(p.clubId)!).push(p);
  for (const o of europe.others) {
    if (world.clubs[o.id]) continue;
    const elo = o.elo ?? EUROPE_TUNING.guestDefaultElo;
    const rep = scale.reputation(elo);
    const revenue = guestRevenue(rep);
    const h = hashSeed(o.id);
    const club: Club = {
      id: o.id, name: o.name, shortName: o.shortName.length > 16 ? o.shortName.slice(0, 16) : o.shortName,
      abbrev: abbrevOf(o.shortName, taken), leagueId: GUEST_LEAGUE.id, country: o.country ?? "EUR",
      colors: o.colors ?? { primary: PALETTE[h % PALETTE.length], secondary: PALETTE[h % PALETTE.length] === "#FFFFFF" ? "#111111" : "#FFFFFF" },
      badgeUrl: o.badgeUrl, stadium: o.stadium ?? null, capacity: o.capacity ?? Math.round(10_000 + Math.max(0, rep - 50) * 1500),
      reputation: rep, prestige: rep,
      finances: {
        balance: Math.round(revenue * 0.15), transferBudget: Math.round(revenue * 0.12),
        wageBudget: Math.round((revenue * 0.55) / 52), revenueBase: revenue, ownerWealth: 2, tier: 1,
      },
      tactics: { formation: pick(rng, ["4-3-3", "4-2-3-1", "4-4-2", "3-4-3"]), mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
      managerName: null, pointsAdjustment: 0, transferBanUntil: null,
      academy: { rating: Math.round(40 + (rep - 50) * 0.6), graduates: [] },
      source: { fotmobId: o.fotmobId }, elo,
    };
    world.clubs[club.id] = club;
    league.clubIds.push(club.id);
    const real = squads.get(club.id) ?? [];
    for (const p of real) world.players[p.id] = p;
    if (real.length < EUROPE_TUNING.guestMinSquad) fillGuestSquad(world, club, scale.level(elo), world.meta.date, rng, generate);
  }
  world.leagues.push(league);
}

/** Each summer: a squad that has shrunk below guestMinSquad is filled back up at its level. */
export function refreshGuests(world: GameWorld, generate: GeneratePlayer): void {
  const league = world.leagues.find((l) => l.id === GUEST_LEAGUE.id);
  if (!league) return;
  const scale = eloScale(world);
  const rng = createRng(hashSeed(world.meta.seed, "guests", world.meta.season));
  for (const id of league.clubIds) {
    const club = world.clubs[id];
    const size = Object.values(world.players).filter((p) => p.clubId === id && !p.retired).length;
    if (size < EUROPE_TUNING.guestMinSquad) fillGuestSquad(world, club, scale.level(club.elo ?? EUROPE_TUNING.guestDefaultElo), world.meta.date, rng, generate);
    club.finances.transferBudget = Math.round(club.finances.revenueBase * 0.12);
  }
}

// ---------------------------------------------------------------------------
// Who qualifies
// ---------------------------------------------------------------------------

export type Entrants = Record<EuropeId, string[]>;

/** Each top flight's Europe places by position, from the allocation (for finances and the table colours). */
export function setEuropePlaces(world: GameWorld): void {
  for (const l of playedLeagues(world)) {
    const a = l.tier === 1 ? EUROPE_TUNING.allocation[l.country] : undefined;
    if (!a) continue;
    const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
    l.europe = { ucl: range(1, a.ucl), uel: range(a.ucl + 1, a.uel), uecl: range(a.ucl + a.uel + 1, a.uecl) };
    // Qualifying places show as the competition they lead to.
    const at = a.ucl + a.uel + a.uecl;
    (a.qual ?? []).forEach(([comp], i) => l.europe[comp].push(at + i + 1));
  }
}

/**
 * Next season's clubs in each competition, strongest first. `record` is the season just
 * finished (null at the start of a save: reputation stands in for the table).
 */
export function europeEntrants(world: GameWorld, record: SeasonRecord | null): Entrants {
  const out: Entrants = { ucl: [], uel: [], uecl: [] };
  const taken = new Set<string>();
  const put = (comp: EuropeId, id: string | null | undefined) => {
    if (!id || taken.has(id) || !world.clubs[id]) return false;
    out[comp].push(id);
    taken.add(id);
    return true;
  };
  const finished = record?.season;
  const winner = (id: string) => (world.competitions ?? []).find((c) => c.id === id && c.season === finished)?.winnerId ?? null;
  // Holders first: the Champions League and Europa League winners into the Champions League.
  put("ucl", winner("ucl"));
  put("ucl", winner("uel"));
  put("uel", winner("uecl"));

  /** Clubs entering qualifying: the competition, and the head start of the round they enter at. */
  const qualifying: { id: string; comp: EuropeId; head: number }[] = [];
  const queued = (id: string) => qualifying.some((q) => q.id === id);
  for (const league of playedLeagues(world).filter((l) => l.tier === 1)) {
    const a = EUROPE_TUNING.allocation[league.country];
    if (!a) continue;
    const order = record?.tables[league.id]?.map((r) => r.clubId)
      ?? [...league.clubIds].sort((x, y) => world.clubs[y].reputation - world.clubs[x].reputation);
    let i = 0;
    const nextUp = () => {
      while (i < order.length && taken.has(order[i])) i++;
      return order[i++];
    };
    for (let k = 0; k < a.ucl; k++) put("ucl", nextUp());
    const cup = finished ? (world.competitions ?? []).find((c) => c.kind === "cup" && c.country === league.country && c.season === finished)?.winnerId : null;
    if (a.qual) {
      const head = EUROPE_TUNING.roundHead;
      const nextFree = () => {
        while (i < order.length && (taken.has(order[i]) || queued(order[i]))) i++;
        return order[i++];
      };
      for (const [comp, round] of a.qual) {
        const id = nextFree();
        if (id) qualifying.push({ id, comp, head: head[round] });
      }
      // The cup winner's place; if he's already in, it goes down the table.
      if (a.cup) {
        const id = cup && !taken.has(cup) && !queued(cup) ? cup : nextFree();
        if (id) qualifying.push({ id, comp: a.cup[0], head: head[a.cup[1]] });
      }
      continue;
    }
    // The cup winner takes a Europa League place; if he's already in, it goes down the table.
    if (!put("uel", cup)) put("uel", nextUp());
    for (let k = 0; k < a.uel; k++) put("uel", nextUp());
    for (let k = 0; k < a.uecl; k++) put("uecl", nextUp());
  }

  // The rest: clubs from outside the game, by standing and a season's form; then, if they run out,
  // the next clubs in the game's leagues.
  const guests = world.leagues.find((l) => l.id === GUEST_LEAGUE.id)?.clubIds ?? [];
  const rng = createRng(hashSeed(world.meta.seed, "entrants", world.meta.season));
  // Qualifying is played by the same measure: a club that falls short in one competition drops to
  // the next one down, as the losers of real qualifying rounds do.
  const form = new Map([...guests, ...qualifying.map((q) => q.id)].map((id) => [id, normal(rng, 0, EUROPE_TUNING.guestForm)]));
  const order = ["ucl", "uel", "uecl"] as EuropeId[];
  for (const comp of order) {
    const level = order.indexOf(comp);
    const ranked = [
      ...guests.map((id) => ({ id, s: pull(world.clubs[id]) + form.get(id)! })),
      ...qualifying.filter((q) => order.indexOf(q.comp) <= level)
        .map((q) => ({ id: q.id, s: pull(world.clubs[q.id]) + form.get(q.id)! + (q.comp === comp ? q.head : 0) })),
    ].sort((a, b) => b.s - a.s);
    const perCountry = new Map<string, number>();
    for (const id of out[comp]) perCountry.set(world.clubs[id].country, (perCountry.get(world.clubs[id].country) ?? 0) + 1);
    for (const { id } of ranked) {
      if (out[comp].length >= EUROPE_TUNING.clubs) break;
      const country = world.clubs[id].country;
      if (taken.has(id) || (perCountry.get(country) ?? 0) >= EUROPE_TUNING.guestPerCountry) continue;
      put(comp, id);
      perCountry.set(country, (perCountry.get(country) ?? 0) + 1);
    }
  }
  // Without clubs from outside the game (a test world), the competitions stay as small as they come.
  if (!guests.length) {
    for (const comp of ["ucl", "uel", "uecl"] as EuropeId[]) out[comp].sort((a, b) => pull(world.clubs[b]) - pull(world.clubs[a]));
    return out;
  }
  const spare = playedLeagues(world).filter((l) => l.tier === 1)
    .flatMap((l) => (record?.tables[l.id]?.map((r) => r.clubId) ?? [...l.clubIds].sort((x, y) => world.clubs[y].reputation - world.clubs[x].reputation)).map((id, pos) => ({ id, pos })))
    .sort((a, b) => a.pos - b.pos || pull(world.clubs[b.id]) - pull(world.clubs[a.id]));
  for (const comp of ["ucl", "uel", "uecl"] as EuropeId[]) {
    for (const { id } of spare) {
      if (out[comp].length >= EUROPE_TUNING.clubs) break;
      put(comp, id);
    }
  }
  for (const comp of ["ucl", "uel", "uecl"] as EuropeId[]) out[comp].sort((a, b) => pull(world.clubs[b]) - pull(world.clubs[a]));
  return out;
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export interface EuropeCalendar {
  /** Wednesdays of the league-phase weeks (8); the Conference League uses the 2nd to 7th. */
  leaguePhase: string[];
  playoff: string[];
  r16: string[];
  quarters: string[];
  semis: string[];
  finals: Record<EuropeId, string>;
  superCup: string;
}

/** A big league playing this many games from Tuesday to Thursday has a midweek round: no European week then. */
export const EUROPE_ROUND_GAMES = 5;

/** The day a competition plays in a European week (the Wednesday): Wednesday, or Thursday for the Europa and Conference League. */
export function matchDay(comp: EuropeId, wednesday: string, half = 1): string {
  if (comp === "ucl") return half === 0 ? addDays(wednesday, -1) : wednesday;
  return addDays(wednesday, 1);
}

/**
 * European weeks: Wednesdays from September to May with no top-flight football from Tuesday to
 * Thursday, spread the way UEFA's calendar is: eight league-phase weeks to the end of January,
 * then two weeks each for the knockout play-offs (February), the round of 16 (March), the
 * quarter-finals and semi-finals (April and May). Finals: the Europa League's ten days and the
 * Conference League's three days before the Champions League's, a week after the league season ends.
 */
export function europeCalendar(world: GameWorld, startYear: number, realEnd?: string): EuropeCalendar | null {
  // The big leagues' midweek rounds are fixed; the smaller ones (with a format) fit around Europe (moveAroundEurope).
  // A week is taken by a big league's midweek round (EUROPE_ROUND_GAMES or more games from Tuesday
  // to Thursday), not by one or two rescheduled games: those move out of the way (moveAroundEurope).
  const tops = new Set(playedLeagues(world).filter((l) => l.tier === 1 && !formatOf(l)).map((l) => l.id));
  const games = new Map<string, Map<string, number>>();
  for (const f of world.fixtures) {
    if (!tops.has(f.competitionId)) continue;
    const day = games.get(f.date) ?? games.set(f.date, new Map()).get(f.date)!;
    day.set(f.competitionId, (day.get(f.competitionId) ?? 0) + 1);
  }
  const roundIn = (wednesday: string) => {
    const per = new Map<string, number>();
    for (const k of [-1, 0, 1]) for (const [id, n] of games.get(addDays(wednesday, k)) ?? []) per.set(id, (per.get(id) ?? 0) + n);
    return [...per.values()].some((n) => n >= EUROPE_ROUND_GAMES);
  };
  // No European nights in international windows (international.ts).
  const intl = windowDays(world, startYear);
  const free: string[] = [];
  let d = `${startYear}-09-08`;
  while (weekday(d) !== 3) d = addDays(d, 1);
  for (; d <= `${startYear + 1}-05-14`; d = addDays(d, 7)) {
    if (!roundIn(d) && ![-1, 0, 1].some((k) => intl.has(addDays(d, k)))) free.push(d);
  }
  const between = (from: string, to: string, n: number): string[] | null => {
    const list = free.filter((x) => x > from && x < to);
    if (list.length < n) return null;
    const step = list.length / n;
    return Array.from({ length: n }, (_, i) => list[Math.floor(i * step + step / 2)]);
  };
  const lp = between(`${startYear}-09-08`, `${startYear + 1}-02-01`, 8);
  if (!lp) return null;
  // With the real league phase in place, the knockouts start after it.
  const po = between([lp[7], realEnd ?? ""].sort().pop()!, `${startYear + 1}-03-01`, 2);
  const r16 = po && between(po[1], `${startYear + 1}-04-01`, 2);
  const qf = r16 && between(r16[1], `${startYear + 1}-04-24`, 2);
  const sf = qf && between(qf[1], `${startYear + 1}-05-14`, 2);
  if (!po || !r16 || !qf || !sf) return null;
  // The finals come after every league's season but Norway's, which runs to December.
  const ends = new Set(playedLeagues(world).filter((l) => l.tier === 1 && !isYearLeague(l)).map((l) => l.id));
  const lastLeague = world.fixtures.filter((f) => ends.has(f.competitionId)).reduce((m, f) => (f.date > m ? f.date : m), `${startYear + 1}-05-20`);
  let sat = addDays([lastLeague, sf[1]].sort().pop()!, 7);
  while (weekday(sat) !== 6) sat = addDays(sat, 1);
  let sc = `${startYear}-08-08`;
  while (weekday(sc) !== 3) sc = addDays(sc, 1);
  return {
    leaguePhase: lp, playoff: po, r16, quarters: qf, semis: sf,
    finals: { ucl: sat, uel: addDays(sat, -10), uecl: addDays(sat, -3) },
    superCup: sc,
  };
}

// ---------------------------------------------------------------------------
// League-phase draw
// ---------------------------------------------------------------------------

/**
 * Opponents for every club: pots of equal size by standing (clubs come strongest first); each
 * club meets `matchdays / pots` clubs from every pot (its own included), never one from its own
 * country and at most two from any one country. The pattern of who meets whom is fixed (a ring
 * inside each pot, a shifted line between pots); the draw is which club takes which place in it,
 * and clubs are swapped within their pot until no rule is broken.
 */
export function drawOpponents(world: GameWorld, clubs: string[], pots: number, matchdays: number, seed: number): [string, string][] | null {
  const n = clubs.length / pots;
  const k = matchdays / pots;
  if (!Number.isInteger(n) || !Number.isInteger(k) || (k === 2 && n < 3) || (k === 1 && n % 2) || k > 2) return null;
  const countries = [...new Set(clubs.map((id) => world.clubs[id]?.country ?? id))];
  const countryOf = new Map(clubs.map((id) => [id, countries.indexOf(world.clubs[id]?.country ?? id)]));
  for (let attempt = 0; attempt < 10; attempt++) {
    const rng = createRng(seed + attempt * 7919);
    // Places: pot p, slot i. Pairs of places.
    const places: [number, number][] = [];
    const at = (p: number, i: number) => p * n + i;
    for (let a = 0; a < pots; a++) {
      if (k === 2) for (let i = 0; i < n; i++) places.push([at(a, i), at(a, (i + 1) % n)]);
      else for (let i = 0; i + 1 < n; i += 2) places.push([at(a, i), at(a, i + 1)]);
      for (let b = a + 1; b < pots; b++) {
        const shift = int(rng, 0, n - 1);
        for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) places.push([at(a, i), at(b, (i + shift + j) % n)]);
      }
    }
    const touching: number[][] = Array.from({ length: clubs.length }, () => []);
    places.forEach(([x, y], e) => { touching[x].push(e); touching[y].push(e); });
    // Who sits in each place.
    const seat = clubs.map((_, i) => i);
    for (let p = 0; p < pots; p++) {
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(next(rng) * (i + 1));
        [seat[at(p, i)], seat[at(p, j)]] = [seat[at(p, j)], seat[at(p, i)]];
      }
    }
    const c = (place: number) => countryOf.get(clubs[seat[place]])!;
    // Rule breaks around one place: same-country opponents, and opponents beyond two per country.
    const breaksAt = (place: number): number => {
      let bad = 0;
      const per = new Map<number, number>();
      for (const e of touching[place]) {
        const other = places[e][0] === place ? places[e][1] : places[e][0];
        const oc = c(other);
        if (oc === c(place)) bad += 2;
        per.set(oc, (per.get(oc) ?? 0) + 1);
      }
      for (const v of per.values()) if (v > 2) bad += v - 2;
      return bad;
    };
    const near: number[][] = touching.map((edges, place) => [...new Set([place, ...edges.map((e) => (places[e][0] === place ? places[e][1] : places[e][0]))])]);
    // A swap only changes the rule breaks at the two places and their opponents.
    const around = (i: number, j: number) => {
      let sum = 0;
      for (const q of new Set([...near[i], ...near[j]])) sum += breaksAt(q);
      return sum;
    };
    let cost = seat.reduce((sum, _, place) => sum + breaksAt(place), 0);
    for (let step = 0; step < 20_000 && cost > 0; step++) {
      const p = int(rng, 0, pots - 1);
      const i = at(p, int(rng, 0, n - 1));
      const j = at(p, int(rng, 0, n - 1));
      if (i === j) continue;
      const before = around(i, j);
      [seat[i], seat[j]] = [seat[j], seat[i]];
      const after = around(i, j);
      // Keep a swap that doesn't make things worse (and now and then one that does, to get unstuck).
      if (after <= before || next(rng) < 0.002) cost += after - before;
      else [seat[i], seat[j]] = [seat[j], seat[i]];
    }
    if (cost === 0) return places.map(([x, y]) => [clubs[seat[x]], clubs[seat[y]]]);
  }
  return null;
}

/**
 * Spread the pairs over matchdays, each club once a matchday: one matchday at a time, a
 * random set of pairs that covers every club once. Returns the matchday of each pair, or null.
 */
export function scheduleMatchdays(pairs: [string, string][], matchdays: number, seed: number): number[] | null {
  const clubs = [...new Set(pairs.flat())];
  const touching = new Map<string, number[]>(clubs.map((id) => [id, []]));
  pairs.forEach(([x, y], e) => { touching.get(x)!.push(e); touching.get(y)!.push(e); });
  for (let attempt = 0; attempt < 200; attempt++) {
    const rng = createRng(seed + attempt * 104729);
    const day = new Array<number>(pairs.length).fill(-1);
    let ok = true;
    for (let m = 0; m < matchdays && ok; m++) {
      const matched = new Set<string>();
      const chosen: number[] = [];
      let budget = 20_000;
      const go = (): boolean => {
        if (--budget < 0) return false;
        let best: string | null = null;
        let options: number[] = [];
        for (const id of clubs) {
          if (matched.has(id)) continue;
          const o = touching.get(id)!.filter((e) => day[e] < 0 && !matched.has(pairs[e][0] === id ? pairs[e][1] : pairs[e][0]));
          if (!o.length) return false;
          if (!best || o.length < options.length) { best = id; options = o; }
        }
        if (!best) return true;
        for (let i = options.length - 1; i > 0; i--) {
          const j = Math.floor(next(rng) * (i + 1));
          [options[i], options[j]] = [options[j], options[i]];
        }
        for (const e of options) {
          matched.add(pairs[e][0]); matched.add(pairs[e][1]); chosen.push(e);
          if (go()) return true;
          matched.delete(pairs[e][0]); matched.delete(pairs[e][1]); chosen.pop();
        }
        return false;
      };
      if (!go()) ok = false;
      else for (const e of chosen) day[e] = m;
    }
    if (ok && day.every((d) => d >= 0)) return day;
  }
  return null;
}

export function fixtureId(compId: string, season: string, round: number, homeId: string, awayId: string): string {
  return `${compId}-${season.slice(0, 4)}-r${round}-${homeId}-${awayId}`;
}

/** The real league phase of the snapshot's season, if it is this save's season. */
export function realLeaguePhase(world: GameWorld, europe: SnapshotEurope | undefined, comp: EuropeId, live: boolean): Fixture[] | null {
  const real = europe?.season === world.meta.season ? europe.competitions[comp] : undefined;
  if (!real || real.clubs.some((id) => !world.clubs[id])) return null;
  return real.fixtures.map((f) => {
    const played = live && !!f.result && f.date <= world.meta.date;
    return {
      id: fixtureId(comp, world.meta.season, f.round, f.homeId, f.awayId), competitionId: comp, season: world.meta.season,
      round: f.round, date: f.date, homeId: f.homeId, awayId: f.awayId,
      result: played ? f.result : null, real: played,
    };
  });
}

/** Guest clubs' ages move on like everyone's: used by tests. */
export function guestAges(world: GameWorld): number[] {
  return Object.values(world.players).filter((p) => p.clubId && isGuest(world, p.clubId)).map((p) => ageOn(p.birthDate, world.meta.date));
}
