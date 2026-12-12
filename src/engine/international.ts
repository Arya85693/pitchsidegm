/**
 * International football: the national teams and their competitions. The real 2026/27 fixtures
 * (the Nations League, Euro 2028 qualifying and AFCON 2027 qualifying, from Wikipedia) come first;
 * after them the game draws the cycle itself: the Nations League every two years, the Euros, the
 * Copa América, the Africa Cup of Nations and the World Cup, each with its qualifiers.
 *
 * A national-team match is worked out quickly from the two teams' strength (no full match engine):
 * the Elo rating the save started with (eloratings.net), the squad the game picks now against the
 * one it had then, and recent results. The players called up earn caps and goals, tire, can get
 * hurt, and miss their clubs' games while they are away; after a summer tournament they take a
 * three-week holiday.
 */
import { addDays, weekday } from "./calendar";
import { addMatchLoad, injuryRisk, musclePerMinute, playsThrough, recordInjury, regainSharpness, rollInjury } from "./injuries";
import { postInbox } from "./inbox";
import { injuryStory, postNews } from "./news";
import { ageOn, overall } from "./ratings";
import { createRng, hashSeed, int, next, type Rng } from "./rng";
import { roundRobin } from "./schedule";
import { POSITION_GROUP, type Player } from "./types";
import type { GameWorld } from "./world";

export const INTL_TUNING = {
  /** Home advantage, in Elo points (eloratings.net uses 100). */
  homeAdvantage: 100,
  /** Goal supremacy: one goal per this many Elo points between the teams. */
  eloPerGoal: 225,
  /** Goals in an even game, and the extra per goal of supremacy. */
  goalsEven: 2.45,
  goalsPerSupremacy: 0.3,
  /** Results move a team's form like an Elo rating (K by competition); form fades back to 0. */
  k: { wc: 60, euro: 50, copa: 50, afcon: 50, nl: 40, euroQ: 40, afconQ: 40, wcQ: 40, wcPO: 40 } as Record<IntlKind, number>,
  formFadePerDay: 0.998,
  /** Squad strength: Elo points per point of the best XI's mean overall, against when the save began. */
  driftPerPoint: 20,
  driftMax: 150,
  /** Nations with fewer players in the game than this keep their Elo (the XI is mostly outside it). */
  squadMinPlayers: 14,
  /** Squad sizes: a window and a tournament. */
  windowSquad: 23,
  tournamentSquad: 26,
  /** Players join this many days before a window's first match (not before that week's Monday),
   *  and a tournament's. */
  joinWindow: 3,
  joinTournament: 10,
  /** Holiday after a summer tournament ends for the player. */
  holidayDays: 21,
  /** Condition lost in a full match: base − stamina / divisor (as at the clubs). */
  conditionLossBase: 26,
  conditionLossStaminaDivisor: 8,
  /** Contact injuries per player per 90 minutes at typical risk. */
  contactPer90: 0.012,
};

export type Conf = "UEFA" | "CAF" | "CONMEBOL" | "CONCACAF" | "AFC" | "OFC";
export type IntlKind = "nl" | "euroQ" | "euro" | "afconQ" | "afcon" | "copa" | "wcQ" | "wcPO" | "wc";

export interface Nation {
  code: string;
  name: string;
  conf: Conf;
  /** Elo rating when the save started. */
  base: number;
  /** Results since then, Elo-style, fading back towards 0. */
  form: number;
  /** The squad the game picks now against the one when the save started, in Elo points, against
   *  the average nation's change (as the game's stars age and retire, every squad thins a little). */
  drift: number;
  /** That change in the best XI's mean overall, before the average is taken off. */
  delta?: number;
  /** Mean overall of the best XI when the save started (null: too few players in the game). */
  squadBase: number | null;
}

export interface IntlMatch {
  id: string;
  date: string;
  home: string;
  away: string;
  group?: string;
  round?: string;
  /** Knockout: the tie's place in its round, and the leg of a two-legged tie. */
  tie?: number;
  leg?: 1 | 2;
  neutral?: boolean;
  score?: [number, number];
  aet?: boolean;
  pens?: [number, number];
  /** The result is the real one (a Live save's past matches). */
  real?: boolean;
  /** In-game players who scored, once per goal (home side first). */
  scorers?: { id: string; side: 0 | 1 }[];
}

export interface IntlGroup {
  name: string;
  teams: string[];
}

export interface KoPlan {
  name: string;
  /** Days the round's matches are spread over (two legs: the two dates). */
  dates: string[];
  legs: 1 | 2;
}

export interface IntlComp {
  id: string;
  kind: IntlKind;
  name: string;
  short: string;
  conf?: Conf;
  /** The finals' year (qualifiers: the finals they lead to; the Nations League: its first year). */
  year: number;
  hosts: string[];
  groups: IntlGroup[];
  matches: IntlMatch[];
  /** Knockout rounds still to come, in order; `koMade` of them have been drawn. */
  plan: KoPlan[];
  koMade: number;
  /** A third-place match on this date, with the final. */
  thirdOn?: string;
  /** Qualifiers: through to the finals; and to the intercontinental play-off. */
  qualified?: string[];
  playoff?: string[];
  /** Places the qualifying groups give directly, and teams the play-off seeds by rating (World Cup play-off). */
  slots?: number;
  byes?: string[];
  /** Euro 2028 qualifying: groups hold "W-QF1" / "L-QF1" until the Nations League quarter-finals end. */
  pending?: Record<string, number>;
  /** Nations League: who goes up and down at the end of the league phase. */
  moves?: { up: string[]; down: string[] };
  winner?: string;
  runnerUp?: string;
  done?: boolean;
}

export interface IntlSquad {
  comp: string;
  ids: string[];
  until: string;
  tournament?: boolean;
}

export interface IntlState {
  nations: Record<string, Nation>;
  comps: IntlComp[];
  /** Ids of competitions already created, so none is made twice. */
  made: string[];
  /** Players with a national squad now, by nation. */
  squads: Record<string, IntlSquad>;
  /** Winners, newest last. */
  honours: { comp: string; name: string; kind: IntlKind; year: number; winner: string; runnerUp?: string; date: string }[];
  /** Codes the players carry that differ from FIFA's (FotMob's), e.g. ANT -> ATG. */
  aliases: Record<string, string>;
  /** Level of a nation's players outside the game, by its Elo: a + b × elo (fitted at the start). */
  fill: Fill;
  /** World Cup hosts the game picked, by competition id. */
  wcHosts?: Record<string, string[]>;
}

// ---------------------------------------------------------------------------
// Data (public/data/international.json, from pipeline/international.py)
// ---------------------------------------------------------------------------

interface RawMatch { date: string; home: string; away: string; group: string | null; stage: string | null; score: [number, number] | null }
interface RawComp { groups: Record<string, string[]>; matches: RawMatch[]; slots?: Record<string, [string, string]> }
export interface IntlData {
  version?: string;
  nations: { code: string; name: string; conf: Conf; elo: number }[];
  aliases?: Record<string, string>;
  competitions: Record<string, RawComp>;
}

let DATA: IntlData | null = null;

export function setIntlData(data: unknown): void {
  DATA = (data as IntlData) ?? null;
}

/** Russia is suspended from FIFA and UEFA competitions. */
const SUSPENDED = new Set(["RUS"]);

/** Hosts announced so far; other editions get a host the game picks. */
const KNOWN_HOSTS: Record<string, string[]> = {
  "euro-2028": ["ENG", "IRL", "SCO", "WAL"],
  "euro-2032": ["ITA", "TUR"],
  "wc-2030": ["MAR", "POR", "ESP"],
  "wc-2034": ["KSA"],
  "copa-2028": ["USA"],
  "afcon-2027": ["KEN", "UGA", "TAN"],
};
/** The 2030 World Cup's centenary matches: Argentina, Paraguay and Uruguay qualify as hosts too. */
const AUTO_QUALIFY: Record<string, string[]> = { "wc-2030": ["ARG", "PAR", "URU"] };

/** World Cup places by confederation (48 teams, as for 2026), hosts included; 2 more via the play-off. */
const WC_SLOTS: Record<Conf, number> = { UEFA: 16, CAF: 9, AFC: 8, CONMEBOL: 6, CONCACAF: 6, OFC: 1 };
/** Intercontinental play-off places by confederation. */
const WC_PLAYOFF: Record<Conf, number> = { UEFA: 0, CAF: 1, AFC: 1, CONMEBOL: 1, CONCACAF: 2, OFC: 1 };

interface TournamentFormat {
  teams: number;
  groups: number;
  thirds: number;
  /** Day offsets from the opening day: each group matchday, then each knockout round. */
  md: [number, number][];
  rounds: { name: string; from: number; to: number }[];
  third?: number;
}
const FORMATS: Record<"euro" | "wc" | "copa" | "afcon", TournamentFormat> = {
  euro: { teams: 24, groups: 6, thirds: 4, md: [[0, 4], [5, 9], [10, 14]],
    rounds: [{ name: "Round of 16", from: 17, to: 20 }, { name: "Quarter-finals", from: 23, to: 24 }, { name: "Semi-finals", from: 27, to: 28 }, { name: "Final", from: 30, to: 30 }] },
  wc: { teams: 48, groups: 12, thirds: 8, md: [[0, 5], [6, 11], [12, 17]], third: 40,
    rounds: [{ name: "Round of 32", from: 20, to: 25 }, { name: "Round of 16", from: 27, to: 30 }, { name: "Quarter-finals", from: 32, to: 34 }, { name: "Semi-finals", from: 36, to: 37 }, { name: "Final", from: 43, to: 43 }] },
  copa: { teams: 16, groups: 4, thirds: 0, md: [[0, 3], [5, 8], [10, 13]], third: 29,
    rounds: [{ name: "Quarter-finals", from: 16, to: 19 }, { name: "Semi-finals", from: 23, to: 24 }, { name: "Final", from: 30, to: 30 }] },
  afcon: { teams: 24, groups: 6, thirds: 4, md: [[0, 3], [4, 7], [8, 11]], third: 27,
    rounds: [{ name: "Round of 16", from: 13, to: 16 }, { name: "Quarter-finals", from: 18, to: 19 }, { name: "Semi-finals", from: 22, to: 22 }, { name: "Final", from: 28, to: 28 }] },
};

