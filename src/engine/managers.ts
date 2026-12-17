/**
 * Managers: real coaches with their own philosophy, and boards that sack them.
 *
 * Every computer club has a manager. A manager brings:
 *   - ability: how much better his teams do than their squads say (from real records:
 *     the change in his clubs' strength while he was in charge, pipeline/managers.py);
 *   - a style: formation, how high he presses, how much he wants the ball, how direct he
 *     plays, how much he trusts young players, how much he rotates (from his clubs' real
 *     numbers when he coached in the game's leagues);
 *   - system fit: each player suits a style more or less, by his attributes, and a little
 *     by chemistry nobody can predict. A new manager lifts some players and sinks others.
 *
 * Boards judge their manager against what the squad should achieve. A weekly review during
 * the season, and one at the end of it, can end in a sacking; each club's patience comes
 * from how often it really sacked managers. The vacancy goes to a free agent, or to a
 * manager poached from a smaller club, after a few days with a caretaker.
 *
 * The user's club is the user's: its board never sacks, and system fit there follows the
 * user's own tactics.
 */
import { addDays, daysBetween, formatDay, seasonStartYear, weekday } from "./calendar";
import { DIFFICULTY, difficultyOf } from "./difficulty";
import { EXPECT_TUNING, boardTargets, expectedPpg, lowestTarget, projectedPpg, squadStrength } from "./expectations";
import { postInbox } from "./inbox";
import { payCompensation } from "./finance";
import { generatedName } from "./names";
import { ordinal, postNews, tableFor } from "./news";
import { ageOn, overall } from "./ratings";
import { createRng, hashSeed, int, next, normal, pick, type Rng } from "./rng";
import type { Club, Fixture, Formation, League, Player, Tactics } from "./types";
import type { GameWorld } from "./world";
import type { TeamStyle } from "./match/types";
import { playedLeagues } from "./world";
import { rivalryTier } from "./transfers/rivals";
import { fanBoardFactor } from "./fans";
import { gamesIn, seasonGames } from "./formats";

export interface ManagerStyle {
  formation: Formation;
  /** 0 to 1: how high and hard his teams press (share of clubs below him). */
  pressing: number;
  /** 0 to 1: how much his teams keep the ball, beyond what their quality gives them. */
  possession: number;
  /** 0 to 1: how direct his teams play (long balls, quick attacks). */
  directness: number;
  /** 0 to 1: how many minutes he gives players aged 21 or under. */
  youth: number;
  /** His rotation habit, as club.rotation (lineup.ts), when known. */
  rotation: number | null;
  /** False when there are no games to measure it from (a real manager out of these leagues lately). */
  known: boolean;
  /** What it is measured from: his own games in charge; his club's own seasons (too new in the job
   *  for games of his own); or, for a coach made up for the game, a real coach's. */
  basis?: "manager" | "club" | "model";
}

export interface ManagerSpell {
  clubId: string | null;
  /** The club's name (clubs outside the game have only this). */
  club: string;
  from: string;
  to: string | null;
  caretaker?: boolean;
  nationalTeam?: boolean;
  /** Matches in the game: played, won, drawn, lost. */
  p?: number;
  w?: number;
  d?: number;
  l?: number;
  left?: "sacked" | "poached" | "resigned" | "retired" | "contract";
}

export interface Manager {
  id: string;
  name: string;
  birthDate: string | null;
  nationality: string;
  /** From the real records (true) or made up for the game (a former player taking up coaching). */
  real: boolean;
  /** 1 to 100: how much his teams outdo their squads. */
  ability: number;
  /** 1 to 100: how big a job he can get. */
  reputation: number;
  style: ManagerStyle;
  clubId: string | null;
  since: string | null;
  /** Out of work since this date (free agents). */
  freeSince?: string | null;
  career: ManagerSpell[];
  retired?: string;
  /** A former player: his caps or playing id, for the manager page. */
  playerId?: string;
  /** The user. */
  user?: boolean;
  /** His contract with his club: the last day and the wage (euros a year). */
  contract?: ManagerContract;
  /** League finishes against his boards' targets, latest last (the board's credit; the user's track record in careers.ts). */
  seasons?: { season: string; clubId: string; pos: number; expected: number; n: number }[];
}

export interface ManagerContract {
  until: string;
  wage: number;
}

export type Background = "international" | "pro" | "coach" | "unknown";

/** What the user chooses for his own manager. */
export interface UserManagerInput {
  name: string;
  nationality: string;
  birthDate: string;
  background: Background;
  formation: Tactics["formation"];
  pressing: Tactics["pressing"];
  tempo: Tactics["tempo"];
  /** His board can sack him. */
  sackable: boolean;
  /** Play as the club's real manager (his id in managers.json): his name, age, nationality,
   *  career, reputation and ability (how boards rate him, careers.ts) instead of the ones above.
   *  In matches it adds nothing: how good a manager you are there is up to you. */
  realId?: string | null;
}

/** One change of manager, for the Managers page and the news. */
export interface ManagerMove {
  date: string;
  season: string;
  clubId: string;
  outId: string | null;
  inId: string | null;
  how: "sacked" | "poached" | "appointed" | "retired" | "contract";
  /** League position when it happened (sackings). */
  position?: number;
}

/** What pipeline/managers.py writes to public/data/managers.json. */
export interface ManagerData {
  version: string;
  managers: (Omit<Manager, "clubId" | "since" | "freeSince" | "retired"> & { fotmobId?: number })[];
  /** Club id → manager id on the first day of each kind of save. */
  jobs: { aug: Record<string, string>; dec: Record<string, string> };
  /** Club id → FotMob's id for the manager behind `jobs.dec`, when this file was built. */
  fotmob?: Record<string, number>;
  /** Club id → how quick its board is to sack, 1 = its league's usual (real sackings since 2010). */
  patience?: Record<string, number>;
  /** League id → in-season sackings per club per season (real, since 2010). */
  leagueRate?: Record<string, number>;
  /** League id → summer sackings per club per season (real, since 2010). */
  summerRate?: Record<string, number>;
  /** Club id → how the club itself plays (its own recent seasons), for a manager the records don't have. */
  clubStyles?: Record<string, ManagerStyle>;
}

export const MANAGER_TUNING = {
  /** Ability scale: mean and spread among the game's managers. */
  abilityMean: 65,
  abilitySd: 8,
  /** Team multiplier per standard deviation of ability, and its cap (settling.ts adds it). Kept
   *  small: the best managers already sit at the best clubs, whose ratings carry part of it. */
  boostPerSd: 0.0065,
  maxBoost: 0.016,
  /** A caretaker in charge. */
  caretaker: -0.004,
  /** System fit: multiplier at a perfect fit (and minus at the worst), and chemistry's spread.
   *  Kept small: the big clubs' styles suit their technical squads, and the players' ratings
   *  already show how well they play in them (at 0.04 the giants got ~3% on top, and won
   *  their leagues by too much). */
  fitScale: 0.015,
  attrScale: 1.6,
  chemistrySd: 0.3,
  /** Youth trust: a player of 21 or under is picked as if this much better per unit of trust above 0.5. */
  youthPick: 0.06,
  /** Free agents kept in the pool (real ones first, then former players taking up coaching). */
  freePool: 25,
  /** Real free agents considered: out of work for at most this many years. */
  freeYears: 4,
  /** No review before this many league games. */
  minPlayed: 5,
  /** A board that has already sacked two managers this season: its risk is this share (real
   *  tables: about 25 clubs a season change twice, only about 4 three times). */
  thirdChange: 0.35,
  /** End of season: sacking chance at expectation, per unit of gap, and when relegated. */
  summerBase: 0.12,
  summerGap: 4,
  relegated: 0.55,
  /** Days from a manager leaving to his successor's appointment, as twentieths of the real ones
   *  (2,377 in-season and 1,269 summer changes since 2010-11): in season a third the same day,
   *  half within a day, 79% within a week, a long caretaker spell 1 in 10; in summer half within
   *  four days, 1 in 10 over a month. */
  vacancyDays: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 4, 6, 8, 11, 17, 36, 60],
  summerVacancyDays: [0, 0, 0, 0, 1, 1, 1, 1, 2, 3, 4, 6, 8, 10, 13, 16, 19, 24, 31, 43, 60],
  /** A club looks at managers whose reputation is at least its own minus this; a manager goes
   *  to a club whose reputation is at least his own minus this (more when out of work long). */
  clubReach: 14,
  managerReach: 10,
  reachPerMonth: 1.5,
  /** Poaching: only from a club this much smaller; mid-season, this share of the time. */
  poachGap: 10,
  poachMidSeason: 0.25,
  /** The user's starting reputation by background: a former international, a former pro, a
   *  coach with badges and lower-league experience, a complete unknown. */
  background: { international: 70, pro: 56, coach: 42, unknown: 28 } as Record<Background, number>,
  /** Sacked: job offers from clubs up to this far above his reputation and this far below it. */
  offersAbove: 6,
  offersBelow: 30,
  offers: 4,
  /** Players weigh the user's reputation against his club's: pull points per point, and the cap. */
  pullPerRep: 1 / 6,
  pullCap: 3,
  /** Retirement from this age, per year over it. */
  retireFrom: 67,
  retirePerYear: 0.12,
  /** Contracts. Yearly wage = this at a club with €100M revenue, times revenue/100M to the power
   *  below, times 0.6 + 0.8 × reputation/100 (about €4M a year at a mid-table Premier League
   *  club, €12–18M at the giants, under €1M in most second divisions). */
  wageAt100M: 2_500_000,
  wagePower: 0.85,
  minWage: 150_000,
  /** A new contract runs two or three seasons. */
  contractYears: [2, 3] as const,
  /** A club poaching a manager pays his club this many times what is left of his wages (at
   *  least half a year's), and only when its money allows. */
  poachTimes: 2,
  /** A board renews a contract that runs out this summer unless the club finished more than
   *  this share of the league below target; one with a year left is extended two more seasons
   *  when the club finished this share above target. */
  renewBelow: 0.1,
  extendAbove: 0.1,
};

let DATA: ManagerData | null = null;

/** When a club that has just lost its manager appoints the next one: a day from the real spread
 *  of gaps (MANAGER_TUNING.vacancyDays). A gap of 0 is filled the next morning. */
export function vacancyFill(rng: Rng, date: string, summer: boolean): string {
  const table = summer ? MANAGER_TUNING.summerVacancyDays : MANAGER_TUNING.vacancyDays;
  const x = next(rng) * (table.length - 1);
  const i = Math.floor(x);
  return addDays(date, Math.round(table[i] + (table[i + 1] - table[i]) * (x - i)));
}

/** Real managers (public/data/managers.json), loaded by the worker before a save starts. */
export function setManagerData(data: unknown): void {
  DATA = (data as ManagerData) ?? null;
}

export function hasManagerData(): boolean {
  return !!DATA;
}