/** The real 2027 autumn dates (FIFA's combined September-October window) moved onto the game's
 *  generated club calendar, which breaks for the first weekend of September and the second of October. */
const REDATE_2027: [string, string, 9 | 10 | 11, 0 | 1][] = [
  ["2027-09-20", "2027-09-25", 9, 0], ["2027-09-26", "2027-09-29", 9, 1],
  ["2027-09-30", "2027-10-02", 10, 0], ["2027-10-03", "2027-10-08", 10, 1],
  ["2027-11-08", "2027-11-13", 11, 0], ["2027-11-14", "2027-11-20", 11, 1],
];

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

function nthSaturday(year: number, month: number, n: number): string {
  let d = `${year}-${String(month).padStart(2, "0")}-01`;
  while (weekday(d) !== 6) d = addDays(d, 1);
  return addDays(d, 7 * (n - 1));
}

function firstWeekdayFrom(iso: string, day: number): string {
  let d = iso;
  while (weekday(d) !== day) d = addDays(d, 1);
  return d;
}

/** The two match days of an international window: the Thursday and Sunday around the free
 *  weekend the club calendar leaves (schedule.ts: Sep 1st, Oct 2nd, Nov 3rd and Mar 4th Saturday). */
export function windowDates(year: number, month: 3 | 6 | 9 | 10 | 11): [string, string] {
  let b: string;
  if (month === 6) {
    b = nthSaturday(year, 6, 1);
    if (b < `${year}-06-04`) b = addDays(b, 7);
  } else {
    b = nthSaturday(year, month, { 3: 4, 9: 1, 10: 2, 11: 3 }[month]);
  }
  return [addDays(b, -2), addDays(b, 1)];
}

function windows(list: [number, 3 | 6 | 9 | 10 | 11][]): string[] {
  return list.flatMap(([y, m]) => windowDates(y, m));
}

function redate(date: string): string {
  for (const [from, to, month, i] of REDATE_2027) {
    if (date >= from && date <= to) return windowDates(2027, month)[i];
  }
  return date;
}

/** Opening day of a tournament. */
function openingDay(kind: "euro" | "wc" | "copa" | "afcon", year: number): string {
  if (kind === "wc" && year === 2030) return "2030-06-08";
  if (kind === "afcon" && year === 2027) return "2027-06-19";
  if (kind === "wc") return firstWeekdayFrom(`${year}-06-08`, 4);
  if (kind === "afcon") return firstWeekdayFrom(`${year}-06-18`, 6);
  return firstWeekdayFrom(`${year}-06-08`, 5);
}

// ---------------------------------------------------------------------------
// Strength and results
// ---------------------------------------------------------------------------

export function nationRating(n: Nation): number {
  return Math.round(n.base + n.drift + n.form);
}

/** National teams by rating, best first. */
export function rankings(world: GameWorld): Nation[] {
  return Object.values(world.intl?.nations ?? {}).filter((n) => !SUSPENDED.has(n.code)).sort((a, b) => nationRating(b) - nationRating(a));
}

function poisson(rng: Rng, lambda: number): number {
  const l = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= next(rng);
  } while (p > l && k < 15);
  return k - 1;
}

function expectedGoals(dr: number): [number, number] {
  const t = INTL_TUNING;
  const s = Math.max(-3.5, Math.min(3.5, dr / t.eloPerGoal));
  const total = t.goalsEven + t.goalsPerSupremacy * Math.abs(s);
  return [Math.max(0.15, (total + s) / 2), Math.max(0.15, (total - s) / 2)];
}

function homeEdge(comp: IntlComp, m: IntlMatch, side: string): number {
  if (m.neutral) return comp.hosts.includes(side) ? INTL_TUNING.homeAdvantage : 0;
  return side === m.home ? INTL_TUNING.homeAdvantage : 0;
}

/** Nation codes as the players carry them, to FIFA's. */
function codeOf(world: GameWorld, p: Player): string {
  return world.intl?.aliases[p.nationality] ?? p.nationality;
}

// ---------------------------------------------------------------------------
// Squads
// ---------------------------------------------------------------------------

function nationPools(world: GameWorld, date: string): Map<string, Player[]> {
  const pools = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired || ageOn(p.birthDate, date) < 16) continue;
    const code = codeOf(world, p);
    let list = pools.get(code);
    if (!list) pools.set(code, (list = []));
    list.push(p);
  }
  for (const list of pools.values()) list.sort((a, b) => overall(b) - overall(a));
  return pools;
}

/** The best squad of `size` from these players (best first): three keepers and the rest by
 *  quality, with enough defenders, midfielders and forwards. */
export function pickSquad(players: Player[], size: number): Player[] {
  const by = (g: string) => players.filter((p) => POSITION_GROUP[p.positions[0]] === g);
  const chosen = new Set<Player>([...by("GK").slice(0, 3), ...by("DEF").slice(0, 7), ...by("MID").slice(0, 6), ...by("ATT").slice(0, 4)]);
  for (const p of players) {
    if (chosen.size >= size) break;
    if (POSITION_GROUP[p.positions[0]] !== "GK") chosen.add(p);
  }
  return [...chosen].sort((a, b) => overall(b) - overall(a)).slice(0, size);
}

/** A 4-3-3 from the squad: the best keeper, four defenders, three midfielders and three forwards,
 *  short places filled by the best left. */
export function pickXI(squad: Player[]): Player[] {
  const need: Record<string, number> = { GK: 1, DEF: 4, MID: 3, ATT: 3 };
  const xi: Player[] = [];
  for (const p of squad) {
    const g = POSITION_GROUP[p.positions[0]];
    if (need[g] > 0) {
      need[g]--;
      xi.push(p);
    }
  }
  for (const p of squad) {
    if (xi.length >= 11) break;
    if (!xi.includes(p) && POSITION_GROUP[p.positions[0]] !== "GK") xi.push(p);
  }
  return xi;
}

/** The level of players outside the game, for a nation of this Elo (fitted when the save starts). */
interface Fill { a: number; b: number }

function xiScore(players: Player[], fill: number): number {
  const xi = pickXI(players);
  const sum = xi.reduce((s, p) => s + overall(p), 0) + Math.max(0, 11 - xi.length) * fill;
  return sum / 11;
}

function fitFill(pools: Map<string, Player[]>, nations: Record<string, Nation>): Fill {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const n of Object.values(nations)) {
    const pool = pools.get(n.code) ?? [];
    if (pool.length < 30) continue;
    xs.push(n.base);
    ys.push(pickXI(pool).reduce((s, p) => s + overall(p), 0) / 11);
  }
  if (xs.length < 5) return { a: 0, b: 0.035 };
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
  const my = ys.reduce((s, y) => s + y, 0) / ys.length;
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return { a: my - b * mx, b };
}

/** Outside players are a little weaker than a nation's exports in the game. */
function fillFor(fill: Fill, n: Nation): number {
  return fill.a + fill.b * n.base - 4;
}

/** Call up a nation's squad for the matches from `first` to `last`. */
function callUp(world: GameWorld, comp: IntlComp, code: string, first: string, last: string, pools: Map<string, Player[]>, notices: string[]): void {
  const intl = world.intl!;
  const nation = intl.nations[code];
  if (!nation) return;
  const tournament = isTournament(comp.kind);
  const pool = (pools.get(code) ?? []).filter((p) => !(p.injury && p.injury.until > first) && !(p.away && p.away.nation !== code));
  const squad = pickSquad(pool, tournament ? INTL_TUNING.tournamentSquad : INTL_TUNING.windowSquad);
  const until = tournament ? addDays(last, 1 + INTL_TUNING.holidayDays) : addDays(last, 1);
  intl.squads[code] = { comp: comp.id, ids: squad.map((p) => p.id), until, ...(tournament ? { tournament: true } : {}) };
  for (const p of squad) p.away = { nation: code, until, comp: comp.id };
  if (nation.squadBase !== null) nation.delta = Math.round((xiScore(squad, fillFor(intl.fill, nation)) - nation.squadBase) * 100) / 100;
  const ours = squad.filter((p) => p.clubId === world.meta.userClubId);
  for (const p of ours) {
    notices.push(tournament ? `${p.name} (${nation.name}, ${comp.name})` : `${p.name} (${nation.name})`);
  }
}

/** Every nation's drift from its squad change, measured against the average change. */
function updateDrift(intl: IntlState): void {
  const t = INTL_TUNING;
  const rated = Object.values(intl.nations).filter((n) => n.squadBase !== null && n.delta !== undefined);
  const mean = rated.length ? rated.reduce((s, n) => s + n.delta!, 0) / rated.length : 0;
  for (const n of rated) n.drift = Math.round(Math.max(-t.driftMax, Math.min(t.driftMax, t.driftPerPoint * (n.delta! - mean))));
}

/** End a nation's squad: the players go back to their clubs (after a holiday, from a summer tournament). */
function release(world: GameWorld, code: string, date: string, holiday: boolean): void {
  const intl = world.intl!;
  const squad = intl.squads[code];
  if (!squad) return;
  const until = holiday ? addDays(date, 1 + INTL_TUNING.holidayDays) : addDays(date, 1);
  for (const id of squad.ids) {
    const p = world.players[id];
    if (p?.away?.nation === code) {
      p.away = { nation: code, until, comp: squad.comp, ...(holiday ? { holiday: true } : {}) };
    }
  }
  squad.until = until;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface IntlRow {
  code: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  points: number;
}

export function groupTable(world: GameWorld, comp: IntlComp, group: string): IntlRow[] {
  const g = comp.groups.find((x) => x.name === group);
  if (!g) return [];
  const rows = new Map<string, IntlRow>(g.teams.map((c) => [c, { code: c, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }]));
  for (const m of comp.matches) {
    if (m.group !== group || !m.score) continue;
    const h = rows.get(m.home);
    const a = rows.get(m.away);
    if (!h || !a) continue;
    const [x, y] = m.score;
    h.played++; a.played++;
    h.gf += x; h.ga += y; a.gf += y; a.ga += x;
    if (x > y) { h.won++; a.lost++; h.points += 3; }
    else if (x < y) { a.won++; h.lost++; a.points += 3; }
    else { h.drawn++; a.drawn++; h.points++; a.points++; }
  }
  const rating = (c: string) => (world.intl?.nations[c] ? nationRating(world.intl.nations[c]) : 0);
  const overall = (a: IntlRow, b: IntlRow) => (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || rating(b.code) - rating(a.code);
  const sorted = [...rows.values()].sort((a, b) => b.points - a.points || overall(a, b));
  // UEFA separates teams level on points by their games against each other first.
  if (comp.conf !== "UEFA") return sorted;
  const out: IntlRow[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j < sorted.length && sorted[j].points === sorted[i].points) j++;
    const level = sorted.slice(i, j);
    if (level.length > 1) {
      const codes = new Set(level.map((r) => r.code));
      const h2h = new Map(level.map((r) => [r.code, { pts: 0, gd: 0, gf: 0 }]));
      for (const m of comp.matches) {
        if (m.group !== group || !m.score || !codes.has(m.home) || !codes.has(m.away)) continue;
        const [x, y] = m.score;
        const h = h2h.get(m.home)!;
        const a = h2h.get(m.away)!;
        h.gd += x - y; a.gd += y - x; h.gf += x; a.gf += y;
        if (x > y) h.pts += 3; else if (x < y) a.pts += 3; else { h.pts++; a.pts++; }
      }
      level.sort((a, b) => {
        const p = h2h.get(a.code)!;
        const q = h2h.get(b.code)!;
        return q.pts - p.pts || q.gd - p.gd || q.gf - p.gf || overall(a, b);
      });
    }
    out.push(...level);
    i = j;
  }
  return out;
}

/** The teams at one position in every group, best first (points, then goal difference and goals a game). */
function rankAcross(world: GameWorld, comp: IntlComp, pos: number, groups = comp.groups): { code: string; group: string }[] {
  const rows: (IntlRow & { group: string })[] = [];
  for (const g of groups) {
    const r = groupTable(world, comp, g.name)[pos];
    if (r) rows.push({ ...r, group: g.name });
  }
  const per = (r: IntlRow, x: number) => x / Math.max(1, r.played);
  rows.sort((a, b) => per(b, b.points) - per(a, a.points) || per(b, b.gf - b.ga) - per(a, a.gf - a.ga) || per(b, b.gf) - per(a, a.gf));
  return rows.map((r) => ({ code: r.code, group: r.group }));
}

// ---------------------------------------------------------------------------
// Building competitions
// ---------------------------------------------------------------------------

function isTournament(kind: IntlKind): boolean {
  return kind === "euro" || kind === "wc" || kind === "copa" || kind === "afcon";
}

function newComp(id: string, kind: IntlKind, name: string, short: string, year: number, extra: Partial<IntlComp> = {}): IntlComp {
  return { id, kind, name, short, year, hosts: KNOWN_HOSTS[id] ?? [], groups: [], matches: [], plan: [], koMade: 0, ...extra };
}

function addMatch(comp: IntlComp, m: Omit<IntlMatch, "id">): IntlMatch {
  const match = { id: `${comp.id}:${comp.matches.length}`, ...m };
  comp.matches.push(match);
  return match;
}

/** Double round-robin fixtures for a group on these dates (one round per date). */
function scheduleGroup(comp: IntlComp, group: IntlGroup, dates: string[], seed: number, single = false): void {
  let rounds = roundRobin(group.teams, seed);
  if (single) rounds = rounds.slice(0, rounds.length / 2);
  rounds.forEach((pairs, r) => {
    for (const [home, away] of pairs) addMatch(comp, { date: dates[Math.min(r, dates.length - 1)], home, away, group: group.name });
  });
}

/** Draw teams (best first) into groups of these sizes: pot by pot, keeping `ok` where it can. */
function drawGroups(teams: string[], sizes: number[], rng: Rng, names: string[], preset: string[][] = [], ok?: (group: string[], team: string) => boolean): IntlGroup[] {
  const groups: string[][] = sizes.map((_, i) => [...(preset[i] ?? [])]);
  const left = teams.filter((t) => !groups.some((g) => g.includes(t)));
  const potSize = sizes.length;
  for (let start = 0; start < left.length; start += potSize) {
    const pot = left.slice(start, start + potSize);
    for (let i = pot.length - 1; i > 0; i--) {
      const j = Math.floor(next(rng) * (i + 1));
      [pot[i], pot[j]] = [pot[j], pot[i]];
    }
    for (const team of pot) {
      const open = groups.map((_, i) => i).filter((i) => groups[i].length < sizes[i]);
      const minLen = Math.min(...open.map((i) => groups[i].length));
      const fewest = open.filter((i) => groups[i].length === minLen);
      const good = fewest.filter((i) => !ok || ok(groups[i], team));
      const choice = (good.length ? good : fewest.length ? fewest : open)[0];
      if (choice === undefined) break;
      groups[choice].push(team);
    }
  }
  return groups.map((teams, i) => ({ name: names[i], teams }));
}

const LETTERS = "ABCDEFGHIJKL".split("");

function confTeams(world: GameWorld, conf: Conf, exclude: string[] = []): string[] {
  return rankings(world).filter((n) => n.conf === conf && !exclude.includes(n.code)).map((n) => n.code);
}

/** A host the game picks: one of the confederation's 12 strongest, not the last edition's. */
function pickHosts(world: GameWorld, id: string, conf: Conf, count = 1): string[] {
  if (KNOWN_HOSTS[id]) return KNOWN_HOSTS[id];
  const kind = id.split("-")[0];
  const last = world.intl!.comps.filter((c) => c.kind === kind).flatMap((c) => c.hosts);
  const options = confTeams(world, conf).slice(0, 12).filter((c) => !last.includes(c));
  const rng = createRng(hashSeed(world.meta.seed, "hosts", id));
  const out: string[] = [];
  while (out.length < count && options.length) out.push(options.splice(Math.floor(next(rng) * options.length), 1)[0]);
  return out;
}

// --- The Nations League -----------------------------------------------------------------

const NL_LEAGUES: { league: string; groups: number; size: number }[] = [
  { league: "A", groups: 4, size: 4 }, { league: "B", groups: 4, size: 4 }, { league: "C", groups: 4, size: 4 }, { league: "D", groups: 2, size: 3 },
];

function nlName(year: number): string {
  return `Nations League ${year}–${String(year + 1).slice(2)}`;
}

/** Leagues A to D for a Nations League starting in `year`: the last edition's after promotion and
 *  relegation, or by rating. */
function nlLeagues(world: GameWorld, year: number): Record<string, string[]> {
  const uefa = confTeams(world, "UEFA");
  const prev = world.intl!.comps.find((c) => c.kind === "nl" && c.year === year - 2);
  const out: Record<string, string[]> = {};
  if (prev?.moves) {
    for (const { league } of NL_LEAGUES) {
      out[league] = prev.groups.filter((g) => g.name.startsWith(league)).flatMap((g) => g.teams).filter((t) => !prev.moves!.down.includes(t) && !prev.moves!.up.includes(t));
    }
    const order = NL_LEAGUES.map((l) => l.league);
    for (const t of prev.moves.up) {
      const from = order.findIndex((l) => prev.groups.some((g) => g.name.startsWith(l) && g.teams.includes(t)));
      out[order[Math.max(0, from - 1)]].push(t);
    }
    for (const t of prev.moves.down) {
      const from = order.findIndex((l) => prev.groups.some((g) => g.name.startsWith(l) && g.teams.includes(t)));
      out[order[Math.min(order.length - 1, from + 1)]].push(t);
    }
    const total = Object.values(out).reduce((s, l) => s + l.length, 0);
    if (total === uefa.length && NL_LEAGUES.every((l) => out[l.league].length === l.groups * l.size)) return out;
  }
  let i = 0;
  for (const l of NL_LEAGUES) {
    const n = l.league === "D" ? uefa.length - i : l.groups * l.size;
    out[l.league] = uefa.slice(i, i + n);
    i += n;
  }
  return out;
}

function createNationsLeague(world: GameWorld, year: number): IntlComp {
  const comp = newComp(`nl-${year}`, "nl", nlName(year), "Nations League", year, { conf: "UEFA" });
  const leagues = nlLeagues(world, year);
  const rng = createRng(hashSeed(world.meta.seed, comp.id));
  const dates = windows([[year, 9], [year, 10], [year, 11]]);
  const rating = (c: string) => nationRating(world.intl!.nations[c]);
  for (const l of NL_LEAGUES) {
    const teams = [...(leagues[l.league] ?? [])].sort((a, b) => rating(b) - rating(a));
    const sizes = Array.from({ length: l.groups }, (_, i) => Math.floor(teams.length / l.groups) + (i < teams.length % l.groups ? 1 : 0));
    const groups = drawGroups(teams, sizes, rng, sizes.map((_, i) => `${l.league}${i + 1}`));
    for (const g of groups) {
      comp.groups.push(g);
      scheduleGroup(comp, g, dates, hashSeed(world.meta.seed, comp.id, g.name));
    }
  }
  nlPlan(comp);
  return comp;
}

function nlPlan(comp: IntlComp): void {
  const y = comp.year + 1;
  const sf = firstWeekdayFrom(`${y}-06-08`, 3);
  comp.plan = [
    { name: "Quarter-finals", dates: windowDates(y, 3), legs: 2 },
    { name: "Semi-finals", dates: [sf, addDays(sf, 1)], legs: 1 },
    { name: "Final", dates: [addDays(sf, 4)], legs: 1 },
  ];
  comp.thirdOn = addDays(sf, 4);
}

/** League A's quarter-finals: each group winner against another group's runner-up, the runner-up
 *  at home first (QF1 A1 winner v A3 runner-up, QF2 A3 v A4, QF3 A4 v A2, QF4 A2 v A1, as in 2027). */
const NL_QF: [number, number][] = [[0, 2], [2, 3], [3, 1], [1, 0]];

// --- Qualifiers ----------------------------------------------------------------------------

/** Groups of 4 and 5 for UEFA qualifying: 12 groups, the Nations League quarter-finalists in the
 *  groups of 4 (they play the March and June windows in the Nations League). */
function createUefaQualifying(world: GameWorld, id: string, kind: "euroQ" | "wcQ", year: number, name: string, exclude: string[]): IntlComp {
  const comp = newComp(id, kind, name, kind === "euroQ" ? "Euro qualifying" : "WC qualifying (UEFA)", year, { conf: "UEFA" });
  if (kind === "euroQ") comp.hosts = KNOWN_HOSTS[`euro-${year}`] ?? pickHosts(world, `euro-${year}`, "UEFA", 2);
  const teams = confTeams(world, "UEFA", exclude);
  const fives = Math.max(0, Math.min(12, teams.length - 48));
  const sizes = LETTERS.map((_, i) => (i >= 12 - fives ? 5 : 4));
  // The Nations League quarter-finalists from the edition that just finished its league phase.
  const nl = world.intl!.comps.find((c) => c.kind === "nl" && c.year === year - 2);
  const qf = nl ? nl.groups.filter((g) => g.name.startsWith("A")).flatMap((g) => groupTable(world, nl, g.name).slice(0, 2).map((r) => r.code)).filter((c) => teams.includes(c)) : [];
  const fours = sizes.filter((s) => s === 4).length;
  const preset: string[][] = sizes.map(() => []);
  qf.forEach((c, i) => preset[i % Math.max(1, fours)].push(c));
  const rng = createRng(hashSeed(world.meta.seed, id));
  comp.groups = drawGroups(teams, sizes, rng, LETTERS, preset);
  const five = windows([[year - 1, 3], [year - 1, 6], [year - 1, 9], [year - 1, 10], [year - 1, 11]]);
  const four = windows([[year - 1, 9], [year - 1, 10], [year - 1, 11]]);
  for (const g of comp.groups) scheduleGroup(comp, g, g.teams.length >= 5 ? five : four, hashSeed(world.meta.seed, id, g.name));
  const po = windowDates(year, 3);
  comp.plan = [{ name: "Play-off semi-finals", dates: [po[0]], legs: 1 }, { name: "Play-off finals", dates: [po[1]], legs: 1 }];
  if (kind === "wcQ") comp.slots = WC_SLOTS.UEFA - wcHostsIn(world, year, "UEFA").length;
  return comp;
}

function wcHostsIn(world: GameWorld, year: number, conf: Conf): string[] {
  const id = `wc-${year}`;
  const hosts = KNOWN_HOSTS[id] ?? world.intl!.comps.find((c) => c.id === id)?.hosts ?? wcHosts(world, year);
  return [...hosts, ...(AUTO_QUALIFY[id] ?? [])].filter((c) => world.intl!.nations[c]?.conf === conf);
}

/** Hosts for a World Cup the real world hasn't awarded: one strong nation, from the confederation
 *  that waited longest. */
function wcHosts(world: GameWorld, year: number): string[] {
  const id = `wc-${year}`;
  if (KNOWN_HOSTS[id]) return KNOWN_HOSTS[id];
  const intl = world.intl!;
  intl.wcHosts ??= {};
  if (!intl.wcHosts[id]) {
    const confs: Conf[] = ["CONCACAF", "UEFA", "AFC", "CAF", "CONMEBOL"];
    const conf = confs[Math.floor(year / 4) % confs.length];
    intl.wcHosts[id] = pickHosts(world, id, conf, 1);
  }
  return intl.wcHosts[id];
}

interface ConfQualifying { groups: number; size: number; windows: (w: number) => [number, 3 | 6 | 9 | 10 | 11][] }
const WC_QUALIFYING: Record<Exclude<Conf, "UEFA">, ConfQualifying> = {
  CONMEBOL: { groups: 1, size: 10, windows: (w) => [[w - 3, 9], [w - 3, 10], [w - 3, 11], [w - 2, 3], [w - 2, 9], [w - 2, 10], [w - 2, 11], [w - 1, 3], [w - 1, 6]] },
  CAF: { groups: 9, size: 6, windows: (w) => [[w - 3, 9], [w - 3, 10], [w - 3, 11], [w - 2, 3], [w - 2, 6]] },
  AFC: { groups: 4, size: 6, windows: (w) => [[w - 2, 9], [w - 2, 10], [w - 2, 11], [w - 1, 3], [w - 1, 6]] },
  CONCACAF: { groups: 6, size: 4, windows: (w) => [[w - 1, 9], [w - 1, 10], [w - 1, 11]] },
  OFC: { groups: 1, size: 4, windows: (w) => [[w - 1, 9], [w - 1, 10], [w - 1, 11]] },
};
/** When each confederation's World Cup qualifying is drawn: this many years before the finals. */
const WC_QUAL_START: Record<Conf, number> = { UEFA: 2, CONMEBOL: 3, CAF: 3, AFC: 2, CONCACAF: 1, OFC: 1 };

function createConfQualifying(world: GameWorld, year: number, conf: Exclude<Conf, "UEFA">): IntlComp {
  const id = `wcq-${conf.toLowerCase()}-${year}`;
  const comp = newComp(id, "wcQ", `World Cup ${year} qualifying (${conf})`, `WC qualifying (${conf})`, year, { conf });
  const spec = WC_QUALIFYING[conf];
  const hosts = wcHostsIn(world, year, conf);
  const slots = WC_SLOTS[conf] - hosts.length;
  // CAF plays one group per place left.
  const groupsN = conf === "CAF" ? Math.max(1, slots) : spec.groups;
  const teams = confTeams(world, conf, hosts).slice(0, groupsN * spec.size);
  const sizes = Array.from({ length: groupsN }, (_, i) => Math.floor(teams.length / groupsN) + (i < teams.length % groupsN ? 1 : 0));
  comp.groups = drawGroups(teams, sizes, createRng(hashSeed(world.meta.seed, id)), groupsN === 1 ? ["A"] : LETTERS);
  const dates = windows(spec.windows(year));
  for (const g of comp.groups) scheduleGroup(comp, g, dates, hashSeed(world.meta.seed, id, g.name));
  comp.slots = slots;
  return comp;
}

function createAfconQualifying(world: GameWorld, year: number): IntlComp {
  const id = `afconq-${year}`;
  const comp = newComp(id, "afconQ", `AFCON ${year} qualifying`, "AFCON qualifying", year, { conf: "CAF" });
  comp.hosts = pickHosts(world, `afcon-${year}`, "CAF", 1);
  const teams = confTeams(world, "CAF").slice(0, 48);
  comp.groups = drawGroups(teams, LETTERS.map(() => 4), createRng(hashSeed(world.meta.seed, id)), LETTERS);
  const dates = windows([[year - 1, 9], [year - 1, 10], [year - 1, 11]]);
  for (const g of comp.groups) scheduleGroup(comp, g, dates, hashSeed(world.meta.seed, id, g.name));
  return comp;
}

function createWorldCupPlayoff(world: GameWorld, year: number): IntlComp {
  const id = `wcpo-${year}`;
  const comp = newComp(id, "wcPO", `World Cup ${year} play-off`, "WC play-off", year);
  const feeders = world.intl!.comps.filter((c) => c.kind === "wcQ" && c.year === year && c.conf !== "UEFA");
  const taken = new Set(feeders.flatMap((c) => c.qualified ?? []));
  const teams = feeders.flatMap((c) => c.playoff ?? []);
  const rating = (c: string) => nationRating(world.intl!.nations[c]);
  for (const n of rankings(world)) {
    if (teams.length >= 6) break;
    if (n.conf !== "UEFA" && !taken.has(n.code) && !teams.includes(n.code) && !wcHosts(world, year).includes(n.code)) teams.push(n.code);
  }
  const seeds = teams.slice(0, 6).sort((a, b) => rating(b) - rating(a));
  comp.byes = seeds.slice(0, 2);
  const [d1, d2] = windowDates(year, 3);
  comp.hosts = [];
  comp.plan = [{ name: "Play-off semi-finals", dates: [d1], legs: 1 }, { name: "Play-off finals", dates: [d2], legs: 1 }];
  comp.koMade = 1;
  addMatch(comp, { date: d1, home: seeds[3], away: seeds[4], round: comp.plan[0].name, tie: 0, neutral: true });
  addMatch(comp, { date: d1, home: seeds[2], away: seeds[5], round: comp.plan[0].name, tie: 1, neutral: true });
  return comp;
}

// --- Tournaments ---------------------------------------------------------------------------

const TOURNAMENT_NAME: Record<"euro" | "wc" | "copa" | "afcon", (y: number) => [string, string]> = {
  euro: (y) => [`Euro ${y}`, "Euro"],
  wc: (y) => [`World Cup ${y}`, "World Cup"],
  copa: (y) => [`Copa América ${y}`, "Copa América"],
  afcon: (y) => [`Africa Cup of Nations ${y}`, "AFCON"],
};

function createTournament(world: GameWorld, kind: "euro" | "wc" | "copa" | "afcon", year: number, entrants: string[]): IntlComp | null {
  const id = `${kind}-${year}`;
  const [name, short] = TOURNAMENT_NAME[kind](year);
  const f = FORMATS[kind];
  const comp = newComp(id, kind, name, short, year);
  const conf: Conf | undefined = kind === "euro" ? "UEFA" : kind === "afcon" ? "CAF" : kind === "copa" ? "CONMEBOL" : undefined;
  if (conf) comp.conf = conf;
  comp.hosts = kind === "wc" ? wcHosts(world, year)
    : kind === "afcon" ? (world.intl!.comps.find((c) => c.id === `afconq-${year}`)?.hosts ?? pickHosts(world, id, "CAF", 1))
    : kind === "euro" ? (world.intl!.comps.find((c) => c.id === `euroq-${year}`)?.hosts ?? pickHosts(world, id, "UEFA", 2))
    : (KNOWN_HOSTS[id] ?? pickHosts(world, id, "CONMEBOL", 1));
  const rating = (c: string) => nationRating(world.intl!.nations[c]);
  const teams = [...new Set(entrants)].filter((c) => world.intl!.nations[c]);
  // Fill up (or trim) to the format's size by rating, from the confederation(s) that play it.
  const pool = rankings(world).filter((n) => (kind === "wc" ? true : kind === "copa" ? n.conf === "CONMEBOL" || n.conf === "CONCACAF" : n.conf === conf)).map((n) => n.code);
  for (const c of pool) {
    if (teams.length >= f.teams) break;
    if (!teams.includes(c)) teams.push(c);
  }
  // Not enough national teams in the data for the format: no tournament.
  if (teams.length < f.teams) return null;
  const hostsIn = comp.hosts.filter((h) => teams.includes(h));
  const rest = teams.filter((t) => !hostsIn.includes(t)).sort((a, b) => rating(b) - rating(a)).slice(0, f.teams - hostsIn.length);
  const order = [...hostsIn, ...rest];
  const preset = hostsIn.slice(0, f.groups).map((h) => [h]);
  const confOf = (c: string) => world.intl!.nations[c]?.conf;
  const ok = kind === "wc"
    ? (g: string[], t: string) => g.filter((x) => confOf(x) === confOf(t)).length < (confOf(t) === "UEFA" ? 2 : 1)
    : kind === "copa" ? (g: string[], t: string) => confOf(t) === "CONMEBOL" || g.filter((x) => confOf(x) === "CONCACAF").length < 2
    : undefined;
  comp.groups = drawGroups(order, Array(f.groups).fill(f.teams / f.groups), createRng(hashSeed(world.meta.seed, id)), LETTERS, preset, ok);
  const day0 = openingDay(kind, year);
  comp.groups.forEach((g, gi) => {
    const rounds = roundRobin(g.teams, hashSeed(world.meta.seed, id, g.name)).slice(0, 3);
    rounds.forEach((pairs, r) => {
      const [lo, hi] = f.md[r];
      const day = lo + Math.floor((gi * (hi - lo + 1)) / f.groups);
      for (const [home, away] of pairs) addMatch(comp, { date: addDays(day0, day), home, away, group: g.name, neutral: true });
    });
  });
  comp.plan = f.rounds.map((r) => ({ name: r.name, dates: Array.from({ length: r.to - r.from + 1 }, (_, i) => addDays(day0, r.from + i)), legs: 1 }));
  if (f.third !== undefined) comp.thirdOn = addDays(day0, f.third);
  const body = comp.groups.map((g) => `Group ${g.name}: ${g.teams.map((c) => world.intl!.nations[c]?.name ?? c).join(", ")}`).join(". ");
  postNews(world, {
    date: world.meta.date, category: "results", importance: 2, clubIds: [], playerIds: [],
    headline: `${name}: the draw`,
    body: `${body}. The tournament starts on ${day0}${comp.hosts.length ? ` in ${comp.hosts.map((c) => world.intl!.nations[c]?.name ?? c).join(", ")}` : ""}.`,
  });
  return comp;
}

// ---------------------------------------------------------------------------
// Setting up a save
// ---------------------------------------------------------------------------

/** International football for a save (new, or an older one loaded): the nations, the real fixtures
 *  from the data, results up to today. Without the data file there is no international football. */
export function initInternational(world: GameWorld): void {
  if (world.intl || !DATA) return;
  const date = world.meta.date;
  const nations: Record<string, Nation> = {};
  for (const n of DATA.nations) nations[n.code] = { code: n.code, name: n.name, conf: n.conf, base: n.elo, form: 0, drift: 0, squadBase: null };
  const intl: IntlState = { nations, comps: [], made: [], squads: {}, honours: [], aliases: DATA.aliases ?? {}, fill: { a: 0, b: 0.035 } };
  world.intl = intl;
  const pools = nationPools(world, date);
  const fill = fitFill(pools, nations);
  intl.fill = fill;
  for (const n of Object.values(nations)) {
    const pool = pools.get(n.code) ?? [];
    if (pool.length >= INTL_TUNING.squadMinPlayers) n.squadBase = Math.round(xiScore(pool, fillFor(fill, n)) * 100) / 100;
  }

  const raw = DATA.competitions;
  const live = world.meta.startMode === "live";
  const realMatch = (comp: IntlComp, m: RawMatch, group: string | undefined) => {
    const d = redate(m.date);
    const played = live && m.score && d < date;
    addMatch(comp, { date: d, home: m.home, away: m.away, ...(group ? { group } : {}), ...(played ? { score: m.score!, real: true } : {}) });
  };
  // The Nations League 2026-27: four leagues of real groups.
  if (raw.nlA) {
    const nl = newComp("nl-2026", "nl", nlName(2026), "Nations League", 2026, { conf: "UEFA" });
    for (const l of ["A", "B", "C", "D"]) {
      const r = raw[`nl${l}`];
      if (!r) continue;
      for (const [g, teams] of Object.entries(r.groups)) nl.groups.push({ name: `${l}${g}`, teams });
      for (const m of r.matches) if (m.group) realMatch(nl, m, `${l}${m.group.replace("Group ", "")}`);
    }
    nlPlan(nl);
    // A Live save past the league phase plays the real quarter-finals.
    const qf = raw.nlA.matches.filter((m) => !m.group);
    if (live && qf.length === 8 && nl.matches.every((m) => m.score)) {
      nl.koMade = 1;
      const firstLegs = qf.filter((_, i) => i % 2 === 0);
      firstLegs.forEach((m, tie) => {
        addMatch(nl, { date: m.date, home: m.home, away: m.away, round: "Quarter-finals", tie, leg: 1 });
        const second = qf.find((x) => x.home === m.away && x.away === m.home);
        addMatch(nl, { date: second?.date ?? addDays(m.date, 3), home: m.away, away: m.home, round: "Quarter-finals", tie, leg: 2 });
      });
    }
    intl.comps.push(nl);
    intl.made.push(nl.id);
  }
  if (raw.euroQual) {
    const q = newComp("euroq-2028", "euroQ", "Euro 2028 qualifying", "Euro qualifying", 2028, { conf: "UEFA", hosts: KNOWN_HOSTS["euro-2028"] });
    for (const [g, teams] of Object.entries(raw.euroQual.groups)) q.groups.push({ name: g, teams });
    for (const m of raw.euroQual.matches) realMatch(q, m, m.group?.replace("Group ", ""));
    const po = windowDates(2028, 3);
    q.plan = [{ name: "Play-off semi-finals", dates: [po[0]], legs: 1 }, { name: "Play-off finals", dates: [po[1]], legs: 1 }];
    q.pending = {};
    for (const k of Object.keys(raw.euroQual.slots ?? { QF1: 0, QF2: 0, QF3: 0, QF4: 0 })) q.pending[k] = Number(k.slice(2)) - 1;
    intl.comps.push(q);
    intl.made.push(q.id);
  }
  if (raw.afconQual) {
    const q = newComp("afconq-2027", "afconQ", "AFCON 2027 qualifying", "AFCON qualifying", 2027, { conf: "CAF", hosts: KNOWN_HOSTS["afcon-2027"] });
    for (const [g, teams] of Object.entries(raw.afconQual.groups)) q.groups.push({ name: g, teams });
    for (const m of raw.afconQual.matches) realMatch(q, m, m.group?.replace("Group ", ""));
    intl.comps.push(q);
    intl.made.push(q.id);
  }
  catchUp(world, date);
}

/** Matches dated before today that have no result (a save loaded long after these fixtures):
 *  played at once, without the players. */
function catchUp(world: GameWorld, date: string): void {
  for (let guard = 0; guard < 200; guard++) {
    ensureComps(world, date);
    const late = world.intl!.comps.flatMap((c) => c.matches.filter((m) => !m.score && m.date < date && ready(m)).map((m) => ({ c, m })));
    if (!late.length) {
      advanceAll(world, date);
      if (!world.intl!.comps.some((c) => c.matches.some((m) => !m.score && m.date < date && ready(m)))) return;
      continue;
    }
    for (const { c, m } of late) playMatch(world, c, m, null);
    advanceAll(world, date);
  }
}

/** A match whose teams are known (not a "W-QF1" slot). */
function ready(m: IntlMatch): boolean {
  return !m.home.includes("-") && !m.away.includes("-");
}

// ---------------------------------------------------------------------------
// The calendar: competitions made when their time comes
// ---------------------------------------------------------------------------

function compById(world: GameWorld, id: string): IntlComp | undefined {
  return world.intl!.comps.find((c) => c.id === id);
}

function make(world: GameWorld, id: string, build: () => IntlComp | null): void {
  const intl = world.intl!;
  if (intl.made.includes(id)) return;
  const comp = build();
  intl.made.push(id);
  if (comp) intl.comps.push(comp);
}

/** Create the competitions due by `date` (each once). */
export function ensureComps(world: GameWorld, date: string): void {
  const y = Number(date.slice(0, 4));
  const md = date.slice(5);
  const firstYear = 2026;
  for (let year = y - 1; year <= y + 3; year++) {
    if (year <= firstYear) continue;
    // The Nations League in even years from July.
    if (year % 2 === 0 && year > firstYear && date >= `${year}-07-15` && year <= y) make(world, `nl-${year}`, () => createNationsLeague(world, year));
    // Euro qualifying from December two years before (after the Nations League's league phase).
    if (year % 4 === 0 && year > 2028 && date >= `${year - 2}-12-01`) make(world, `euroq-${year}`, () => createUefaQualifying(world, `euroq-${year}`, "euroQ", year, `Euro ${year} qualifying`, []));
    // World Cup qualifying, confederation by confederation.
    if (year % 4 === 2 && year >= 2030) {
      if (date >= `${year - 2}-12-01`) make(world, `wcq-uefa-${year}`, () => createUefaQualifying(world, `wcq-uefa-${year}`, "wcQ", year, `World Cup ${year} qualifying (UEFA)`, wcHostsIn(world, year, "UEFA")));
      for (const conf of ["CONMEBOL", "CAF", "AFC", "CONCACAF", "OFC"] as const) {
        if (date >= `${year - WC_QUAL_START[conf]}-07-15`) make(world, `wcq-${conf.toLowerCase()}-${year}`, () => createConfQualifying(world, year, conf));
      }
      const feeders = ["CONMEBOL", "CAF", "AFC", "CONCACAF", "OFC"].map((c) => compById(world, `wcq-${c.toLowerCase()}-${year}`));
      if (date >= `${year - 1}-12-01` && date < `${year}-03-01` && feeders.every((c) => c?.done)) make(world, `wcpo-${year}`, () => createWorldCupPlayoff(world, year));
      const quals = world.intl!.comps.filter((c) => c.year === year && (c.kind === "wcQ" || c.kind === "wcPO"));
      const allDone = quals.length === 7 && quals.every((c) => c.done);
      if ((allDone && date >= `${year}-01-01`) || date >= `${year}-04-15`) {
        make(world, `wc-${year}`, () => createTournament(world, "wc", year, [...wcHosts(world, year), ...(AUTO_QUALIFY[`wc-${year}`] ?? []), ...quals.flatMap((c) => c.qualified ?? [])]));
      }
    }
    // The Euros.
    if (year % 4 === 0 && year >= 2028) {
      const q = compById(world, `euroq-${year}`);
      if ((q?.done && date >= `${year}-01-01`) || date >= `${year}-04-15`) make(world, `euro-${year}`, () => createTournament(world, "euro", year, q?.qualified ?? []));
    }
    // The Copa América: CONMEBOL's ten and the six strongest from CONCACAF (the Gold Cup's place).
    if (year % 4 === 0 && year >= 2028 && date >= `${year}-04-01`) {
      make(world, `copa-${year}`, () => {
        const hosts = KNOWN_HOSTS[`copa-${year}`] ?? [];
        const concacaf = [...hosts.filter((h) => world.intl!.nations[h]?.conf === "CONCACAF"), ...confTeams(world, "CONCACAF", hosts)].slice(0, 6);
        return createTournament(world, "copa", year, [...confTeams(world, "CONMEBOL"), ...concacaf]);
      });
    }
    // The Africa Cup of Nations in odd years (every two years after 2027, an assumption: see the docs).
    if (year % 2 === 1 && year >= 2027) {
      if (year > 2027 && date >= `${year - 1}-07-15`) make(world, `afconq-${year}`, () => createAfconQualifying(world, year));
      const q = compById(world, `afconq-${year}`);
      if ((q?.done && date >= `${year}-04-01`) || date >= `${year}-05-15`) make(world, `afcon-${year}`, () => createTournament(world, "afcon", year, q?.qualified ?? []));
    }
  }
  // Old competitions drop their matches after three years (the winners stay in the honours).
  if (md === "08-01") {
    const cutoff = addDays(date, -3 * 365);
    world.intl!.comps = world.intl!.comps.filter((c) => !c.done || (c.matches.at(-1)?.date ?? date) >= cutoff);
  }
}

// ---------------------------------------------------------------------------
// Playing a match
// ---------------------------------------------------------------------------

interface SideXI { code: string; xi: Player[]; bench: Player[]; missing: number }

function sideXI(world: GameWorld, code: string, date: string): SideXI | null {
  const squad = world.intl!.squads[code];
  if (!squad) return null;
  const players = squad.ids.map((id) => world.players[id]).filter((p): p is Player => !!p && p.away?.nation === code && !(p.injury && p.injury.until > date));
  const xi = pickXI(players);
  return { code, xi, bench: players.filter((p) => !xi.includes(p)), missing: 11 - xi.length };
}

const GOAL_WEIGHT: Record<string, number> = { ST: 5, LW: 3.5, RW: 3.5, AM: 3, CM: 1.4, LM: 2, RM: 2, DM: 0.7, LB: 0.6, RB: 0.6, LWB: 0.7, RWB: 0.7, CB: 0.6, GK: 0 };

/** Minutes, goals and their effects for one side's players. */
function playSide(world: GameWorld, m: IntlMatch, side: SideXI, goals: number, sideIdx: 0 | 1, rng: Rng): void {
  const minutes = new Map<Player, number>(side.xi.map((p) => [p, 90]));
  const subs = Math.min(side.bench.length, int(rng, 3, 5));
  const outfield = side.xi.filter((p) => p.positions[0] !== "GK");
  for (let i = 0; i < subs; i++) {
    const off = outfield.splice(Math.floor(next(rng) * outfield.length), 1)[0];
    if (!off) break;
    const at = int(rng, 55, 85);
    minutes.set(off, at);
    // The coach brings on the best of the bench, mostly.
    const on = side.bench[Math.min(side.bench.length - 1, Math.floor(next(rng) * next(rng) * side.bench.length))];
    if (!on || minutes.has(on)) continue;
    minutes.set(on, 90 - at);
  }
  // Goals: weighted by position and finishing, some to players outside the game.
  const played = [...minutes.entries()];
  const weights = played.map(([p, min]) => (GOAL_WEIGHT[p.positions[0]] ?? 1) * (min / 90) * (0.5 + p.attrs.finishing / 100));
  const outside = side.missing * 2.2;
  const total = weights.reduce((s, w) => s + w, 0) + outside;
  m.scorers ??= [];
  const scored = new Map<Player, number>();
  for (let g = 0; g < goals; g++) {
    let r = next(rng) * total;
    let who: Player | null = null;
    for (let i = 0; i < played.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        who = played[i][0];
        break;
      }
    }
    if (!who) continue;
    scored.set(who, (scored.get(who) ?? 0) + 1);
    m.scorers.push({ id: who.id, side: sideIdx });
  }
  const t = INTL_TUNING;
  for (const [p, min] of played) {
    if (min <= 0) continue;
    p.intl ??= { caps: 0, goals: 0 };
    p.intl.caps += 1;
    p.intl.goals += scored.get(p) ?? 0;
    p.intl.debut ??= m.date;
    p.intl.last = m.date;
    p.condition = Math.max(30, Math.round(p.condition - (t.conditionLossBase - p.attrs.stamina / t.conditionLossStaminaDivisor) * (min / 90)));
    regainSharpness(p, min);
    // Injury: tiredness (muscle) and knocks (contact), as at the clubs.
    const risk = injuryRisk(p, m.date, true);
    const muscle = musclePerMinute(risk, p.condition) * min;
    const contact = t.contactPer90 * risk.contact * (min / 90);
    addMatchLoad(p, m.date, min);
    const roll = next(rng);
    if (roll < muscle + contact) {
      const inj = rollInjury(rng, roll < contact ? "contact" : "muscle", risk);
      if (playsThrough(rng, inj)) continue;
      recordInjury(p, inj, m.date, rng);
      // Injured players go back to their clubs.
      p.away = null;
      injuryStory(world, p.id, inj.days, inj.description, m.date, inj.recurrence, false, world.intl!.nations[side.code]?.name);
    }
  }
}