const foldName = (s: string | null | undefined) =>
  (s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();

/**
 * Who is in charge of each club on a save's first day: club id → manager id, or null for someone
 * the records don't have (he gets FotMob's name). A Live save starts from this week's world, which
 * can be newer than the managers file: where FotMob names a different manager than the one behind
 * the file's job, the club has changed manager since. The new man is found by his FotMob id, else
 * by name among the real managers. `left` are the men who lost their job that way, `moved` the
 * real managers appointed that way.
 */
export function startingJobs(
  data: ManagerData | null, clubs: Pick<Club, "id" | "managerName" | "source">[], live: boolean,
): { jobs: Record<string, string | null>; left: string[]; moved: string[] } {
  const base: Record<string, string | null> = { ...(data ? (live ? data.jobs.dec : data.jobs.aug) : {}) };
  if (!data || !live || !data.fotmob) return { jobs: base, left: [], moved: [] };
  const byFotmob = new Map(data.managers.filter((m) => m.fotmobId).map((m) => [m.fotmobId!, m.id]));
  const names = new Map<string, string[]>();
  for (const m of data.managers) names.set(foldName(m.name), [...(names.get(foldName(m.name)) ?? []), m.id]);
  const changed = clubs.filter((c) => {
    const now = c.source?.managerFotmobId;
    const then = data.fotmob![c.id];
    return !!now && !!then && now !== then;
  });
  const jobs = { ...base };
  const appointed = new Set<string>();
  const left: string[] = [];
  for (const c of changed) {
    if (base[c.id]) left.push(base[c.id]!);
    const named = names.get(foldName(c.managerName)) ?? [];
    const id = byFotmob.get(c.source!.managerFotmobId!) ?? (named.length === 1 ? named[0] : undefined);
    jobs[c.id] = id && !appointed.has(id) ? id : null;
    if (jobs[c.id]) appointed.add(jobs[c.id]!);
  }
  // A manager who has moved is no longer at his old club.
  const moved = new Set(changed.map((c) => c.id));
  for (const [cid, id] of Object.entries(jobs)) if (id && appointed.has(id) && !moved.has(cid)) jobs[cid] = null;
  const working = new Set(Object.values(jobs).filter(Boolean));
  return { jobs, left: left.filter((id) => !working.has(id)), moved: [...appointed] };
}

// ---------------------------------------------------------------------------
// Setting up a save
// ---------------------------------------------------------------------------

/** Gives every computer club a manager and fills the free-agent pool. Old saves get theirs on load. */
export function initManagers(world: GameWorld): void {
  if (world.managers) {
    ensureManagerContracts(world);
    return;
  }
  world.managers = {};
  world.managerMoves = [];
  const date = world.meta.date;
  const user = world.meta.userClubId;
  const rng = createRng(hashSeed(world.meta.seed, "managers"));
  const { jobs, left, moved } = startingJobs(DATA, Object.values(world.clubs), world.meta.startMode === "live");
  const byId = new Map((DATA?.managers ?? []).map((m) => [m.id, m]));
  const employed = new Set<string>();
  const pros = retiredPros(world);

  for (const club of Object.values(world.clubs)) {
    const data = jobs[club.id] ? byId.get(jobs[club.id]!) : undefined;
    club.board = { expected: 0, patience: DATA?.patience?.[club.id] ?? Math.exp(normal(rng, 0, 0.25)) };
    if (club.id === user) {
      club.managerId = null;
      club.managerName = "You";
      // The man you replaced is out of work.
      if (data) world.managers[data.id] = { ...structuredClone(data), clubId: null, since: null, freeSince: date };
      continue;
    }
    const m: Manager = data
      ? { ...structuredClone(data), clubId: null, since: null }
      // No record of him: his side plays the club's own way (its recent seasons) until he has games.
      : generateManager(world, rng, club.country, club.reputation, DATA?.clubStyles?.[club.id], pros);
    // No record of him: a made-up career, but the real coach's name where FotMob gives it.
    if (!data && club.managerName && club.managerName !== "You") m.name = club.managerName;
    const open = [...m.career].reverse().find((s) => s.clubId === club.id && !s.to);
    // A real manager who has moved since the records: his old job is over.
    if (!open && moved.includes(m.id)) for (const s of m.career) if (!s.to && !s.nationalTeam) s.to = date;
    m.clubId = club.id;
    m.since = open?.from && open.from <= date ? open.from : date;
    if (!open) m.career.push({ clubId: club.id, club: club.name, from: m.since, to: null });
    world.managers[m.id] = m;
    employed.add(m.id);
    club.managerId = m.id;
    club.managerName = m.name;
    applyManagerTactics(world, club);
  }

  // Managers who have lost their job since the records (startingJobs) are out of work.
  for (const id of left) {
    const data = byId.get(id);
    if (!data || world.managers[id]) continue;
    const m: Manager = { ...structuredClone(data), clubId: null, since: null, freeSince: date };
    for (const s of m.career) if (!s.to && !s.nationalTeam) s.to = date;
    world.managers[id] = m;
  }

  // Free agents: real managers out of work, who had a job in the last few years.
  const cutoff = addDays(date, -365 * MANAGER_TUNING.freeYears);
  const free = (DATA?.managers ?? [])
    .filter((m) => !employed.has(m.id) && !world.managers![m.id] && availableOn(m.career, date) && lastJobEnd(m.career, date) >= cutoff)
    .sort((a, b) => b.reputation - a.reputation)
    .slice(0, MANAGER_TUNING.freePool);
  for (const m of free) world.managers[m.id] = { ...structuredClone(m), clubId: null, since: null, freeSince: lastJobEnd(m.career, date) };
  topUpPool(world, rng);
  setExpectations(world);
  ensureManagerContracts(world);
}

/** Has no job (club or national team) on this date. */
function availableOn(career: ManagerSpell[], date: string): boolean {
  return !career.some((s) => s.from <= date && (!s.to || s.to > date));
}

function lastJobEnd(career: ManagerSpell[], date: string): string {
  let last = "";
  for (const s of career) if (s.to && s.to <= date && s.to > last) last = s.to;
  return last;
}

const FORMATION_SHARE: [Formation, number][] = [
  ["4-2-3-1", 0.32], ["4-3-3", 0.3], ["3-4-3", 0.1], ["4-4-2", 0.1], ["3-5-2", 0.08], ["4-1-4-1", 0.06], ["5-3-2", 0.04],
];

/**
 * A made-up coach's style: a real coach's, measured from his games, give or take a little. Only
 * without the real managers file (tests) is it drawn from a spread.
 */
function modelStyle(rng: Rng): ManagerStyle {
  const measured = (DATA?.managers ?? []).filter((m) => m.style.known && m.style.basis !== "club");
  if (!measured.length) return spreadStyle(rng);
  const s = pick(rng, measured).style;
  const near = (v: number) => Math.min(0.97, Math.max(0.03, v + normal(rng, 0, 0.04)));
  return { ...s, pressing: near(s.pressing), possession: near(s.possession), directness: near(s.directness), youth: near(s.youth),
    rotation: null, known: true, basis: "model" };
}

function spreadStyle(rng: Rng): ManagerStyle {
  let r = next(rng);
  let formation: Formation = "4-2-3-1";
  for (const [f, w] of FORMATION_SHARE) {
    if (r < w) { formation = f; break; }
    r -= w;
  }
  const u = () => Math.min(0.95, Math.max(0.05, normal(rng, 0.5, 0.2)));
  return { formation, pressing: u(), possession: u(), directness: u(), youth: u(), rotation: null, known: false };
}

/**
 * A manager made up for the game: a former player of that nation taking up coaching when one
 * is free (keeping his name), otherwise a generated name. Ability around the level of job.
 */
export function generateManager(world: GameWorld, rng: Rng, nation: string, level: number, style?: ManagerStyle, pros = retiredPros(world)): Manager {
  const taken = new Set(Object.values(world.managers ?? {}).map((m) => m.name));
  const startYear = seasonStartYear(world.meta.season);
  const exPro = pros.find((p) => p.nationality === nation && !taken.has(p.name));
  const name = exPro?.name ?? generatedName(nation, undefined, taken, rng);
  const id = `m-g${hashSeed(world.meta.seed, name, world.nextId++).toString(36)}`;
  const ability = Math.round(Math.min(85, Math.max(40, normal(rng, 52 + level * 0.12, 6))));
  return {
    id,
    name,
    birthDate: exPro?.birthDate ?? `${startYear - int(rng, 36, 55)}-0${int(rng, 1, 9)}-1${int(rng, 0, 9)}`,
    nationality: exPro?.nationality ?? nation,
    real: false,
    ability,
    reputation: Math.round(Math.min(90, Math.max(20, level - 8 + normal(rng, 0, 6)))),
    style: style ? structuredClone(style) : modelStyle(rng),
    clubId: null,
    since: null,
    freeSince: world.meta.date,
    career: [],
    ...(exPro ? { playerId: exPro.id } : {}),
  };
}

function peakOverall(p: Player): number {
  return Math.max(overall(p), ...(p.history ?? []).map((h) => h.overall));
}

/** Players retired at least a season who were good enough (70+ at their peak) to be offered coaching. */
function retiredPros(world: GameWorld): Player[] {
  const startYear = seasonStartYear(world.meta.season);
  return Object.values(world.players).filter((p) =>
    p.retired && p.leftFor === "retirement" && Number(p.retired.slice(0, 4)) <= startYear - 1 && peakOverall(p) >= 70);
}

/** Keeps the free-agent pool at its size with former players taking up coaching. */
function topUpPool(world: GameWorld, rng: Rng): void {
  const free = Object.values(world.managers ?? {}).filter((m) => !m.clubId && !m.retired).length;
  const nations = Object.values(world.clubs).map((c) => c.country);
  const pros = retiredPros(world);
  for (let i = free; i < MANAGER_TUNING.freePool; i++) {
    const m = generateManager(world, rng, pick(rng, nations), int(rng, 45, 75), undefined, pros);
    world.managers![m.id] = m;
  }
}

// ---------------------------------------------------------------------------
// Style, tactics and fit
// ---------------------------------------------------------------------------

export function managerOf(world: GameWorld, clubId: string | null | undefined): Manager | null {
  if (!clubId) return null;
  const id = world.clubs[clubId]?.managerId;
  return id ? world.managers?.[id] ?? null : null;
}

/** The measured style a computer club's matches follow (none for the user's club, who plays only
 *  the tactics he sets, or a manager with no games to measure). */
export function teamStyle(world: GameWorld, clubId: string): TeamStyle | undefined {
  if (clubId === world.meta.userClubId) return undefined;
  const m = managerOf(world, clubId);
  return m?.style.known ? { possession: m.style.possession, directness: m.style.directness, pressing: m.style.pressing } : undefined;
}

/** How far a computer club's manager bends his way of playing to the opponent and the score, 0 to 1:
 *  each manager's own, fixed for his career; an idealist who wants the ball and presses high bends less.
 *  None for the user's club, whose tactics are never touched. */
export function pragmatism(world: GameWorld, clubId: string): number | undefined {
  if (clubId === world.meta.userClubId) return undefined;
  const m = managerOf(world, clubId);
  if (!m) return undefined;
  const own = 0.25 + 0.6 * ((hashSeed(m.id, "pragmatism") % 1000) / 1000);
  const idealism = Math.max(0, m.style.possession - 0.6) + Math.max(0, m.style.pressing - 0.75);
  return Math.min(0.95, Math.max(0.05, own - idealism));
}

/** The club plays its manager's way: formation, press and tempo, and his rotation habit. */
export function applyManagerTactics(world: GameWorld, club: Club): void {
  const m = managerOf(world, club.id);
  if (!m || club.id === world.meta.userClubId) return;
  club.tactics = managerTactics(club.tactics, m.style);
  if (m.style.rotation !== null) club.rotation = m.style.rotation;
}

export function managerTactics(base: Tactics, s: ManagerStyle): Tactics {
  const pressing = s.pressing >= 0.65 ? "high" : s.pressing <= 0.3 ? "low" : "medium";
  const tempo = s.directness >= 0.65 ? "fast" : s.possession >= 0.65 && s.directness <= 0.45 ? "slow" : "normal";
  return { ...base, formation: s.formation, pressing, tempo };
}

/** The user's style, read from the tactics he picks. */
export function styleFromTactics(t: Tactics): ManagerStyle {
  return {
    formation: t.formation,
    pressing: t.pressing === "high" ? 0.8 : t.pressing === "low" ? 0.2 : 0.5,
    possession: t.tempo === "slow" ? 0.75 : t.tempo === "fast" ? 0.35 : 0.5,
    directness: t.tempo === "fast" ? 0.8 : t.tempo === "slow" ? 0.25 : 0.5,
    youth: 0.5,
    rotation: null,
    known: true,
  };
}

function clubStyle(world: GameWorld, clubId: string): { style: ManagerStyle; key: string } | null {
  const club = world.clubs[clubId];
  if (!club) return null;
  if (clubId === world.meta.userClubId) return { style: styleFromTactics(club.tactics), key: "user" };
  const m = managerOf(world, clubId);
  return m ? { style: m.style, key: m.id } : null;
}

function seededNormal(...parts: (string | number)[]): number {
  return normal(createRng(hashSeed(...parts)), 0, 1);
}

/**
 * How well a player suits his club's way of playing, -1 to 1. His attributes against the
 * style (a runner for a pressing side, a passer for a possession side, pace and power for a
 * direct one), plus chemistry with this manager that no attribute shows.
 */
export function systemFit(
  world: GameWorld, p: Pick<Player, "id" | "attrs" | "positions" | "clubId">, clubId = p.clubId,
  /** False for a scout's estimate before a signing: chemistry only shows once he plays there. */
  chemistry = true,
): number {
  if (!clubId) return 0;
  const cs = clubStyle(world, clubId);
  if (!cs) return 0;
  const t = MANAGER_TUNING;
  const chem = chemistry ? t.chemistrySd * seededNormal(world.meta.seed, "chem", p.id, cs.key) : 0;
  if (p.positions[0] === "GK") return clamp(chem + (cs.style.possession - 0.5) * (p.attrs.passing - 50) / 60, 1);
  const a = p.attrs;
  const base = (a.pace + a.finishing + a.longShots + a.passing + a.vision + a.crossing + a.dribbling
    + a.tackling + a.positioning + a.aerial + a.strength + a.stamina) / 12;
  const press = ((2 * a.stamina + a.pace + a.tackling) / 4 - base) / 10;
  const poss = ((2 * a.passing + a.vision + a.dribbling) / 4 - base) / 10;
  const direct = ((2 * a.pace + a.strength + a.aerial) / 4 - base) / 10;
  const sp = (cs.style.pressing - 0.5) * 2;
  const so = (cs.style.possession - 0.5) * 2;
  const sd = (cs.style.directness - 0.5) * 2;
  const weight = Math.abs(sp) + Math.abs(so) + Math.abs(sd);
  const attr = weight > 0 ? (sp * press + so * poss + sd * direct) / Math.max(1, weight) : 0;
  return clamp(attr * t.attrScale + chem, 1);
}

export function fitLabel(fit: number): string {
  if (fit >= 0.4) return "Ideal";
  if (fit >= 0.15) return "Good";
  if (fit > -0.15) return "OK";
  if (fit > -0.4) return "Poor";
  return "Bad";
}

/** A short reason for the fit, for the player page. */
export function fitReason(world: GameWorld, p: Player): string {
  const cs = p.clubId ? clubStyle(world, p.clubId) : null;
  if (!cs) return "";
  const s = cs.style;
  const traits: string[] = [];
  if (s.pressing >= 0.65) traits.push("a high press");
  if (s.possession >= 0.65) traits.push("keeping the ball");
  if (s.directness >= 0.65) traits.push("direct, quick attacks");
  if (s.pressing <= 0.3) traits.push("a deep block");
  const way = traits.length ? traits.join(" and ") : "a balanced game";
  return `${cs.key === "user" ? "Your tactics" : "The manager"}: ${s.formation}, ${way}.`;
}

/** Team multiplier from the manager's ability (0 for the user's club). */
export function managerBoost(world: GameWorld, clubId: string): number {
  if (!world.managers || clubId === world.meta.userClubId) return 0;
  const m = managerOf(world, clubId);
  if (!m) return MANAGER_TUNING.caretaker;
  const t = MANAGER_TUNING;
  return clamp(((m.ability - t.abilityMean) / t.abilitySd) * t.boostPerSd, t.maxBoost);
}

/** Everything the manager adds to one player's match form. */
export function managerForm(world: GameWorld, p: Player): number {
  if (!world.managers || !p.clubId) return 0;
  return managerBoost(world, p.clubId) + systemFit(world, p) * MANAGER_TUNING.fitScale;
}

/** Lineup weight for a young player under this club's manager (1 = none). */
export function youthPick(world: GameWorld, clubId: string, p: Player, date: string): number {
  if (clubId === world.meta.userClubId) return 1;
  const m = managerOf(world, clubId);
  if (!m || ageOn(p.birthDate, date) > 21) return 1;
  return 1 + (m.style.youth - 0.5) * MANAGER_TUNING.youthPick;
}

function clamp(x: number, cap: number): number {
  return Math.max(-cap, Math.min(cap, x));
}

// ---------------------------------------------------------------------------
// Boards
// ---------------------------------------------------------------------------

/**
 * Each board's target: the league position its squad should reach, from where the club stands
 * (expectations.ts). At the start of a season that is the squad's rank; in a save started
 * mid-season it allows for the points already won and lost.
 */
export function setExpectations(world: GameWorld, only?: string, leagues?: (league: League) => boolean): void {
  const ratings = new Map<string, number[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId) continue;
    (ratings.get(p.clubId) ?? ratings.set(p.clubId, []).get(p.clubId)!).push(overall(p));
  }
  for (const league of playedLeagues(world)) {
    if (only && !league.clubIds.includes(only)) continue;
    if (leagues && !leagues(league)) continue;
    const table = tableFor(world, league.id);
    const targets = boardTargets(league.clubIds, (id) => squadStrength(ratings.get(id) ?? []), table, seasonGames(league), lowestTarget(league));
    for (const id of league.clubIds) {
      if (only && id !== only) continue;
      const club = world.clubs[id];
      const { target, squadRank } = targets.get(id)!;
      const i = table.findIndex((r) => r.clubId === id);
      const played = i >= 0 ? table[i].played : 0;
      const { setAt: _, ...board } = club.board ?? { patience: 1, expected: 0 };
      club.board = { ...board, expected: target, squadRank, ...(played > 0 ? { setAt: { pos: i + 1, played } } : {}) };
    }
  }
}