/** Play one match: the score from the teams' strength, extra time and penalties when a tie needs
 *  them, the players' caps and goals when `players` (not when catching up). */
function playMatch(world: GameWorld, comp: IntlComp, m: IntlMatch, rng: Rng | null): void {
  const intl = world.intl!;
  const r = rng ?? createRng(hashSeed(world.meta.seed, "intl", m.id));
  const nh = intl.nations[m.home];
  const na = intl.nations[m.away];
  if (!nh || !na) {
    m.score = [nh ? 3 : 0, na ? 3 : 0];
    return;
  }
  const dr = nationRating(nh) + homeEdge(comp, m, m.home) - nationRating(na) - homeEdge(comp, m, m.away);
  const [lh, la] = expectedGoals(dr);
  let h = poisson(r, lh);
  let a = poisson(r, la);
  // Knockouts: extra time and penalties when the tie is level after 90 minutes.
  const knockout = !!m.round;
  let level = h === a;
  if (knockout && m.leg === 2) {
    const first = comp.matches.find((x) => x.round === m.round && x.tie === m.tie && x.leg === 1);
    if (first?.score) level = first.score[0] + a === first.score[1] + h; // first leg's home side is away now
  } else if (knockout && m.leg === 1) {
    level = false;
  }
  if (knockout && level) {
    m.aet = true;
    const eh = poisson(r, lh / 3);
    const ea = poisson(r, la / 3);
    h += eh;
    a += ea;
    let stillLevel = h === a;
    if (m.leg === 2) {
      const first = comp.matches.find((x) => x.round === m.round && x.tie === m.tie && x.leg === 1)!;
      stillLevel = first.score![0] + a === first.score![1] + h;
    }
    if (stillLevel) {
      const p = 0.5 + Math.max(-0.1, Math.min(0.1, dr / 4000));
      const homeWins = next(r) < p;
      const loser = int(r, 2, 4);
      m.pens = homeWins ? [loser + 1, loser] : [loser, loser + 1];
    }
  }
  m.score = [h, a];

  if (rng) {
    const home = sideXI(world, m.home, m.date);
    const away = sideXI(world, m.away, m.date);
    if (home) playSide(world, m, home, h, 0, r);
    if (away) playSide(world, m, away, a, 1, r);
  }

  // Form, Elo-style.
  const we = 1 / (10 ** (-dr / 400) + 1);
  const w = m.pens ? 0.5 : h > a ? 1 : h < a ? 0 : 0.5;
  const diff = Math.abs(h - a);
  const g = diff <= 1 ? 1 : diff === 2 ? 1.5 : 1.75 + (diff - 3) / 8;
  const change = INTL_TUNING.k[comp.kind] * g * (w - we);
  nh.form = Math.round((nh.form + change) * 10) / 10;
  na.form = Math.round((na.form - change) * 10) / 10;
}

// ---------------------------------------------------------------------------
// Moving competitions on
// ---------------------------------------------------------------------------

function groupsDone(comp: IntlComp): boolean {
  return comp.groups.length > 0 && comp.matches.filter((m) => m.group).every((m) => m.score);
}

/** The winner and loser of a knockout tie, once decided. */
export function tieResult(comp: IntlComp, round: string, tie: number): { winner: string; loser: string } | null {
  const legs = comp.matches.filter((m) => m.round === round && m.tie === tie).sort((a, b) => (a.leg ?? 1) - (b.leg ?? 1));
  if (!legs.length || legs.some((m) => !m.score)) return null;
  const last = legs[legs.length - 1];
  const home = legs[0].home;
  const away = legs[0].away;
  let gh = 0;
  let ga = 0;
  for (const m of legs) {
    gh += m.home === home ? m.score![0] : m.score![1];
    ga += m.home === home ? m.score![1] : m.score![0];
  }
  let homeWins = gh > ga;
  if (gh === ga && last.pens) homeWins = last.home === home ? last.pens[0] > last.pens[1] : last.pens[1] > last.pens[0];
  return homeWins ? { winner: home, loser: away } : { winner: away, loser: home };
}

function roundDone(comp: IntlComp, round: string): boolean {
  const ms = comp.matches.filter((m) => m.round === round);
  return ms.length > 0 && ms.every((m) => m.score);
}