/** How quick a league's boards are in the summer against the average league (real summer
 *  sackings: Serie B's about twice the average, the Eredivisie's a third), held between. */
function summerSpeed(leagueId: string): number {
  // Against the fourteen leagues the board was fitted on, so adding a league leaves them as they were.
  const rates = FITTED_ON.map((id) => DATA?.summerRate?.[id]).filter((r): r is number => r !== undefined);
  let mine = DATA?.summerRate?.[leagueId];
  if (!mine || !rates.length) return 1;
  const average = rates.reduce((a, b) => a + b, 0) / rates.length;
  // The seven added last: Wikipedia misses their summer changes as it does their in-season ones,
  // so their summer rate is scaled up by the same amount (research rate over Wikipedia's).
  const research = BOARD_TUNING.researchRate[leagueId];
  const wiki = DATA?.leagueRate?.[leagueId];
  const inSeason = FITTED_ON.map((id) => DATA?.leagueRate?.[id]).filter((r): r is number => r !== undefined);
  if (research && wiki && inSeason.length) mine *= research / (wiki / (inSeason.reduce((a, b) => a + b, 0) / inSeason.length));
  return Math.min(BOARD_TUNING.summerSpeedMax, Math.max(BOARD_TUNING.summerSpeedMin, mine / average));
}

/** A league's real in-season manager changes per club-season against the average league's
 *  (Turkey 2.1×, the Premier League 0.6×, the Eredivisie 0.4×), for the computer clubs' boards. */
/** The leagues the board's rules were fitted on: the average of their rates is 1, so adding a
 *  league (a quick Greek board, a patient Norwegian one) leaves the others as they were. */
const FITTED_ON = ["eng1", "eng2", "esp1", "esp2", "ger1", "ger2", "ita1", "ita2", "fra1", "fra2", "ned1", "por1", "tur1", "bel1"];

function leagueChanges(leagueId: string): number {
  const research = BOARD_TUNING.researchRate[leagueId];
  if (research) return research;
  const rates = FITTED_ON.map((id) => DATA?.leagueRate?.[id]).filter((r): r is number => r !== undefined);
  const mine = DATA?.leagueRate?.[leagueId];
  if (!mine || !rates.length) return 1;
  return mine / (rates.reduce((a, b) => a + b, 0) / rates.length);
}

/** Points from the club's last five league games. */
export function lastFive(world: GameWorld, clubId: string, leagueId: string): number {
  let pts = 0;
  let n = 0;
  for (let i = world.fixtures.length - 1; i >= 0 && n < 5; i--) {
    const f = world.fixtures[i];
    if (!f.result || f.competitionId !== leagueId || (f.homeId !== clubId && f.awayId !== clubId)) continue;
    const us = f.homeId === clubId ? f.result.homeGoals : f.result.awayGoals;
    const them = f.homeId === clubId ? f.result.awayGoals : f.result.homeGoals;
    pts += us > them ? 3 : us === them ? 1 : 0;
    n++;
  }
  return n < 5 ? 7 : pts;
}

/**
 * Where the board expects the club to stand after `played` league games. With a target set at
 * the start of the season, the target itself; with one set mid-season (a save started then, or
 * a new manager), on the way there from where the club stood when it was set.
 */
export function boardPar(club: Club, played: number, n: number, games = (n - 1) * 2): number {
  const b = club.board;
  if (!b?.expected || !b.setAt) return b?.expected ?? 0;
  const share = Math.min(1, Math.max(0, (played - b.setAt.played) / Math.max(1, games - b.setAt.played)));
  return Math.round(b.setAt.pos + (b.expected - b.setAt.pos) * share);
}

/** League games a club has played since a date. */
export function leagueGamesSince(world: GameWorld, clubId: string, leagueId: string, since: string): number {
  return world.fixtures.filter((f) => f.result && f.competitionId === leagueId && f.date >= since && (f.homeId === clubId || f.awayId === clubId)).length;
}

/**
 * How every board reads its manager's results. Fitted to 1,802 real in-season sackings in the game's
 * 14 leagues since 2010-11 (docs/How the World Works.md, Managers): boards act on a run of games
 * below what the squad should take, not on a bad week. The typical sacking comes about 8 league
 * games (two months) into such a run, some 5 points short; a run under 3 points short almost
 * never costs a job, and only about 1 in 9 sackings comes in a season going better than expected.
 * The difficulty decides how quick this board is (difficulty.ts).
 */
export const BOARD_TUNING = {
  /** Points short of par in the current run before it counts as a bad run. */
  mild: 3,
  /** Chance of the sack per league game in a bad run: at `mild` points short, more per point, at
   *  most `max`. Measured with this run (par following form, below) over the real seasons, then
   *  checked by replaying these rules over all 7,000 real club-seasons since 2010-11: they give the
   *  real share of seasons with a mid-season sacking (55% at 15+ points below expectation, about
   *  a third at 5 to 10 below) at three quarters of the measured chance per game. */
  base: 0.015,
  perPoint: 0.0075,
  max: 0.05,
  /** A run past this many games: the board has mostly decided to stick with him (real: the chance
   *  falls to about 0.6 of its peak). */
  longRun: 12,
  longRunFactor: 0.6,
  /** And after the club's patience, his leeway and the difficulty, at most this. */
  cap: 0.4,
  /** Par for one game: the points a squad of its rank takes (expectations.ts), more at home,
   *  fewer against a stronger side (this share of the gap between the opponent and an average side). */
  home: 0.15,
  opponent: 0.5,
  /** Par follows how the team has actually played, as betting odds do (the real data's par):
   *  after k games, this share k / (k + adapt) of the gap between its points per game and the
   *  squad's par. So a run is a dip against the team's real level, not a gap that grows all season. */
  adapt: 12,
  /** A national cup defeat by a lower-division side: this many points off the run, a little less
   *  than a league defeat. Real data (England and Germany, 2018-19 on): a top-two-division club
   *  knocked out by a lower-division side was sacked within two weeks about a quarter more often
   *  than its league run alone predicts; a defeat by a side at its level or above made no
   *  difference, nor did a European exit. The game's cups only have the top two divisions, so the
   *  lower side is never smaller than a second-division club: one point, not a full defeat. */
  cupUpset: 1,
  /** The computer clubs' boards: the chance per game times this. The real rates already include
   *  managers in a first season, arriving mid-season, long in the job and so on, and clubs on
   *  course for their target; the game gives each of those its own credit on top, which on its
   *  own left computer clubs sacking 0.15 managers a club-season in a two-season simulation of
   *  all 14 leagues against the real 0.35. This brings them back to the real rate. Their league's
   *  speed is its real rate of in-season manager changes against the average league (leagueChanges):
   *  every departure in the game is a sacking, while in Turkey many managers resign or leave by
   *  consent, so the leagueSpeed of sackings alone would make it too calm. (The user's
   *  board keeps its credit, the warnings and the difficulty: Normal is the forgiving side of real.) */
  aiScale: 2.5,
  /** A league defeat by the club's rivals, on top of the defeat itself: points off the run, by the
   *  rivalry's tier (transfers/rivals.ts). Real data (643 derby defeats since 2010-11): sacked within
   *  two weeks 4.7% of the time against 3.4% from the league run alone; 5.8% after the fiercest. */
  derbyLoss: { 1: 1.5, 2: 0.5, 3: 0.5 } as Record<1 | 2 | 3, number>,
  /** The dressing room: first-team players (the best 16) unsettled or asking to leave. From this
   *  many the board hears of unrest, and from `splitFrom` of a split squad: the chance in a bad
   *  run times these. Set by design (no real record of dressing rooms to fit it to); results
   *  alone rarely unsettle a player, so it is mostly how he is managed. */
  unrestFrom: 2,
  unrest: 1.15,
  splitFrom: 3,
  split: 1.3,
  /** Taking over mid-season: the risk is this share for his first league games in charge. */
  rebuildGames: 10,
  rebuild: 0.5,
  /** His first season in charge, where the difficulty allows it. */
  firstSeason: 0.6,
  /** Last season at the club: beating the target, missing it, missing two in a row. A season on
   *  target is a clean slate. */
  lastBeat: 0.6,
  lastMissed: 1.25,
  twoMissed: 1.5,
  /** Each trophy in the last two seasons, and the most trophies can take off. */
  trophy: 0.6,
  trophyMin: 0.35,
  /** Over two years in the job (real: established managers last about twice as long in a slump). */
  established: 0.8,
  /** His reputation against the club's: risk × exp(-(his - club's) / scale), held between. */
  repScale: 60,
  repMin: 0.75,
  repMax: 1.15,
  /** The club's own record of patience (from its real sackings), held between. */
  patienceMin: 0.7,
  patienceMax: 1.5,
  /** How quick each league's boards are against the average, in this measure: real in-season
   *  sackings over what these rules give on the same club-seasons since 2010-11 (Turkish and
   *  Italian boards a third quicker, Dutch ones half as quick). Other leagues 1. */
  leagueSpeed: {
    eng1: 0.85, eng2: 0.87, esp1: 0.94, esp2: 1.14, ger1: 1.14, ger2: 1.12, ita1: 1.25, ita2: 1.24,
    fra1: 0.72, fra2: 0.8, ned1: 0.53, por1: 0.83, tur1: 1.36, bel1: 1.23,
    // The seven added last: the curve the fourteen above follow against their real rates
    // (speed = (rate / average)^0.49), from each league's in-season departures since 2016-17
    // (Norway 2020-2026), coaches poached by other clubs left out.
    sco1: 1.05, aut1: 1.15, sui1: 1.18, gre1: 1.51, nor1: 0.71, cze1: 1.1, den1: 0.91,
  } as Record<string, number>,
  /** The seven added last: in-season changes per club-season against the fourteen's average, from
   *  the same research (speed^(1/0.49)). Wikipedia's season tables, which give the fourteen their
   *  rates, miss many of these leagues' changes (Scotland 0.21 a club-season there against about
   *  0.46, Norway 0.08 against 0.21), so the computer clubs' boards use these instead. */
  researchRate: { sco1: 1.1, aut1: 1.33, sui1: 1.4, gre1: 2.32, nor1: 0.5, cze1: 1.22, den1: 0.83 } as Record<string, number>,
  /** End of season: a higher finish than last season. */
  improved: 0.6,
  /** End of season: the league's summer speed (summerSpeed), held between. */
  summerSpeedMin: 0.5,
  summerSpeedMax: 1.8,
  /** End of season: below this chance (before difficulty) the board doesn't act. */
  summerFloor: 0.1,
};

/** Roughly how long a bad run lasts before the job is at risk, for the board's messages. */
const PATIENCE_WORDS: Record<string, string> = { easy: "about three months", normal: "about two months", hard: "about six weeks" };

export interface Leeway {
  /** Multiplies the chance of the sack in a bad run. */
  weekly: number;
  /** Multiplies the end-of-season chance (includes progress on last season). */
  summer: number;
  reasons: string[];
  /** Which way each reason points: helps the manager, counts against him, or just a fact. */
  tones: Record<string, NoteTone>;
}

export type NoteTone = "pos" | "neg" | "info";

/** The day this season started for the board (1 July). */
function seasonFrom(world: GameWorld): string {
  return `${seasonStartYear(world.meta.season)}-07-01`;
}

/** League games a club played from `from` up to (not including) `to`. */
export function leagueGamesBetween(world: GameWorld, clubId: string, leagueId: string, from: string, to: string): number {
  return world.fixtures.filter((f) => f.result && f.competitionId === leagueId && f.date >= from && f.date < to && (f.homeId === clubId || f.awayId === clubId)).length;
}

/** The board's settings for this manager: the save's difficulty for the user, Normal for everyone else. */
function boardLevel(world: GameWorld, m: Manager) {
  return m.user ? difficultyOf(world).board : DIFFICULTY.normal.board;
}

/**
 * What buys a manager time with his board, or uses it up (the reasons speak to the user).
 * - The situation: taking over mid-season (the first games judge the rebuild), and a first
 *   season in charge (not on Hard). A manager who was already there gets neither.
 * - Credit: last season against its target (a season on target wipes the slate), trophies, over
 *   two years in the job, his name against the club's. Hard counts good credit for less.
 * `finish`: where he finished or stands now, for progress on last season.
 */