function ties(comp: IntlComp, round: string): number {
  return new Set(comp.matches.filter((m) => m.round === round).map((m) => m.tie)).size;
}

/** Draw a knockout round's ties onto its dates. */
function addRound(comp: IntlComp, plan: KoPlan, pairs: [string, string][], neutral: boolean): void {
  pairs.forEach(([home, away], tie) => {
    if (plan.legs === 2) {
      addMatch(comp, { date: plan.dates[0], home, away, round: plan.name, tie, leg: 1 });
      addMatch(comp, { date: plan.dates[1], home: away, away: home, round: plan.name, tie, leg: 2 });
    } else {
      const date = plan.dates[Math.min(plan.dates.length - 1, Math.floor((tie * plan.dates.length) / pairs.length))];
      addMatch(comp, { date, home, away, round: plan.name, tie, ...(neutral ? { neutral: true } : {}) });
    }
  });
  comp.koMade += 1;
}

/** A tournament's knockout bracket from the group stage: winners, runners-up and the best thirds,
 *  the top seeds kept apart, no two teams from one group in the first round where it can be helped. */
function tournamentBracket(world: GameWorld, comp: IntlComp): [string, string][] {
  const f = FORMATS[comp.kind as "euro"];
  const seeds = [...rankAcross(world, comp, 0), ...rankAcross(world, comp, 1), ...rankAcross(world, comp, 2).slice(0, f.thirds)];
  const n = seeds.length;
  const pairs: { code: string; group: string }[][] = [];
  for (let i = 0; i < n / 2; i++) pairs.push([seeds[i], seeds[n - 1 - i]]);
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i][0].group !== pairs[i][1].group) continue;
    for (let j = i + 1; j < pairs.length; j++) {
      if (pairs[j][1].group !== pairs[i][0].group && pairs[i][1].group !== pairs[j][0].group) {
        [pairs[i][1], pairs[j][1]] = [pairs[j][1], pairs[i][1]];
        break;
      }
    }
  }
  return bracket(pairs.length).map((s) => [pairs[s].map((x) => x.code)[0], pairs[s].map((x) => x.code)[1]] as [string, string]);
}