export function boardLeeway(world: GameWorld, club: Club, m: Manager, date: string, finish?: { pos: number; n: number }): Leeway {
  const t = BOARD_TUNING;
  const level = boardLevel(world, m);
  const reasons: string[] = [];
  const tones: Record<string, NoteTone> = {};
  const say = (text: string, tone: NoteTone) => { reasons.push(text); tones[text] = tone; };

  let grace = 1;
  const from = seasonFrom(world);
  const firstSeason = !!m.since && m.since >= from;
  if (firstSeason) {
    const before = leagueGamesBetween(world, club.id, club.leagueId, from, m.since!);
    const own = leagueGamesSince(world, club.id, club.leagueId, m.since!);
    if (before > 0 && own < t.rebuildGames) {
      grace *= t.rebuild;
      say(`You took over mid-season: for your first ${t.rebuildGames} league games the board judges the rebuild, not the results (${own} so far).`, "pos");
    }
    if (level.firstSeason) {
      grace *= t.firstSeason;
      say("Your first season in charge: the board is giving you time to build.", "pos");
    }
  }

  let good = 1;
  let bad = 1;
  const past = (m.seasons ?? []).filter((x) => x.clubId === club.id && (!m.since || seasonStartYear(x.season) >= seasonYearOf(m.since))).reverse();
  const last = past[0];
  if (last) {
    let misses = 0;
    while (misses < past.length && past[misses].pos > past[misses].expected) misses++;
    if (misses >= 2) {
      bad *= t.twoMissed;
      say(`${misses} seasons in a row short of the board's target: its patience is running out.`, "neg");
    } else if (misses === 1) {
      bad *= t.lastMissed;
      say(`Last season fell short of the target (${ordinal(last.pos)} against ${ordinal(last.expected)}): the board's patience is shorter.`, "neg");
    } else if (last.pos < last.expected) {
      good *= t.lastBeat;
      say(`Last season beat the target (${ordinal(last.pos)} against ${ordinal(last.expected)}): that has earned you time.`, "pos");
    }
  }

  const won: string[] = [];
  for (const h of world.history.slice(-2)) {
    if (m.since && `${seasonStartYear(h.season) + 1}-06-30` < m.since) continue;
    for (const [lid, cid] of Object.entries(h.champions)) if (cid === club.id) won.push(world.leagues.find((l) => l.id === lid)?.name ?? "the league");
    for (const [cid, winner] of Object.entries(h.cups ?? {})) if (winner === club.id) won.push((world.competitions ?? []).find((c) => c.id === cid)?.name ?? "a cup");
  }
  if (won.length) {
    good *= Math.max(t.trophyMin, Math.pow(t.trophy, won.length));
    say(`You won ${won.join(" and ")} recently: that buys a lot of goodwill.`, "pos");
  }

  if (m.since && daysBetween(m.since, date) >= 730) {
    good *= t.established;
    say("Over two years in the job: the board trusts what you are building.", "pos");
  }

  const rep = m.reputation - club.reputation;
  const byName = Math.min(t.repMax, Math.max(t.repMin, Math.exp(-rep / t.repScale)));
  if (byName < 1) good *= byName;
  else bad *= byName;
  if (rep >= 10) say("Your name is bigger than the club's: the board is slow to doubt you.", "pos");
  else if (rep <= -10) say("You are less established than this club is used to: the board will want early signs.", "neg");

  const credit = Math.pow(good, level.credit) * bad;
  let summer = credit * (firstSeason && level.firstSeason ? t.firstSeason : 1);
  if (finish && last && last.n === finish.n && finish.pos < last.pos) {
    summer *= t.improved;
    say(`Higher than last season (${ordinal(last.pos)} then, ${ordinal(finish.pos)} now): the board sees progress.`, "pos");
  }
  return { weekly: grace * credit, summer, reasons, tones };
}

/** Each club's squad rank in a league (1 = strongest), as the board sees it. */
export function squadRanks(world: GameWorld, league: { clubIds: string[] }): Map<string, number> {
  const ids = new Set(league.clubIds);
  const ratings = new Map<string, number[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired || !ids.has(p.clubId)) continue;
    (ratings.get(p.clubId) ?? ratings.set(p.clubId, []).get(p.clubId)!).push(overall(p));
  }
  const strength = new Map(league.clubIds.map((id) => [id, squadStrength(ratings.get(id) ?? [])]));
  const sorted = [...league.clubIds].sort((a, b) => strength.get(b)! - strength.get(a)!);
  return new Map(sorted.map((id, i) => [id, i + 1]));
}

/** The user's current run this season: his league games, and how far and how long his points
 *  have fallen from their best against par (the points the squad should take from those games). */
export interface Slump {
  /** His league games this season. */
  games: number;
  /** Games since his results were last at their best against par. */
  length: number;
  /** Points short of par since then. */
  depth: number;
  points: number;
  /** The points a squad of its rank takes from these games (before following form). */
  par: number;
  /** Lower-division sides that knocked the club out of the national cup during the current run. */
  upsets: string[];
  /** Rivals who beat the club in the league during the current run. */
  derbies: string[];
}