/** Bracket order of 0-based seeds: 0 and 1 meet only in the final. */
function bracket(n: number): number[] {
  const order = (k: number): number[] => (k <= 1 ? [1] : order(k / 2).flatMap((s) => [s, k + 1 - s]));
  return order(n).map((s) => s - 1);
}

function advanceAll(world: GameWorld, date: string): void {
  for (const comp of [...world.intl!.comps]) if (!comp.done) advance(world, comp, date);
}

function advance(world: GameWorld, comp: IntlComp, date: string): void {
  resolvePending(world, comp);
  if (comp.kind === "nl" && !comp.moves && groupsDone(comp)) comp.moves = nlMoves(world, comp);
  if (comp.groups.length && comp.koMade === 0) {
    if (!groupsDone(comp)) return;
    groupStageOver(world, comp, date);
    if (comp.done || comp.koMade === 0) return;
  }
  // Knockout rounds.
  const current = comp.plan[comp.koMade - 1];
  if (!current || !roundDone(comp, current.name)) return;
  const third = comp.thirdOn && comp.matches.find((m) => m.round === "Third place");
  if (comp.koMade >= comp.plan.length) {
    if (third && !third.score) return;
    finish(world, comp, date);
    return;
  }
  const n = ties(comp, current.name);
  const results = Array.from({ length: n }, (_, i) => tieResult(comp, current.name, i)!);
  const nextPlan = comp.plan[comp.koMade];
  const tournament = isTournament(comp.kind);
  // Teams out now go home.
  const thirdPlace = nextPlan.name === "Final" && comp.thirdOn;
  if (tournament && !thirdPlace) for (const r of results) release(world, r.loser, date, true);
  let pairs: [string, string][];
  if (comp.kind === "wcPO") {
    pairs = [[comp.byes![0], results[0].winner], [comp.byes![1], results[1].winner]];
  } else {
    pairs = [];
    for (let i = 0; i + 1 < results.length; i += 2) pairs.push([results[i].winner, results[i + 1].winner]);
  }
  const neutral = tournament || comp.kind === "wcPO" || (comp.kind === "nl" && comp.koMade >= 1);
  addRound(comp, nextPlan, pairs, neutral);
  if (thirdPlace && results.length === 2) {
    addMatch(comp, { date: comp.thirdOn!, home: results[0].loser, away: results[1].loser, round: "Third place", tie: 0, neutral: true });
  }
  // The squads still in: their stay runs to the next match.
  if (tournament) for (const [a, b] of pairs) for (const c of [a, b]) extendSquad(world, comp, c);
}

function extendSquad(world: GameWorld, comp: IntlComp, code: string): void {
  const squad = world.intl!.squads[code];
  if (!squad || squad.comp !== comp.id) return;
  const last = comp.matches.filter((m) => m.home === code || m.away === code).map((m) => m.date).sort().at(-1)!;
  const until = addDays(last, 1 + INTL_TUNING.holidayDays);
  if (until > squad.until) squad.until = until;
  for (const id of squad.ids) {
    const p = world.players[id];
    if (p?.away?.nation === code && until > p.away.until) p.away.until = until;
  }
}

/** Euro 2028 qualifying's "W-QF1" slots, filled when the Nations League quarter-finals end. */
function resolvePending(world: GameWorld, comp: IntlComp): void {
  if (!comp.pending) return;
  const nl = world.intl!.comps.find((c) => c.kind === "nl" && c.year === comp.year - 2);
  if (!nl || !roundDone(nl, "Quarter-finals")) return;
  const results = Object.entries(comp.pending).map(([slot, tie]) => ({ slot, r: tieResult(nl, "Quarter-finals", tie) }));
  if (results.some((x) => !x.r)) return;
  // The real draw kept the real quarter-finalists out of the groups of five. When the game's
  // quarter-finalists differ, each one already drawn swaps places with a real one left out.
  const inGroups = new Set(comp.groups.flatMap((g) => g.teams));
  const qf = results.flatMap((x) => [x.r!.winner, x.r!.loser]);
  const rating = (c: string) => nationRating(world.intl!.nations[c]);
  const drawn = qf.filter((c) => inGroups.has(c)).sort((a, b) => rating(b) - rating(a));
  const left = nl.groups.flatMap((g) => g.teams).filter((c) => !inGroups.has(c) && !qf.includes(c)).sort((a, b) => rating(b) - rating(a));
  const swaps = new Map(drawn.map((c, i) => [c, left[i]] as const).filter(([, to]) => !!to));
  if (swaps.size) {
    const swap = (c: string) => swaps.get(c) ?? c;
    for (const g of comp.groups) g.teams = g.teams.map(swap);
    for (const m of comp.matches) {
      m.home = swap(m.home);
      m.away = swap(m.away);
    }
  }
  for (const { slot, r } of results) {
    if (!r) return;
    const swap = (c: string) => (c === `W-${slot}` ? r.winner : c === `L-${slot}` ? r.loser : c);
    for (const g of comp.groups) g.teams = g.teams.map(swap);
    for (const m of comp.matches) {
      m.home = swap(m.home);
      m.away = swap(m.away);
    }
  }
  delete comp.pending;
}

/** Nations League promotion and relegation: group winners of B, C and D go up; the bottom of A and B
 *  and the two worst fourth-placed teams of C go down. */
function nlMoves(world: GameWorld, comp: IntlComp): { up: string[]; down: string[] } {
  const tables = (prefix: string) => comp.groups.filter((g) => g.name.startsWith(prefix)).map((g) => groupTable(world, comp, g.name));
  const up: string[] = [];
  const down: string[] = [];
  for (const t of tables("A")) down.push(t[t.length - 1].code);
  for (const t of tables("B")) { up.push(t[0].code); down.push(t[t.length - 1].code); }
  for (const t of tables("C")) up.push(t[0].code);
  down.push(...rankAcross(world, comp, 3, comp.groups.filter((g) => g.name.startsWith("C"))).map((x) => x.code).slice(-2));
  for (const t of tables("D")) up.push(t[0].code);
  return { up, down };
}

function groupStageOver(world: GameWorld, comp: IntlComp, date: string): void {
  const tables = (prefix = "") => comp.groups.filter((g) => g.name.startsWith(prefix)).map((g) => groupTable(world, comp, g.name));
  switch (comp.kind) {
    case "nl": {
      const a = tables("A");
      if (a.length === 4) addRound(comp, comp.plan[0], NL_QF.map(([w, r]) => [a[r][1].code, a[w][0].code] as [string, string]), false);
      else comp.done = true;
      return;
    }
    case "euroQ":
    case "wcQ": {
      if (comp.conf === "UEFA") {
        uefaQualification(world, comp);
        return;
      }
      const order = [0, 1, 2, 3].flatMap((pos) => rankAcross(world, comp, pos)).map((x) => x.code);
      comp.qualified = order.slice(0, comp.slots ?? 0);
      comp.playoff = order.slice(comp.slots ?? 0, (comp.slots ?? 0) + (comp.conf ? WC_PLAYOFF[comp.conf] : 0));
      finish(world, comp, date);
      return;
    }
    case "afconQ": {
      const q: string[] = [];
      for (const t of tables()) {
        const host = t.find((r) => comp.hosts.includes(r.code));
        if (host) q.push(host.code, t.find((r) => r.code !== host.code)!.code);
        else q.push(t[0].code, t[1].code);
      }
      comp.qualified = q;
      finish(world, comp, date);
      return;
    }
    default: {
      // A tournament: the teams out go on holiday; the rest play the knockouts.
      const pairs = tournamentBracket(world, comp);
      const through = new Set(pairs.flat());
      for (const g of comp.groups) for (const c of g.teams) if (!through.has(c)) release(world, c, date, true);
      addRound(comp, comp.plan[0], pairs, true);
      for (const c of through) extendSquad(world, comp, c);
    }
  }
}