/** National cup ties this season the club lost to a side from a lower division: when, and to whom. */
export function cupUpsets(world: GameWorld, club: Club, from: string): { date: string; byId: string }[] {
  const tier = (id: string) => world.leagues.find((l) => l.id === world.clubs[id]?.leagueId)?.tier ?? 99;
  const ours = tier(club.id);
  const out: { date: string; byId: string }[] = [];
  for (const comp of world.competitions ?? []) {
    if (comp.kind !== "cup" || comp.season !== world.meta.season) continue;
    for (const round of comp.rounds) {
      for (const tie of round.ties) {
        if (!tie.winnerId || tie.winnerId === club.id || (tie.aId !== club.id && tie.bId !== club.id)) continue;
        if (tier(tie.winnerId) <= ours) continue;
        const legs = world.fixtures.filter((f) => tie.legs.includes(f.id));
        const date = legs.reduce((d, f) => (f.date > d ? f.date : d), round.dates[round.dates.length - 1] ?? "");
        if (date >= from) out.push({ date, byId: tie.winnerId });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function clubSlump(world: GameWorld, club: Club, since: string, ranks?: Map<string, number>): Slump {
  const t = BOARD_TUNING;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const empty = { games: 0, length: 0, depth: 0, points: 0, par: 0, upsets: [], derbies: [] };
  if (!league) return empty;
  const n = league.clubIds.length;
  const rank = ranks ?? squadRanks(world, league);
  const average = (EXPECT_TUNING.topPpg + EXPECT_TUNING.bottomPpg) / 2;
  const from = since > seasonFrom(world) ? since : seasonFrom(world);
  const ours = expectedPpg(rank.get(club.id) ?? n / 2, n);
  let games = 0, points = 0, par = 0, run = 0, best = 0, bestAt = 0;
  // Cup upsets count against the run on the day they happen, between league games.
  const upsets = cupUpsets(world, club, from);
  const inRun: { games: number; byId: string }[] = [];
  const derbies: { games: number; byId: string }[] = [];
  let u = 0;
  const upsetsBefore = (date: string) => {
    for (; u < upsets.length && upsets[u].date < date; u++) {
      run -= t.cupUpset;
      inRun.push({ games, byId: upsets[u].byId });
    }
  };
  for (const f of world.fixtures) {
    if (!f.result || f.competitionId !== club.leagueId || f.date < from || (f.homeId !== club.id && f.awayId !== club.id)) continue;
    upsetsBefore(f.date);
    const home = f.homeId === club.id;
    const us = home ? f.result.homeGoals : f.result.awayGoals;
    const them = home ? f.result.awayGoals : f.result.homeGoals;
    const pts = us > them ? 3 : us === them ? 1 : 0;
    const opp = expectedPpg(rank.get(home ? f.awayId : f.homeId) ?? n / 2, n);
    const e = ours + (home ? t.home : -t.home) + t.opponent * (average - opp);
    const form = games ? (games / (games + t.adapt)) * (points - par) / games : 0;
    const today = Math.min(2.9, Math.max(0.1, e + form));
    games++;
    points += pts;
    par += e;
    run += pts - today;
    // The fans don't forget a defeat by the rivals.
    const oppId = home ? f.awayId : f.homeId;
    const rivals = pts === 0 ? rivalryTier(club.id, oppId) : null;
    if (rivals) {
      run -= t.derbyLoss[rivals];
      derbies.push({ games, byId: oppId });
    }
    if (run >= best) { best = run; bestAt = games; }
  }
  upsetsBefore(world.meta.date + "~");
  // The run starts after the league game at its best: an upset since then is part of it.
  const names = inRun.filter((x) => x.games >= bestAt).map((x) => world.clubs[x.byId]?.name ?? "a lower-division side");
  const lostTo = derbies.filter((x) => x.games > bestAt).map((x) => world.clubs[x.byId]?.name ?? "the rivals");
  return { games, length: games - bestAt, depth: best - run, points, par, upsets: names, derbies: lostTo };
}

/** Is the club still on course for its target: its points, plus what its squad usually takes
 *  from the games left, against every other club's the same way? */
function onCourse(world: GameWorld, club: Club, ranks: Map<string, number>): boolean {
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const target = club.board?.expected;
  if (!league || !target) return true;
  const n = league.clubIds.length;
  const games = seasonGames(league);
  const table = new Map(tableFor(world, league.id).map((r) => [r.clubId, r]));
  const projected = league.clubIds
    .map((id) => {
      const r = table.get(id);
      return { id, pts: (r?.points ?? 0) + Math.max(0, games - (r?.played ?? 0)) * projectedPpg(ranks.get(id) ?? n, n, r?.played ?? 0, r?.points ?? 0) };
    })
    .sort((a, b) => b.pts - a.pts);
  return projected.findIndex((x) => x.id === club.id) + 1 <= target;
}

export interface BoardRisk {
  /** Chance of the sack per league game right now (0 before the board judges him). */
  hazard: number;
  slump: Slump;
  onCourse: boolean;
  leeway: Leeway;
  /** He has played enough league games this season for the board to judge him. */
  judged: boolean;
  room?: DressingRoom;
}

/**
 * A manager's chance of the sack per league game, the user's and every other club's alike:
 * nothing until a bad run has lasted the difficulty's minimum (Normal for the game's own
 * managers) and is 3 points or more short of par, then more the deeper it goes; times the
 * league's and the club's patience, his leeway and the difficulty; nothing while the club is
 * still on course for its target.
 * `ranks`: the league's squad ranks, when the caller has them. `quick`: skip the rest when there
 * is no bad run (the weekly review of every club); the leeway then has no reasons.
 */
export function boardRisk(
  world: GameWorld, club: Club, m: Manager, date: string, finish?: { pos: number; n: number },
  opts: { ranks?: Map<string, number>; quick?: boolean } = {},
): BoardRisk {
  const t = BOARD_TUNING;
  const level = boardLevel(world, m);
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const ranks = opts.ranks ?? (league ? squadRanks(world, league) : new Map<string, number>());
  const slump = clubSlump(world, club, m.since ?? seasonFrom(world), ranks);
  const judged = slump.games >= MANAGER_TUNING.minPlayed;
  let hazard = slump.length >= level.minSlump && slump.depth >= t.mild ? Math.min(t.max, t.base + (slump.depth - t.mild) * t.perPoint) : 0;
  if (opts.quick && (!judged || hazard === 0)) return { hazard: 0, slump, onCourse: true, leeway: { weekly: 1, summer: 1, reasons: [], tones: {} }, judged };
  const course = onCourse(world, club, ranks);
  const leeway = boardLeeway(world, club, m, date, finish);
  if (slump.length > t.longRun) hazard *= t.longRunFactor;
  const patience = Math.min(t.patienceMax, Math.max(t.patienceMin, club.board?.patience ?? 1));
  const speed = m.user ? t.leagueSpeed[club.leagueId] ?? 1 : leagueChanges(club.leagueId);
  const room = dressingRoom(world, club);
  hazard *= level.hazard * speed * patience * leeway.weekly * room.factor * fanBoardFactor(club) * (course ? level.onCourse : 1) * (m.user ? 1 : t.aiScale);
  return { hazard: judged ? Math.min(t.cap, hazard) : 0, slump, onCourse: course, leeway, judged, room };
}

export interface DressingRoom {
  /** First-team players unsettled or asking to leave. */
  unhappy: string[];
  /** The chance of the sack in a bad run, times this. */
  factor: number;
  label: "settled" | "unrest" | "split";
}

/** How the board reads the dressing room: first-team players (the best 16 fit or not) who are
 *  unsettled or have asked to leave. */
export function dressingRoom(world: GameWorld, club: Club): DressingRoom {
  const t = BOARD_TUNING;
  const squad = Object.values(world.players).filter((p) => p.clubId === club.id && !p.retired && !p.loanFrom)
    .sort((a, b) => overall(b) - overall(a)).slice(0, 16);
  const unhappy = squad.filter((p) => p.transferStatus === "unsettled" || p.transferStatus === "requested").map((p) => p.name);
  const label = unhappy.length >= t.splitFrom ? "split" : unhappy.length >= t.unrestFrom ? "unrest" : "settled";
  return { unhappy, factor: label === "split" ? t.split : label === "unrest" ? t.unrest : 1, label };
}

/** Managers a club has sacked this season. */
function sackedThisSeason(world: GameWorld, clubId: string): number {
  return (world.managerMoves ?? []).filter((x) => x.clubId === clubId && x.season === world.meta.season && x.how === "sacked").length;
}

/** Each league's squad ranks, for reviewing every club at once. */
export function leagueRanks(world: GameWorld, league: { clubIds: string[] }): Map<string, number> {
  return squadRanks(world, league);
}

/** The year the season a date falls in started (seasons turn over on 1 July). */
function seasonYearOf(date: string): number {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) >= 7 ? y : y - 1;
}

/** Runs every day: Monday reviews during the season, and caretakers handing over. */
export function boardDay(world: GameWorld, date: string): void {
  if (!world.managers) return;
  for (const club of Object.values(world.clubs)) {
    // The user's old club waits while he chooses his next job.
    if (club.vacancy && date >= club.vacancy.fillOn && !(world.meta.sacked && club.id === world.meta.userClubId)) appoint(world, club, date);
  }
  refreshUserPull(world);
  if (weekday(date) !== 1) return;
  const user = world.meta.userClubId;
  // The user is only sacked after the board has warned him in an earlier week (watchBoard).
  const warned = world.boardWatch?.season === world.meta.season && world.boardWatch.level >= 1;
  for (const league of playedLeagues(world)) {
    const table = tableFor(world, league.id);
    const n = table.length;
    let ranks: Map<string, number> | null = null;
    table.forEach((row, i) => {
      const club = world.clubs[row.clubId];
      if (!club || !club.managerId || row.played < MANAGER_TUNING.minPlayed) return;
      if (row.played >= gamesIn(world, league.id, n)) return;
      if (club.id === user && (!userSackable(world) || !warned)) return;
      const m = managerOf(world, club.id);
      if (!m) return;
      // Every board the same way: the chance per league game in a bad run, for each league game
      // this week (each manager judged from his fifth league game in charge).
      const games = leagueGamesBetween(world, club.id, league.id, addDays(date, -7), date);
      if (!games) return;
      ranks ??= squadRanks(world, league);
      const br = boardRisk(world, club, m, date, undefined, { ranks, quick: club.id !== user });
      // A board that has already changed manager twice this season mostly sticks with the third.
      const third = club.id !== user && sackedThisSeason(world, club.id) >= 2 ? MANAGER_TUNING.thirdChange : 1;
      const risk = 1 - Math.pow(1 - br.hazard * third, games);
      if (next(createRng(hashSeed(world.meta.seed, "sack", club.id, date))) >= risk) return;
      if (club.id === user) sackUser(world, date, i + 1, false);
      else sack(world, club, date, i + 1, false);
    });
  }
  if (!world.meta.sacked) watchBoard(world, date);
}

/** The end-of-season verdict, before the summer: missed targets and relegations cost jobs. */
export function boardSummer(world: GameWorld, finalTables: Record<string, { clubId: string }[]>, relegated: Set<string>): void {
  if (!world.managers) return;
  const t = MANAGER_TUNING;
  const date = world.meta.date;
  for (const league of playedLeagues(world)) {
    const table = finalTables[league.id] ?? [];
    const n = table.length;
    table.forEach((row, i) => {
      const club = world.clubs[row.clubId];
      if (!club || !club.managerId) return;
      const mine = club.id === world.meta.userClubId;
      if (mine && !userSackable(world)) return;
      const m = managerOf(world, club.id)!;
      const gap = (i + 1 - (club.board?.expected || i + 1)) / n;
      let p = relegated.has(club.id) ? t.relegated : t.summerBase * Math.exp(t.summerGap * gap);
      if (m.since && daysBetween(m.since, date) < 120) p *= 0.3;
      p *= (club.board?.patience ?? 1) * summerSpeed(league.id) * fanBoardFactor(club);
      if (!mine) p *= boardLeeway(world, club, m, date, { pos: i + 1, n }).summer;
      if (mine) {
        // On or above the target, the user's job is safe.
        if (i + 1 <= (club.board?.expected || n)) {
          keptOn(world, i + 1, n);
          return;
        }
        p *= boardLeeway(world, club, m, date, { pos: i + 1, n }).summer;
        // The user was told how the board saw his season (watchBoard): a small chance is no
        // chance, at any difficulty; above it, the difficulty counts.
        if (p < BOARD_TUNING.summerFloor) {
          keptOn(world, i + 1, n);
          return;
        }
        p *= difficultyOf(world).board.summer;
      }
      if (next(createRng(hashSeed(world.meta.seed, "summer-sack", club.id, world.meta.season))) >= Math.min(0.9, p)) {
        if (mine) keptOn(world, i + 1, n);
        return;
      }
      if (mine) sackUser(world, date, i + 1, true);
      else sack(world, club, date, i + 1, true);
    });
  }
}

export function sack(world: GameWorld, club: Club, date: string, position: number | undefined, summer: boolean): void {
  const m = managerOf(world, club.id);
  if (!m) return;
  const payoff = contractLeft(m, date);
  payCompensation(club, null, payoff);
  delete m.contract;
  closeSpell(m, club.id, date, "sacked");
  m.clubId = null;
  m.since = null;
  m.freeSince = date;
  m.reputation = Math.max(15, m.reputation - 3);
  club.managerId = null;
  club.managerName = null;
  const rng = createRng(hashSeed(world.meta.seed, "vacancy", club.id, date));
  club.vacancy = { since: date, fillOn: vacancyFill(rng, date, summer) };
  logMove(world, { date, season: world.meta.season, clubId: club.id, outId: m.id, inId: null, how: "sacked", position });
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const spell = m.career[m.career.length - 1];
  const games = spell?.p ?? 0;
  postNews(world, {
    date,
    category: "club",
    headline: `${club.shortName} sack ${m.name}`,
    body: (summer || position === undefined
      ? `${club.name} have parted company with ${m.name} after the season. A caretaker takes charge until a successor is found.`
      : `${club.name} have sacked ${m.name}${games ? ` after ${games} matches in charge` : ""}, with the club ${ordinal(position)} in ${league?.name ?? "the league"}. A caretaker takes charge.`)
      + (payoff >= 100_000 ? ` Paying off the rest of his contract costs the club ${eur(payoff)}.` : ""),
    clubIds: [club.id],
    playerIds: [],
    importance: newsWeight(world, club),
  });
}

function newsWeight(world: GameWorld, club: Club): 1 | 2 | 3 {
  const userLeague = world.clubs[world.meta.userClubId]?.leagueId;
  return club.leagueId === userLeague || club.reputation >= 80 ? 2 : 1;
}

export function closeSpell(m: Manager, clubId: string, date: string, left: ManagerSpell["left"]): void {
  const spell = [...m.career].reverse().find((s) => s.clubId === clubId && !s.to);
  if (spell) {
    spell.to = date;
    spell.left = left;
  }
}

/** What a club with this revenue pays a manager of this reputation in a year. */
export function managerWage(club: Club, reputation: number): number {
  const t = MANAGER_TUNING;
  const revenue = Math.max(5_000_000, club.finances.revenueBase ?? 50_000_000);
  const wage = t.wageAt100M * Math.pow(revenue / 100_000_000, t.wagePower) * (0.6 + 0.8 * reputation / 100);
  return Math.max(t.minWage, Math.round(wage / 50_000) * 50_000);
}

/** The last day of a contract signed on `date` for this many seasons (from May, a signing is for next season). */
export function contractEnd(date: string, years: number): string {
  const y = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 5 ? y : y - 1;
  return `${start + years}-06-30`;
}

/** A new contract at `club`. */
export function signContract(m: Manager, club: Club, date: string, years: number): void {
  m.contract = { until: contractEnd(date, years), wage: Math.max(managerWage(club, m.reputation), m.contract?.wage ?? 0) };
}

/** What is left of his contract on `date`, in euros. */
export function contractLeft(m: Manager, date: string): number {
  if (!m.contract || m.contract.until <= date) return 0;
  return Math.round((m.contract.wage * daysBetween(date, m.contract.until)) / 365);
}

/** What a club pays to take him from his club now. */
export function poachFee(m: Manager, date: string): number {
  if (!m.contract) return 0;
  return Math.round(Math.max(MANAGER_TUNING.poachTimes * contractLeft(m, date), m.contract.wage / 2) / 50_000) * 50_000;
}

/** Can the club afford this payment: half its cash, plus a twentieth of a year's revenue. */
function affords(club: Club, amount: number): boolean {
  return amount <= Math.max(0, club.finances.balance) * 0.5 + 0.05 * (club.finances.revenueBase ?? 0);
}

/** Contracts for every employed manager who has none (new games and older saves): real ones
 *  get one to three more seasons, one signed this season two or three. */
export function ensureManagerContracts(world: GameWorld): void {
  for (const m of Object.values(world.managers ?? {})) {
    const club = m.clubId ? world.clubs[m.clubId] : null;
    if (!club || m.contract) continue;
    const rng = createRng(hashSeed(world.meta.seed, "contract", m.id));
    const recent = !m.since || daysBetween(m.since, world.meta.date) < 200;
    signContract(m, club, world.meta.date, recent ? int(rng, 2, 3) : int(rng, 1, 3));
  }
}

function eur(v: number): string {
  return v >= 1_000_000 ? `€${(v / 1_000_000).toFixed(1)}M` : `€${Math.round(v / 1000)}K`;
}

export function logMove(world: GameWorld, move: ManagerMove): void {
  const log = (world.managerMoves ??= []);
  log.push(move);
  if (log.length > 400) log.splice(0, log.length - 400);
}

/** Does this manager want this job, and does the club want him? */
export function suits(m: Manager, club: Club, date: string): boolean {
  const t = MANAGER_TUNING;
  const months = m.freeSince ? daysBetween(m.freeSince, date) / 30 : 0;
  const clubWants = m.reputation >= club.reputation - t.clubReach;
  const heWants = club.reputation >= m.reputation - t.managerReach - Math.min(15, months * t.reachPerMonth);
  return clubWants && heWants;
}

/** How much a club wants a manager, before the luck of the interviews: ability, name, and
 *  knowing the country. `ability` stands in for his when given (the user's track record). */
export function candidateBase(world: GameWorld, m: Manager, club: Club, ability = m.ability): number {
  const familiar = m.nationality === club.country || m.career.some((s) => s.clubId && world.clubs[s.clubId]?.country === club.country);
  return 0.7 * ability + 0.3 * m.reputation + (familiar ? 3 : 0);
}

function candidateScore(world: GameWorld, m: Manager, club: Club, rng: Rng): number {
  return candidateBase(world, m, club) + normal(rng, 0, 3);
}

/** Fills a vacancy: the best free agent who suits, or a manager poached from a smaller club. */
export function appoint(world: GameWorld, club: Club, date: string): Manager {
  const t = MANAGER_TUNING;
  const rng = createRng(hashSeed(world.meta.seed, "appoint", club.id, date));
  const summer = !world.fixtures.some((f) => f.result) || world.fixtures.every((f) => f.result);
  const poaching = summer || next(rng) < t.poachMidSeason;
  // A club doesn't take back a manager it sacked in the last two years.
  const sackedHere = (m: Manager) => m.career.some((s) => s.clubId === club.id && s.left === "sacked" && s.to && daysBetween(s.to, date) < 730);
  const pool = Object.values(world.managers ?? {}).filter((m) => !m.retired && !m.user && m.clubId !== club.id && !sackedHere(m) && suits(m, club, date)
    && (!m.clubId || (poaching && m.clubId !== world.meta.userClubId && world.clubs[m.clubId] && world.clubs[m.clubId].reputation + t.poachGap <= club.reputation
      && affords(club, poachFee(m, date)))));
  const ranked = pool.map((m) => ({ m, score: candidateScore(world, m, club, rng) - (m.clubId ? 2 : 0) })).sort((a, b) => b.score - a.score);
  const m = ranked[0]?.m ?? (() => {
    const g = generateManager(world, rng, club.country, club.reputation);
    world.managers![g.id] = g;
    return g;
  })();
  const from = m.clubId ? world.clubs[m.clubId] : null;
  const fee = from ? poachFee(m, date) : 0;
  if (from) {
    payCompensation(club, from, fee);
    closeSpell(m, from.id, date, "poached");
    from.managerId = null;
    from.managerName = null;
    from.vacancy = { since: date, fillOn: vacancyFill(rng, date, summer) };
    logMove(world, { date, season: world.meta.season, clubId: from.id, outId: m.id, inId: null, how: "poached" });
  }
  m.clubId = club.id;
  m.since = date;
  m.freeSince = null;
  m.career.push({ clubId: club.id, club: club.name, from: date, to: null });
  delete m.contract;
  signContract(m, club, date, int(rng, ...t.contractYears));
  // No games to measure him from (out of these leagues lately): his side plays the club's own way.
  const own = DATA?.clubStyles?.[club.id];
  if (!m.style.known && own) m.style = structuredClone(own);
  club.managerId = m.id;
  club.managerName = m.name;
  delete club.vacancy;
  applyManagerTactics(world, club);
  logMove(world, { date, season: world.meta.season, clubId: club.id, outId: null, inId: m.id, how: "appointed" });
  postNews(world, {
    date,
    category: "club",
    headline: from ? `${club.shortName} appoint ${m.name} from ${from.shortName}` : `${club.shortName} appoint ${m.name}`,
    body: `${m.name} is the new manager of ${club.name}${from ? `, leaving ${from.name}` : ""}, on a contract until ${m.contract!.until.slice(0, 4)}.`
      + `${fee >= 100_000 ? ` ${club.shortName} pay ${from!.shortName} ${eur(fee)} in compensation.` : ""} ${styleLine(m)}`,
    clubIds: from ? [club.id, from.id] : [club.id],
    playerIds: [],
    importance: newsWeight(world, club),
  });
  return m;
}

/** "Plays 4-3-3 with a high press; trusts young players." */
export function styleLine(m: Manager): string {
  const s = m.style;
  const bits: string[] = [];
  if (s.pressing >= 0.65) bits.push("a high press");
  else if (s.pressing <= 0.3) bits.push("a deep block");
  if (s.possession >= 0.65) bits.push("plenty of the ball");
  if (s.directness >= 0.65) bits.push("direct attacks");
  const youth = s.youth >= 0.7 ? " He trusts young players." : s.youth <= 0.3 ? " He prefers experience." : "";
  return `He plays ${s.formation}${bits.length ? ` with ${bits.join(" and ")}` : ""}.${youth}`;
}

/** Results for both managers' records. */
export function recordManagerResult(world: GameWorld, f: Fixture): void {
  if (!world.managers || !f.result) return;
  for (const side of ["home", "away"] as const) {
    const clubId = side === "home" ? f.homeId : f.awayId;
    const m = managerOf(world, clubId);
    if (!m) continue;
    const spell = [...m.career].reverse().find((s) => s.clubId === clubId && !s.to);
    if (!spell) continue;
    const us = side === "home" ? f.result.homeGoals : f.result.awayGoals;
    const them = side === "home" ? f.result.awayGoals : f.result.homeGoals;
    spell.p = (spell.p ?? 0) + 1;
    if (us > them) spell.w = (spell.w ?? 0) + 1;
    else if (us === them) spell.d = (spell.d ?? 0) + 1;
    else spell.l = (spell.l ?? 0) + 1;
  }
}

/** Summer: reputations follow results, old managers retire, the pool is topped up. */
export function managersSummer(world: GameWorld, finalTables: Record<string, { clubId: string }[]>, scope?: (clubId: string) => boolean): void {
  if (!world.managers) return;
  const t = MANAGER_TUNING;
  const date = world.meta.date;
  const rng = createRng(hashSeed(world.meta.seed, "managers-summer", world.meta.season));
  const posOf = new Map<string, { pos: number; n: number }>();
  for (const table of Object.values(finalTables)) table.forEach((r, i) => posOf.set(r.clubId, { pos: i + 1, n: table.length }));
  for (const m of Object.values(world.managers)) {
    if (m.retired) continue;
    const club = m.clubId ? world.clubs[m.clubId] : null;
    // Out of scope: another league's season (Norway's ends in December). Free agents are asked as club "".
    if (scope && !scope(club?.id ?? "")) continue;
    if (club) {
      const at = posOf.get(club.id);
      const gap = at && club.board?.expected ? (club.board.expected - at.pos) / at.n : 0;
      if (at && club.board?.expected) {
        (m.seasons ??= []).push({ season: world.meta.season, clubId: club.id, pos: at.pos, expected: club.board.expected, n: at.n });
        if (m.seasons.length > 6) m.seasons.shift();
      }
      const target = club.reputation + 20 * gap;
      m.reputation = Math.round(Math.max(15, Math.min(99, m.reputation + 0.3 * (target - m.reputation))));
    } else {
      m.reputation = Math.max(15, m.reputation - 1);
    }
    const age = m.birthDate ? ageOn(m.birthDate, date) : 50;
    if (age < 45) m.ability = Math.min(95, m.ability + 0.5);
    if (age > 65) m.ability = Math.max(30, m.ability - 0.5);
    if (m.user) continue;
    const tooOld = age >= t.retireFrom && next(rng) < (age - t.retireFrom + 1) * t.retirePerYear;
    const forgotten = !m.clubId && m.freeSince && daysBetween(m.freeSince, date) > 365 * t.freeYears;
    if (tooOld || forgotten) {
      if (club) {
        closeSpell(m, club.id, date, "retired");
        club.managerId = null;
        club.managerName = null;
        club.vacancy = { since: date, fillOn: vacancyFill(rng, date, true) };
        logMove(world, { date, season: world.meta.season, clubId: club.id, outId: m.id, inId: null, how: "retired" });
      }
      m.retired = world.meta.season;
      m.clubId = null;
    }
  }
  topUpPool(world, rng);
}

/** Adds seasons to a contract, at a wage that is never lower. */
function extendContract(m: Manager, club: Club, years: number): void {
  const old = m.contract!;
  m.contract = { until: `${Number(old.until.slice(0, 4)) + years}-06-30`, wage: Math.max(managerWage(club, m.reputation), old.wage) };
}

/**
 * Contracts after the boards' verdicts (boardSummer) and the summer's reputations: one running out
 * this summer is renewed for two seasons unless the club finished well below target, and then he
 * leaves; one with a season left is extended by two when the club beat its target. The user's
 * board does the same with him (always renewing when sackings are off).
 */
export function contractsSummer(world: GameWorld, finalTables: Record<string, { clubId: string }[]>, scope?: (clubId: string) => boolean): void {
  if (!world.managers) return;
  const t = MANAGER_TUNING;
  const date = world.meta.date;
  const rng = createRng(hashSeed(world.meta.seed, "contracts", world.meta.season));
  const posOf = new Map<string, { pos: number; n: number }>();
  for (const table of Object.values(finalTables)) table.forEach((r, i) => posOf.set(r.clubId, { pos: i + 1, n: table.length }));
  for (const m of Object.values(world.managers)) {
    const club = m.clubId ? world.clubs[m.clubId] : null;
    if (!club || m.retired) continue;
    if (scope && !scope(club.id)) continue;
    if (!m.contract) signContract(m, club, date, 1);
    const at = posOf.get(club.id);
    const gap = at && club.board?.expected ? (club.board.expected - at.pos) / at.n : 0;
    const mine = !!m.user && club.id === world.meta.userClubId;
    const news = (headline: string, body: string) => postNews(world, { date, category: mine ? "board" : "club", headline, body, clubIds: [club.id], playerIds: [], importance: mine ? 3 : newsWeight(world, club) });
    if (m.contract!.until <= addDays(date, 60)) {
      const line = mine && at ? t.renewBelow / Math.max(0.4, boardLeeway(world, club, m, date, at).summer * difficultyOf(world).board.summer) : t.renewBelow;
      if ((mine && !world.meta.sackable) || gap >= -line) {
        extendContract(m, club, 2);
        if (mine) news(`${club.shortName} renew your contract`, `The board has given you a new contract until June ${m.contract!.until.slice(0, 4)}, worth ${eur(m.contract!.wage)} a year.`);
      } else if (mine) {
        sackUser(world, date, at?.pos, true, true);
      } else {
        closeSpell(m, club.id, date, "contract");
        m.clubId = null;
        m.since = null;
        m.freeSince = date;
        delete m.contract;
        club.managerId = null;
        club.managerName = null;
        club.vacancy = { since: date, fillOn: vacancyFill(rng, date, true) };
        logMove(world, { date, season: world.meta.season, clubId: club.id, outId: m.id, inId: null, how: "contract", position: at?.pos });
        news(`${m.name} leaves ${club.shortName}`, `${club.name} won't renew ${m.name}'s contract after finishing ${ordinal(at?.pos ?? 0)}, below the board's target. He leaves when it runs out this summer.`);
      }
    } else if (m.contract!.until <= addDays(date, 400) && gap >= t.extendAbove) {
      extendContract(m, club, 2);
      if (mine) news(`${club.shortName} extend your contract`, `After finishing above the board's target, you've been given two more years: your contract now runs to June ${m.contract!.until.slice(0, 4)}, worth ${eur(m.contract!.wage)} a year.`);
    }
  }
}

/** Free agents, best first. */
export function freeAgents(world: GameWorld): Manager[] {
  return Object.values(world.managers ?? {}).filter((m) => !m.clubId && !m.retired && !m.user).sort((a, b) => b.reputation - a.reputation);
}

// ---------------------------------------------------------------------------
// The user's own manager
// ---------------------------------------------------------------------------

export const USER_MANAGER_ID = "m-you";

/** The user's own manager, if he made one (older saves and quick starts have none). */
export function userManager(world: GameWorld): Manager | null {
  const id = world.meta.userManagerId;
  return id ? world.managers?.[id] ?? null : null;
}

/** Puts the user's own manager in charge of his club at the start of a game: one he made up,
 *  or the club's real manager (taken out of the free-agent pool initManagers put him in). */
export function createUserManager(world: GameWorld, input: UserManagerInput): Manager {
  const t = MANAGER_TUNING;
  const club = world.clubs[world.meta.userClubId];
  const date = world.meta.date;
  club.tactics = { ...club.tactics, formation: input.formation, pressing: input.pressing, tempo: input.tempo };
  const real = input.realId ? world.managers?.[input.realId] : undefined;
  if (real) delete world.managers![real.id];
  const open = real && [...real.career].reverse().find((s) => s.clubId === club.id && !s.to);
  const m: Manager = real
    ? {
        id: USER_MANAGER_ID, name: real.name, birthDate: real.birthDate, nationality: real.nationality,
        real: true, user: true, ability: real.ability, reputation: real.reputation,
        style: styleFromTactics(club.tactics), clubId: club.id,
        since: open?.from && open.from <= date ? open.from : date,
        career: open ? real.career : [...real.career, { clubId: club.id, club: club.name, from: date, to: null }],
        ...(real.playerId ? { playerId: real.playerId } : {}),
      }
    : {
        id: USER_MANAGER_ID, name: input.name.trim() || "You", birthDate: input.birthDate || null, nationality: input.nationality,
        real: false, user: true, ability: t.abilityMean, reputation: t.background[input.background] ?? t.background.coach,
        style: styleFromTactics(club.tactics), clubId: club.id, since: date,
        career: [{ clubId: club.id, club: club.name, from: date, to: null }],
      };
  (world.managers ??= {})[m.id] = m;
  const rng = createRng(hashSeed(world.meta.seed, "contract", input.realId ?? m.id));
  signContract(m, club, date, real && daysBetween(m.since!, date) >= 200 ? int(rng, 1, 3) : int(rng, ...t.contractYears));
  club.managerId = m.id;
  club.managerName = m.name;
  world.meta.userManagerId = m.id;
  world.meta.sackable = input.sackable;
  world.meta.sacked = null;
  refreshUserPull(world);
  return m;
}

function userSackable(world: GameWorld): boolean {
  const m = userManager(world);
  return !!world.meta.sackable && !!m && m.clubId === world.meta.userClubId && !world.meta.sacked;
}

/** Players weigh the user's name against his club's: a famous manager draws them, an unknown less so. */
export function refreshUserPull(world: GameWorld): void {
  const m = userManager(world);
  const club = world.clubs[world.meta.userClubId];
  if (!club) return;
  if (!m || m.clubId !== club.id) {
    delete club.managerPull;
    return;
  }
  const t = MANAGER_TUNING;
  club.managerPull = Math.max(-t.pullCap, Math.min(t.pullCap, (m.reputation - club.reputation) * t.pullPerRep));
}

/** Where the user stands with his board: what it expects, how he's doing, and how safe he is. */
export interface BoardStanding {
  label: string;
  tone: "pos" | "warn" | "neg";
  /** This week's chance of the sack (0 before the board starts judging, or with sackings off). */
  risk: number;
  expected: number;
  /** League position now, of `n`; null before a game is played. */
  position: number | null;
  n: number;
  played: number;
  /** Last five league results, newest first (as the Form panel and the table show them). */
  form: ("W" | "D" | "L")[];
  /** 0 to 100: the board's confidence in him. */
  confidence: number;
  /** Why, in plain words. */
  reasons: string[];
  /** The same reasons by theme: the season (place, run, cups, derbies), your credit, the people
   *  (fans, dressing room), and the board itself (difficulty, its patience). */
  groups: { season: string[]; credit: string[]; people: string[]; board: string[] };
  /** Which way each reason points (good for him, against him, or a plain fact). */
  tones: Record<string, NoteTone>;
  /** If the season ended now: the chance the board lets him go in the summer. */
  summer: number;
  /** The board has started judging (enough league games). */
  judged: boolean;
  /** What the board judges him on, one line each, with how he is doing: the board page's checklist. */
  checks: BoardCheck[];
}

/** One thing the board judges: what it is now, what the board wants, and how it stands. */
export interface BoardCheck {
  key: "league" | "results" | "cups" | "derbies" | "fans" | "room";
  title: string;
  now: string;
  wants: string;
  /** Good for him, a worry, against him, or not judged yet. */
  status: "pos" | "warn" | "neg" | "info";
  verdict: string;
  detail: string;
}

/** The labels, by this week's risk. */
export const STANDING_LEVELS: { below: number; label: string; tone: BoardStanding["tone"] }[] = [
  { below: 0.01, label: "Secure", tone: "pos" },
  { below: 0.02, label: "Under pressure", tone: "warn" },
  { below: 0.035, label: "On thin ice", tone: "neg" },
  { below: Infinity, label: "Your job is on the line", tone: "neg" },
];

export function boardStanding(world: GameWorld): BoardStanding | null {
  const t = MANAGER_TUNING;
  const club = world.clubs[world.meta.userClubId];
  const m = userManager(world);
  if (!club || !m || m.clubId !== club.id || !club.board) return null;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const table = league ? tableFor(world, league.id) : [];
  const i = table.findIndex((r) => r.clubId === club.id);
  const n = table.length || 20;
  const played = i >= 0 ? table[i].played : 0;
  const expected = club.board.expected;
  const position = i >= 0 && played > 0 ? i + 1 : null;
  const form: ("W" | "D" | "L")[] = [];
  for (let k = world.fixtures.length - 1; k >= 0 && form.length < 5; k--) {
    const f = world.fixtures[k];
    if (!f.result || f.competitionId !== club.leagueId || (f.homeId !== club.id && f.awayId !== club.id)) continue;
    const us = f.homeId === club.id ? f.result.homeGoals : f.result.awayGoals;
    const them = f.homeId === club.id ? f.result.awayGoals : f.result.homeGoals;
    form.push(us > them ? "W" : us === them ? "D" : "L");
  }
  const br = boardRisk(world, club, m, world.meta.date, position ? { pos: position, n } : undefined);
  const { judged, slump, leeway } = br;
  const par = boardPar(club, played, n, gamesIn(world, club.leagueId, n));
  const setting = difficultyOf(world);
  const off = !world.meta.sackable;
  const risk = off ? 0 : br.hazard;
  // Confidence: 100 with no risk, about half "under pressure", a quarter "on the line".
  const confidence = off ? 100 : Math.round(100 / (1 + br.hazard / 0.0175));
  // Before the board starts judging, it reads him as on target.
  const at = judged && position ? position : expected || position || 1;
  const gap = (at - (expected || at)) / n;
  let summer = at > n - 3 && league?.relegation.length ? t.relegated : t.summerBase * Math.exp(t.summerGap * gap);
  if (m.since && daysBetween(m.since, world.meta.date) < 120) summer *= 0.3;
  summer *= (club.board.patience ?? 1) * summerSpeed(club.leagueId) * fanBoardFactor(club) * leeway.summer;
  summer = off || (judged && position && expected && position <= expected) ? 0
    : summer < BOARD_TUNING.summerFloor ? summer : Math.min(0.9, summer * setting.board.summer);

  const groups: BoardStanding["groups"] = { season: [], credit: [], people: [], board: [] };
  const tones: Record<string, NoteTone> = {};
  const note = (g: keyof BoardStanding["groups"], text: string, tone: NoteTone) => { groups[g].push(text); tones[text] = tone; };
  if (off) note("season", "Sackings are off in this save.", "info");
  if (!judged) note("season", `The board judges you from your ${ordinal(t.minPlayed)} league game in charge this season (${slump.games} so far).`, "info");
  const why = club.board.setAt && club.board.squadRank && club.board.squadRank !== expected
    ? `The target is ${ordinal(expected)}: the squad ranks ${ordinal(club.board.squadRank)} in the league, but the club was ${ordinal(club.board.setAt.pos)} after ${club.board.setAt.played} games when it was set.`
    : null;
  if (why) note("season", why, "info");
  if (!judged && club.board.setAt && expected < club.board.setAt.pos) note("season", `You took over with the club ${ordinal(club.board.setAt.pos)}: the board wants a climb towards ${ordinal(expected)} by the end of the season.`, "info");
  else if (position && expected) {
    const d = position - expected;
    if (par && par !== expected && judged) note("season", `${ordinal(position)}: the board expects to be around ${ordinal(par)} by now, on the way to ${ordinal(expected)}.`, "info");
    else note("season", d === 0 ? `${ordinal(position)}: on target.` : d > 0 ? `${ordinal(position)}: ${d} place${d > 1 ? "s" : ""} below the target of ${ordinal(expected)}.` : `${ordinal(position)}: ${-d} place${d < -1 ? "s" : ""} above the target of ${ordinal(expected)}.`, d > 0 ? "neg" : "pos");
  }
  if (position && league?.relegation.includes(position)) note("season", "In the relegation places: the board's biggest worry.", "neg");
  if (judged) {
    const short = Math.round(slump.depth);
    const badRun = slump.depth >= BOARD_TUNING.mild && slump.length >= 2;
    if (badRun) note("season", `A bad run: ${slump.length} league games, ${short} point${short === 1 ? "" : "s"} short of what this squad should take from them.${slump.length < setting.board.minSlump ? " The board won't act on it yet." : ""}`, "neg");
    if (slump.upsets.length) note("season", `Knocked out of the cup by ${slump.upsets.join(" and ")}, from a lower division: the board counts it as a bad result.`, "neg");
    if (slump.derbies.length) note("season", `Beaten by ${[...new Set(slump.derbies)].join(" and ")}: a derby defeat costs more than the points with the fans, and the board feels it.`, "neg");
    if (badRun && br.onCourse) note("season", "Still on course for the target: the board won't act on a bad run while the season adds up.", "pos");
    else if (!badRun && slump.points - slump.par >= 2) note("season", `Results are ahead of what this squad should take: ${slump.points} points against about ${Math.round(slump.par)}.`, "pos");
  }
  for (const r of leeway.reasons) note("credit", r, leeway.tones[r] ?? "info");
  const fans = club.fans?.label;
  if (fans === "Protesting") note("people", "The fans are protesting: the board is under pressure to act.", "neg");
  else if (fans === "Angry") note("people", "The fans are angry, and the board is listening.", "neg");
  else if (fans === "Euphoric") note("people", "The fans are euphoric: the board is enjoying it.", "pos");
  const room = br.room ?? dressingRoom(world, club);
  if (room.label !== "settled") {
    const who = room.unhappy.length <= 3 ? room.unhappy.join(", ") : `${room.unhappy.slice(0, 3).join(", ")} and ${room.unhappy.length - 3} more`;
    note("people", room.label === "split"
      ? `The dressing room is split: ${who} are unsettled or want to leave. A bad run will cost you sooner.`
      : `Unrest in the dressing room: ${who} are unsettled or want to leave. The board has noticed.`, "neg");
  }
  if (setting.label !== "Normal") note("board", `${setting.label} difficulty: the board is ${setting.board.hazard < 1 ? "more" : "less"} patient with you.`, setting.board.hazard < 1 ? "pos" : "neg");
  if ((club.board.patience ?? 1) > 1.2) note("board", "This board is quicker than most to change manager.", "neg");
  else if ((club.board.patience ?? 1) < 0.8) note("board", "This board is more patient than most.", "pos");
  const reasons = [...groups.season, ...groups.credit, ...groups.people, ...groups.board];
  const checks = boardChecks({ world, club, league, expected, position, n, par, judged, slump, onCourse: br.onCourse, room, minSlump: setting.board.minSlump, why });

  if (off) return { label: "Your job is safe (sackings off)", tone: "pos", risk: 0, expected, position, n, played, form, confidence: 100, reasons, groups, tones, summer: 0, judged, checks };
  const level = STANDING_LEVELS.find((x) => risk < x.below)!;
  return { label: level.label, tone: level.tone, risk, expected, position, n, played, form, confidence, reasons, groups, tones, summer, judged, checks };
}

/** The board's checklist: the same judgements as the notes, one line per thing it looks at. */
function boardChecks(a: {
  world: GameWorld; club: Club; league: { relegation: number[] } | undefined; expected: number; position: number | null; n: number;
  par: number | null | undefined; judged: boolean; slump: Slump; onCourse: boolean; room: ReturnType<typeof dressingRoom>; minSlump: number; why: string | null;
}): BoardCheck[] {
  const { club, league, expected, position, n, par, judged, slump } = a;
  const t = MANAGER_TUNING;
  const checks: BoardCheck[] = [];
  const wants = expected === 1 ? "Win the league" : `${ordinal(expected)} or higher`;
  const now = position ? `${ordinal(position)} of ${n}` : "No games yet";
  const base = { key: "league" as const, title: "League finish", now, wants };
  if (!position) checks.push({ ...base, status: "info", verdict: "Not started", detail: "The season hasn't started for you yet." });
  else if (!judged) checks.push({ ...base, status: "info", verdict: "Not judged yet", detail: `The board judges you from your ${ordinal(t.minPlayed)} league game in charge (${slump.games} so far).${a.why ? ` ${a.why}` : ""}` });
  else if (league?.relegation.includes(position)) checks.push({ ...base, status: "neg", verdict: "In the drop zone", detail: "In the relegation places: the board's biggest worry." });
  else if (position <= expected) checks.push({ ...base, status: "pos", verdict: "On target", detail: position < expected ? `${expected - position} place${expected - position > 1 ? "s" : ""} above the target.` : "Exactly where the board wants you." });
  else if (par && position <= par) checks.push({ ...base, status: "pos", verdict: "On course", detail: `The board expects about ${ordinal(par)} by now, on the way to ${ordinal(expected)}.` });
  else checks.push({ ...base, status: position - expected <= 2 ? "warn" : "neg", verdict: position - expected <= 2 ? "Just short" : "Behind", detail: `${position - expected} place${position - expected > 1 ? "s" : ""} below the target${par && par !== expected ? `; the board expects about ${ordinal(par)} by now` : ""}.` });

  const short = Math.round(slump.depth);
  const badRun = judged && slump.depth >= BOARD_TUNING.mild && slump.length >= 2;
  const results = {
    key: "results" as const, title: "Recent results", wants: "What this squad should take",
    now: !judged ? "Too early" : badRun ? `${short} pt${short === 1 ? "" : "s"} short in ${slump.length} games` : `${slump.points} pts, about ${Math.round(slump.par)} expected`,
  };
  if (!judged) checks.push({ ...results, status: "info", verdict: "Not judged yet", detail: "The board starts counting points once it starts judging you." });
  else if (badRun) checks.push({ ...results, status: a.onCourse || slump.length < a.minSlump ? "warn" : "neg", verdict: "Bad run", detail: `Fewer points than this squad should take.${a.onCourse ? " Still on course for the target, so the board won't act on it yet." : slump.length < a.minSlump ? " The board won't act on it yet." : " A run like this can cost you the job."}` });
  else if (slump.points - slump.par >= 2) checks.push({ ...results, status: "pos", verdict: "Ahead", detail: "Results are ahead of what this squad should take." });
  else checks.push({ ...results, status: "pos", verdict: "As expected", detail: "Results are in line with the squad." });

  checks.push(slump.upsets.length
    ? { key: "cups", title: "Cups", now: `Out to ${slump.upsets.join(" and ")}`, wants: "No exits to lower-division sides", status: "neg", verdict: "Upset", detail: "Knocked out of the cup by a side from a lower division: the board counts it as a bad result." }
    : { key: "cups", title: "Cups", now: "No upsets", wants: "No exits to lower-division sides", status: "pos", verdict: "Fine", detail: "The board only minds losing a cup tie to a side from a lower division." });

  const rivals = [...new Set(slump.derbies)];
  checks.push(rivals.length
    ? { key: "derbies", title: "Derbies", now: `Lost to ${rivals.join(" and ")}`, wants: "Don't lose to your rivals", status: "neg", verdict: "Lost", detail: "A derby defeat costs more than the points: the fans take it badly and the board feels it." }
    : { key: "derbies", title: "Derbies", now: "No derby defeats", wants: "Don't lose to your rivals", status: "pos", verdict: "Fine", detail: "A derby defeat would cost more than the points." });

  const label = club.fans?.label ?? "Content";
  const mood = Math.round(club.fans?.mood ?? 50);
  checks.push({
    key: "fans", title: "The fans", now: `${label}, ${mood}`, wants: "Keep them onside",
    status: label === "Protesting" || label === "Angry" ? "neg" : mood < 30 ? "warn" : mood >= 65 ? "pos" : "info",
    verdict: label === "Protesting" ? "Protesting" : label === "Angry" ? "Angry" : mood >= 65 ? "Behind you" : mood < 30 ? "Restless" : "Content",
    detail: label === "Protesting" ? "The fans are protesting: the board is under pressure to act." : label === "Angry" ? "The fans are angry, and the board is listening." : label === "Euphoric" ? "The fans are euphoric: the board is enjoying it." : "The board listens when the fans turn.",
  });

  const room = a.room;
  const who = room.unhappy.length <= 3 ? room.unhappy.join(", ") : `${room.unhappy.slice(0, 3).join(", ")} and ${room.unhappy.length - 3} more`;
  checks.push(room.label === "settled"
    ? { key: "room", title: "Dressing room", now: "Settled", wants: "A settled squad", status: "pos", verdict: "Fine", detail: "No unrest the board has noticed." }
    : { key: "room", title: "Dressing room", now: room.label === "split" ? "Split" : "Unrest", wants: "A settled squad", status: room.label === "split" ? "neg" : "warn", verdict: room.label === "split" ? "Split" : "Unrest", detail: `${who} ${room.unhappy.length > 1 ? "are" : "is"} unsettled or want${room.unhappy.length > 1 ? "" : "s"} to leave.${room.label === "split" ? " A bad run will cost you sooner." : ""}` });
  return checks;
}

/** Every Monday: the board's confidence and the fans' mood, for the season's chart (the board page). */
export function logBoard(world: GameWorld, date: string): void {
  if (weekday(date) !== 1 || world.meta.sacked) return;
  const st = boardStanding(world);
  if (!st) return;
  const season = world.meta.season;
  const log = (world.boardLog ??= []).filter((x) => x.season === season);
  if (log.at(-1)?.date === date) return;
  log.push({ season, date, confidence: st.confidence, fans: world.clubs[world.meta.userClubId]?.fans?.mood ?? null, clubId: world.meta.userClubId });
  world.boardLog = log.slice(-60);
}

/**
 * Every Monday: tell the user when his standing with the board gets worse (a warning, then an
 * ultimatum, then a last warning), when it recovers, and with three league games left, how
 * the board sees his season. The board only sacks him after one of these warnings.
 */
export function watchBoard(world: GameWorld, date: string): void {
  const st = boardStanding(world);
  if (!st || !world.meta.sackable) return;
  const season = world.meta.season;
  const user = world.meta.userClubId;
  const club = world.clubs[user];
  const before = world.boardWatch?.season === season ? world.boardWatch.level : 0;
  const level = st.judged ? STANDING_LEVELS.findIndex((x) => st.risk < x.below) : 0;
  const why = st.reasons.filter((r) => !r.startsWith("The board judges")).join(" ");
  const msg = (key: string, title: string, body: string) => postInbox(world, {
    key: `${key}:${season}:${date}`, date, kind: "board", title, body, playerIds: [], clubIds: [user], link: { to: "/board", label: "The board" },
  });
  if (level > before) {
    if (level === 1) msg("board-concern", "The board is concerned", `The board has noticed results falling short. ${why} It expects to see things turn around.`);
    else if (level === 2) msg("board-ultimatum", "Ultimatum from the board", `The board has run out of patience. ${why} It wants a response in the next few games, or it will make a change.`);
    else msg("board-final", "Last warning from the board", `Your job is on the line. ${why} Anything but a quick improvement and the board will act.`);
  } else if (level === 0 && before >= 2) {
    msg("board-relief", "The board is reassured", `Results have turned around and the board is happy again. ${why}`);
  }
  world.boardWatch = { season, level };

  // Three league games left: the board's view of the season, and what the summer may bring.
  const row = tableFor(world, club.leagueId).find((r) => r.clubId === user);
  const left = row ? gamesIn(world, club.leagueId, st.n) - row.played : 99;
  if (left <= 3 && left > 0 && !(world.inbox ?? []).some((x) => x.key.startsWith(`board-verdict:${season}`))) {
    const p = st.summer;
    const view = p < 0.1 ? "The board is happy with your season: finish around here and your job is safe."
      : p < 0.25 ? "The board has some doubts. A strong finish would settle them."
      : p < 0.5 ? "The board is unhappy with the season. Unless the last games go well, it may make a change in the summer."
      : "The board is very unhappy. As things stand, it is likely to make a change in the summer.";
    postInbox(world, {
      key: `board-verdict:${season}`, date, kind: "board", title: "The board's view of your season",
      body: `${st.position ? `${ordinal(st.position)} with ${left} game${left > 1 ? "s" : ""} left; the target was ${ordinal(st.expected)}. ` : ""}${view}`,
      playerIds: [], clubIds: [user], link: { to: "/board", label: "The board" },
    });
  }
}

/** The board keeps the user after the season. */
function keptOn(world: GameWorld, pos: number, n: number): void {
  const club = world.clubs[world.meta.userClubId];
  const target = club.board?.expected ?? pos;
  postInbox(world, {
    key: `board-kept:${world.meta.season}`, date: world.meta.date, kind: "board", title: "The board keeps faith in you",
    body: `${ordinal(pos)} of ${n}, against a target of ${ordinal(target)}. ${pos <= target ? "The board is pleased and looks forward to next season." : "It wasn't the season the board wanted, but you keep your job. It expects better next season."}`,
    playerIds: [], clubIds: [club.id], link: { to: "/board", label: "The board" },
  });
  world.boardWatch = { season: world.meta.season, level: 0 };
}

/** How the user's board feels about him: this week's chance of the sack, as a label. */
export function boardConfidence(world: GameWorld): BoardStanding | null {
  return boardStanding(world);
}

/** The board sacks the user, or lets his contract run out (`expired`). The game waits while he
 *  chooses one of the jobs offered to him. */
export function sackUser(world: GameWorld, date: string, position: number | undefined, summer: boolean, expired = false): void {
  const m = userManager(world);
  const club = world.clubs[world.meta.userClubId];
  if (!m || !club) return;
  const payoff = expired ? 0 : contractLeft(m, date);
  payCompensation(club, null, payoff);
  delete m.contract;
  closeSpell(m, club.id, date, expired ? "contract" : "sacked");
  m.clubId = null;
  m.since = null;
  m.freeSince = date;
  if (!expired) m.reputation = Math.max(15, m.reputation - 3);
  club.managerId = null;
  club.managerName = null;
  delete club.managerPull;
  logMove(world, { date, season: world.meta.season, clubId: club.id, outId: m.id, inId: null, how: expired ? "contract" : "sacked", position });
  const league = world.leagues.find((l) => l.id === club.leagueId);
  postNews(world, {
    date,
    category: "board",
    headline: expired ? `${club.shortName} let ${m.name} go` : `${club.shortName} sack ${m.name}`,
    body: (expired
      ? `${club.name}'s board won't offer ${m.name} a new contract after finishing ${ordinal(position ?? 0)}, below its target. He leaves when it runs out.`
      : summer || position === undefined
      ? `${club.name}'s board has decided to make a change after the season. ${m.name} leaves the club.`
      : `${club.name}'s board has sacked ${m.name}, with the club ${ordinal(position)} in ${league?.name ?? "the league"}. A caretaker takes charge.`)
      + (payoff >= 100_000 ? ` The club pays ${eur(payoff)} for the rest of his contract.` : ""),
    clubIds: [club.id],
    playerIds: [],
    importance: 3,
  });
  world.meta.sacked = { date, clubId: club.id, offers: jobOffers(world, club.id) };
}

/** Clubs that would hire the user: vacancies and boards ready for a change, around his reputation. */
export function jobOffers(world: GameWorld, leftId: string): string[] {
  const t = MANAGER_TUNING;
  const m = userManager(world);
  if (!m) return [];
  const rng = createRng(hashSeed(world.meta.seed, "offers", world.meta.date));
  const posOf = new Map<string, { pos: number; n: number }>();
  for (const l of playedLeagues(world)) tableFor(world, l.id).forEach((r, i, all) => posOf.set(r.clubId, { pos: i + 1, n: all.length }));
  const scored = Object.values(world.clubs)
    .filter((c) => c.id !== leftId && posOf.has(c.id) && c.reputation <= m.reputation + t.offersAbove && c.reputation >= m.reputation - t.offersBelow)
    .map((c) => {
      const at = posOf.get(c.id)!;
      const gap = c.board?.expected ? (at.pos - c.board.expected) / at.n : 0;
      return { id: c.id, score: (c.managerId ? 0 : 100) + 60 * gap + 0.2 * c.reputation + normal(rng, 0, 4) };
    })
    .sort((a, b) => b.score - a.score);
  const offers = scored.slice(0, t.offers).map((x) => x.id);
  // Always somewhere to go: the clubs closest to his standing.
  if (offers.length < 3) {
    const near = Object.values(world.clubs)
      .filter((c) => c.id !== leftId && posOf.has(c.id) && !offers.includes(c.id))
      .sort((a, b) => Math.abs(a.reputation - m.reputation) - Math.abs(b.reputation - m.reputation));
    for (const c of near) {
      if (offers.length >= 3) break;
      offers.push(c.id);
    }
  }
  return offers;
}

/** The user takes one of the jobs offered after his sacking. */
export function takeJob(world: GameWorld, clubId: string): { ok: boolean; text: string } {
  const s = world.meta.sacked;
  const m = userManager(world);
  if (!s || !m) return { ok: false, text: "You're already in a job." };
  if (!s.offers.includes(clubId)) return { ok: false, text: "That club hasn't offered you a job." };
  const date = world.meta.date;
  const old = world.clubs[s.clubId];
  moveUserTo(world, world.clubs[clubId], old, date);
  // The old club appoints its own man in a couple of days.
  old.vacancy = { since: s.date, fillOn: addDays(date, 2) };
  world.meta.sacked = null;
  return { ok: true, text: `You are the new manager of ${world.clubs[clubId].name}.` };
}

/** The user takes over at `club`, coming from `old`: whoever is in charge there makes way, and
 *  nothing of the old club's business carries over. */
export function moveUserTo(world: GameWorld, club: Club, old: Club, date: string): void {
  const m = userManager(world)!;
  // The man in charge there makes way.
  const prev = managerOf(world, club.id);
  if (prev) {
    payCompensation(club, null, contractLeft(prev, date));
    delete prev.contract;
    closeSpell(prev, club.id, date, "sacked");
    prev.clubId = null;
    prev.since = null;
    prev.freeSince = date;
    logMove(world, { date, season: world.meta.season, clubId: club.id, outId: prev.id, inId: null, how: "sacked" });
  }
  delete club.vacancy;
  club.tactics = { ...club.tactics, formation: old.tactics.formation, pressing: old.tactics.pressing, tempo: old.tactics.tempo };
  world.meta.userClubId = club.id;
  m.clubId = club.id;
  m.since = date;
  m.freeSince = null;
  m.career.push({ clubId: club.id, club: club.name, from: date, to: null });
  delete m.contract;
  signContract(m, club, date, int(createRng(hashSeed(world.meta.seed, "contract", club.id, date)), ...MANAGER_TUNING.contractYears));
  club.managerId = m.id;
  club.managerName = m.name;
  // The board's target starts from where the club stands when he arrives.
  setExpectations(world, club.id);
  logMove(world, { date, season: world.meta.season, clubId: club.id, outId: null, inId: m.id, how: "appointed" });
  // Nothing carries over: the team sheet, open talks, bids for the old club's players.
  world.userLineup = null;
  for (const n of world.negotiations ?? []) if (n.stage === "fee" || n.stage === "terms") n.stage = "off";
  for (const o of world.offers ?? []) if (o.status === "pending" && world.players[o.playerId]?.clubId === old.id) o.status = "expired";
  refreshUserPull(world);
  postBoardBriefing(world, prev?.name ?? null);
  postNews(world, {
    date,
    category: "board",
    inbox: false,
    headline: `${club.shortName} appoint ${m.name}`,
    body: `${m.name} is the new manager of ${club.name}${prev ? `, replacing ${prev.name}` : ""}, on a contract until June ${m.contract!.until.slice(0, 4)} worth ${eur(m.contract!.wage)} a year.`,
    clubIds: [club.id],
    playerIds: [],
    importance: 3,
  });
}

/**
 * The board's first message to the user at a club: on a new save and on each new job, in place
 * of a "club appoints new manager" story.
 * - A new appointment: what the board thinks of him, who he replaces, where the club stands,
 *   what it expects, and how much time it will give him.
 * - The real manager carrying on (a save as him): how long he has been in charge, how his season
 *   is going and where he stands with the board now. He gets no new-manager grace.
 */
export function postBoardBriefing(world: GameWorld, predecessor: string | null): void {
  const club = world.clubs[world.meta.userClubId];
  const m = userManager(world);
  const league = club && world.leagues.find((l) => l.id === club.leagueId);
  if (!club || !m || !club.board || !league) return;
  const date = world.meta.date;
  const n = league.clubIds.length;
  const table = tableFor(world, league.id);
  const i = table.findIndex((r) => r.clubId === club.id);
  const row = i >= 0 && table[i].played > 0 ? table[i] : null;
  const ranks = squadRanks(world, league);
  const squadRank = ranks.get(club.id) ?? n;
  const target = club.board.expected;
  const isNew = !m.since || m.since >= date;
  const level = difficultyOf(world);
  const lines: string[] = [];

  if (isNew) {
    const gap = m.reputation - club.reputation;
    lines.push(gap >= 5 ? `The board sees your appointment as a coup: a manager of your standing doesn't often come to a club like ${club.shortName}.`
      : gap >= -10 ? `The board believes you are the right person to lead ${club.shortName}.`
      : gap >= -25 ? "Your appointment is a bold one: the board is taking a chance on you, and the fans will need convincing."
      : "Few saw this coming. The board is gambling on you, and it will want early signs that the gamble is paying off.");
    if (predecessor && predecessor !== m.name) lines.push(`You replace ${predecessor}.`);
  } else {
    const months = Math.floor(daysBetween(m.since!, date) / 30.4);
    lines.push(`You have been in charge since ${formatDay(m.since!)}${months >= 1 ? ` (${months} month${months === 1 ? "" : "s"})` : ""}.`);
  }

  const form: string[] = [];
  for (let k = world.fixtures.length - 1; k >= 0 && form.length < 5; k--) {
    const f = world.fixtures[k];
    if (!f.result || f.competitionId !== league.id || (f.homeId !== club.id && f.awayId !== club.id)) continue;
    const us = f.homeId === club.id ? f.result.homeGoals : f.result.awayGoals;
    const them = f.homeId === club.id ? f.result.awayGoals : f.result.homeGoals;
    form.push(us > them ? "W" : us === them ? "D" : "L");
  }
  if (row) {
    lines.push(`${club.shortName} are ${ordinal(i + 1)} of ${n} with ${row.points} point${row.points === 1 ? "" : "s"} from ${row.played} games (won ${row.won}, drawn ${row.drawn}, lost ${row.lost})${form.length ? `. Last ${form.length}, latest first: ${form.join(" ")}` : ""}.`);
  } else {
    lines.push(`The board rates the squad the ${ordinal(squadRank)} strongest in the ${league.name}.`);
  }

  const climb = row && club.board.setAt && club.board.setAt.pos > target;
  lines.push(target === 1 ? "It expects the title."
    : target >= lowestTarget(league) && league.relegation.length ? `It wants to stay up: ${ordinal(target)} or higher.`
    : climb ? `The squad is the ${ordinal(squadRank)} best in the league, so the board wants a climb from ${ordinal(i + 1)} towards ${ordinal(target)} by the end of the season.`
    : `It expects a finish of ${ordinal(target)} or higher.`);

  if (!world.meta.sackable) {
    lines.push("Sackings are off in this save: your job is safe whatever happens.");
  } else if (isNew) {
    const time: string[] = [];
    if (row) time.push(`Because you take over mid-season, it will judge the rebuild for your first ${BOARD_TUNING.rebuildGames} league games, not the results.`);
    if (level.board.firstSeason) time.push("In your first season it will give you time to build, and won't act on a bad week.");
    else time.push("Don't expect patience: there is no grace for a first season.");
    time.push(`From then on, a run of ${PATIENCE_WORDS[world.meta.difficulty ?? "normal"]} well below what the squad should manage would put your job at risk.`);
    lines.push(time.join(" "));
  } else {
    const st = boardStanding(world);
    const now = st ? ` Right now: ${st.label.toLowerCase()}.` : "";
    const own = leagueGamesSince(world, club.id, league.id, m.since!);
    if (m.since! < seasonFrom(world)) lines.push(`There is no new-manager grace: the board judges this season as it stands.${now}`);
    else if (row && own < BOARD_TUNING.rebuildGames && own < row.played) lines.push(`You arrived this season, so the board is still judging the rebuild (${own} of your first ${BOARD_TUNING.rebuildGames} league games played).${now}`);
    else lines.push(`You arrived this season${level.board.firstSeason ? ", so the board is still giving you time to build" : ""}.${now}`);
    const run = st?.reasons.find((r) => r.startsWith("A bad run") || r.startsWith("Results are ahead"));
    if (run) lines.push(run);
    lines.push(`A run of ${PATIENCE_WORDS[world.meta.difficulty ?? "normal"]} well below what the squad should manage would put your job at risk.`);
  }

  postInbox(world, {
    key: `briefing:${club.id}:${date}`,
    date,
    kind: "board",
    title: isNew ? `Welcome to ${club.name}` : row ? "The board's view of your season so far" : "The board's view of the season ahead",
    body: lines.join(" "),
    playerIds: [],
    clubIds: [club.id],
    link: { to: "/board", label: "The board" },
  });
}