/** UEFA's qualifying: the group winners qualify; for the Euros the best runners-up and up to two
 *  hosts too; the next best play off in paths of four for the places left. */
function uefaQualification(world: GameWorld, comp: IntlComp): void {
  const winners = rankAcross(world, comp, 0).map((x) => x.code);
  const runners = rankAcross(world, comp, 1).map((x) => x.code);
  const thirds = rankAcross(world, comp, 2).map((x) => x.code);
  let direct: string[];
  let paths: number;
  if (comp.kind === "euroQ") {
    direct = [...winners, ...runners.slice(0, 8)];
    const order = [...winners, ...runners, ...thirds, ...[3, 4].flatMap((p) => rankAcross(world, comp, p).map((x) => x.code))];
    const reserved = comp.hosts.filter((h) => !direct.includes(h)).sort((a, b) => order.indexOf(a) - order.indexOf(b)).slice(0, 2);
    direct.push(...reserved);
    paths = 4 - reserved.length;
  } else {
    direct = winners;
    paths = Math.max(0, (comp.slots ?? 12) - winners.length);
  }
  comp.qualified = direct;
  const entrants = [...runners, ...thirds].filter((c) => !direct.includes(c)).slice(0, paths * 4);
  if (paths === 0 || entrants.length < paths * 4) {
    comp.qualified.push(...entrants.slice(0, paths));
    comp.done = true;
    return;
  }
  const pairs: [string, string][] = [];
  for (let p = 0; p < paths; p++) {
    const e = entrants.filter((_, i) => i % paths === p);
    pairs.push([e[0], e[3]], [e[1], e[2]]);
  }
  addRound(comp, comp.plan[0], pairs, false);
}

function finish(world: GameWorld, comp: IntlComp, date: string): void {
  const intl = world.intl!;
  comp.done = true;
  const name = (c: string) => intl.nations[c]?.name ?? c;
  if (comp.kind === "euroQ" || comp.kind === "wcQ" || comp.kind === "wcPO") {
    const last = comp.plan.at(-1);
    if (last && comp.koMade > 0 && comp.plan.length > 0) {
      const n = ties(comp, last.name);
      for (let i = 0; i < n; i++) {
        const r = tieResult(comp, last.name, i);
        if (r) (comp.qualified ??= []).push(r.winner);
      }
    }
    return;
  }
  if (comp.kind === "afconQ") return;
  const final = comp.plan.at(-1);
  if (!final) return;
  const r = tieResult(comp, final.name, 0);
  if (!r) return;
  comp.winner = r.winner;
  comp.runnerUp = r.loser;
  intl.honours.push({ comp: comp.id, name: comp.name, kind: comp.kind, year: comp.year, winner: r.winner, runnerUp: r.loser, date });
  const tournament = isTournament(comp.kind);
  if (tournament) {
    for (const c of [r.winner, r.loser]) release(world, c, date, true);
    const third = comp.matches.find((m) => m.round === "Third place");
    if (third) for (const c of [third.home, third.away]) release(world, c, date, true);
  }
  // The winners' players: a medal on their record.
  const squad = intl.squads[r.winner];
  const players = squad?.comp === comp.id ? squad.ids.map((id) => world.players[id]).filter((p): p is Player => !!p) : [];
  for (const p of players) {
    p.intl ??= { caps: 0, goals: 0 };
    (p.intl.honours ??= []).push(comp.name);
  }
  const f = comp.matches.find((m) => m.round === final.name);
  const score = f?.score ? `${f.score[0]}-${f.score[1]}${f.pens ? ` (${f.pens[0]}-${f.pens[1]} on penalties)` : f.aet ? " after extra time" : ""}` : "";
  const stars = players.filter((p) => (p.intl?.caps ?? 0) > 0).sort((a, b) => overall(b) - overall(a)).slice(0, 3).map((p) => p.name);
  postNews(world, {
    date, category: "results", importance: tournament ? 3 : 2,
    clubIds: [], playerIds: players.slice(0, 5).map((p) => p.id),
    headline: `${name(r.winner)} win the ${comp.name}`,
    body: `${name(r.winner)} beat ${name(r.loser)} ${score} in the final.${stars.length ? ` ${stars.join(", ")} lift the trophy.` : ""}`,
  });
}

// ---------------------------------------------------------------------------
// Each day
// ---------------------------------------------------------------------------

/** International football for one day: new competitions, call-ups, today's matches, the next
 *  rounds, and players coming home. Called after the clubs' matches. */
export function intlDay(world: GameWorld, date: string): void {
  const intl = world.intl;
  if (!intl) return;
  ensureComps(world, date);
  for (const n of Object.values(intl.nations)) if (n.form) n.form = Math.round(n.form * INTL_TUNING.formFadePerDay * 10) / 10;

  // Call-ups: squads join a few days before a window's first match (ten before a tournament).
  const notices: string[] = [];
  let pools: Map<string, Player[]> | null = null;
  for (const comp of intl.comps) {
    if (comp.done) continue;
    const tournament = isTournament(comp.kind);
    for (const m of comp.matches) {
      // Called up today, after the clubs' matches: away from tomorrow, the day he joins.
      if (m.score || m.date <= date || !ready(m) || joinDay(m.date, tournament) > addDays(date, 1)) continue;
      for (const code of [m.home, m.away]) {
        const s = intl.squads[code];
        if (s && s.until > m.date && (s.comp === comp.id || !tournament)) continue;
        // The nation's matches in this window (a tournament: all its group games).
        const mine = comp.matches.filter((x) => (x.home === code || x.away === code) && !x.score && x.date >= m.date && x.date <= addDays(m.date, tournament ? 30 : 10));
        const last = mine.map((x) => x.date).sort().at(-1) ?? m.date;
        pools ??= nationPools(world, date);
        callUp(world, comp, code, m.date, last, pools, notices);
      }
    }
  }
  if (pools) updateDrift(intl);
  if (notices.length) {
    postInbox(world, {
      key: `intl:${date}`, date, kind: "international",
      title: notices.length === 1 ? `${notices[0].split(" (")[0]} called up` : `${notices.length} players called up`,
      body: `Away on international duty: ${notices.join(", ")}. They miss any club matches until they're back.`,
      playerIds: Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && p.away && p.away.until > date && intl.squads[p.away.nation]?.ids.includes(p.id)).map((p) => p.id).slice(0, 12),
      clubIds: [world.meta.userClubId],
      link: { to: "/international", label: "International" },
    });
  }

  // Today's matches.
  let played = false;
  for (const comp of intl.comps) {
    if (comp.done) continue;
    for (const m of comp.matches) {
      if (m.date !== date || m.score || !ready(m)) continue;
      playMatch(world, comp, m, createRng(hashSeed(world.meta.seed, "intl", m.id)));
      played = true;
    }
  }
  if (played) advanceAll(world, date);
  catchUpLate(world, date);

  // Players whose time away is over.
  for (const p of Object.values(world.players)) {
    if (p.away && p.away.until <= addDays(date, 1)) p.away = null;
  }
  for (const [code, s] of Object.entries(intl.squads)) if (s.until <= addDays(date, 1)) delete intl.squads[code];
}

/** A match left unplayed on its day (a slot filled late): played the next day. */
function catchUpLate(world: GameWorld, date: string): void {
  const late = world.intl!.comps.flatMap((c) => (c.done ? [] : c.matches.filter((m) => !m.score && m.date < date && ready(m)).map((m) => ({ c, m }))));
  if (!late.length) return;
  for (const { c, m } of late) playMatch(world, c, m, null);
  advanceAll(world, date);
}

/** The day a squad meets up: a few days before the first match, not before that week's Monday. */
function joinDay(first: string, tournament: boolean): string {
  if (tournament) return addDays(first, -INTL_TUNING.joinTournament);
  const back = Math.min(INTL_TUNING.joinWindow, (weekday(first) + 6) % 7);
  return addDays(first, -back);
}

/** The real fixtures' season (later seasons use the generated windows). */
const DATA_SEASON = 2026;

/**
 * Days of the season starting in `startYear` that belong to international windows, from the
 * Monday players meet up to the Tuesday they're back: no cup or European night is played then.
 * The real season uses the real fixtures' dates; later ones the generated windows.
 */
export function windowDays(world: Pick<GameWorld, "intl">, startYear: number): Set<string> {
  const out = new Set<string>();
  if (!world.intl) return out;
  const add = (from: string, to: string) => {
    for (let d = from; d <= to; d = addDays(d, 1)) out.add(d);
  };
  if (startYear <= DATA_SEASON) {
    for (const c of world.intl.comps) {
      if (isTournament(c.kind)) continue;
      for (const m of c.matches) if (m.date >= `${startYear}-08-01` && m.date < `${startYear + 1}-06-01`) add(addDays(m.date, -3), addDays(m.date, 1));
    }
  } else {
    for (const [y, mo] of [[startYear, 9], [startYear, 10], [startYear, 11], [startYear + 1, 3]] as [number, 3 | 9 | 10 | 11][]) {
      const [d1, d2] = windowDates(y, mo);
      add(addDays(d1, -3), addDays(d2, 2));
    }
  }
  return out;
}

/** True while the player is away with his national team (or on holiday after a tournament). */
export function onInternationalDuty(p: Player, date: string): boolean {
  return !!p.away && p.away.until > date;
}

/** Competitions to show: those under way first, then the latest finished. */
export function shownComps(world: GameWorld): IntlComp[] {
  const comps = world.intl?.comps ?? [];
  const date = world.meta.date;
  const live = comps.filter((c) => !c.done && c.matches.some((m) => m.date <= addDays(date, 120)));
  const later = comps.filter((c) => !c.done && !live.includes(c));
  const finished = comps.filter((c) => c.done).sort((a, b) => ((b.matches.at(-1)?.date ?? "") < (a.matches.at(-1)?.date ?? "") ? -1 : 1));
  return [...live, ...finished, ...later];
}
