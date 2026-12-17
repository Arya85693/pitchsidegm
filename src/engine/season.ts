/**
 * The season loop: starting a save, playing each day's fixtures, looking after players
 * between matches, and rolling over to the next season.
 *
 * The loop doesn't know how a match is simulated. It calls a MatchSimulator, a function
 * it is given, which keeps it independent of the match engine. Tests pass a tiny fake
 * simulator; the game passes the real engine (see engineSimulator in sim-adapter.ts).
 */
import { careersDay } from "./careers";
import { applyBudgetDifficulty, type Difficulty } from "./difficulty";
import { injuryFactor, recoveryFactor, trainingDay } from "./training";
import { applyManagerTactics, teamStyle, pragmatism, boardDay, logBoard, boardSummer, contractsSummer, initManagers, managersSummer, recordManagerResult, setExpectations, youthPick, createUserManager, postBoardBriefing, type UserManagerInput } from "./managers";
import { buildReview, inboxDay, postReview, reviewDevelopment } from "./inbox";
import { estimateOpeningBooks } from "./fairplay-books";
import { fairPlayReview } from "./fairplay";
import { driftRecruitment, initRecruitment, matchForm, settleSigning, surpriseStories } from "./settling";
import { addDays, daysBetween, seasonName, seasonStartYear, weekday } from "./calendar";
import { chance, createRng, hashSeed } from "./rng";
import { addMatchLoad, fadeRecent, INJURY_TUNING, injuryRisk, recordIllness, recordInjury, returnFromInjury, rollIllness, playsThrough, regainSharpness, rollInjury } from "./injuries";
import { generateLeagueFixtures, standardCalendar } from "./schedule";
import { completeRegular, formatFixtures, formatOf, isYearLeague, splitDay, splitOption, tiebreakOf, yearFixtures } from "./formats";
import { buildTable } from "./table";
import type {
  Club, Fixture, League, MatchResult, NewsItem, Player, SaveMeta, SeasonStats, StartMode, TableRow,
  WorldSnapshot,
} from "./types";
import type { GameWorld, MatchSummary, SeasonRecord, UserLineup } from "./world";
import { ageOn } from "./ratings";
import { initAcademies } from "./academy";
import { eligible, recordStartingSquads, settleStartingPassports, updateRegistrations, userListNotices } from "./registration";
import { developWorld, ratingScale, retirementAnnouncements } from "./development";
import { rankPrestige, updateLegacies } from "./legacy";
import { playingTimeMorale } from "./morale";
import { closeSeasonFinances, financeDay, initFinances } from "./finance";
import { generatePlayer, marketDay, openingSquadReview } from "./transfers/ai";
import { addGuestClubs, europeEntrants, refreshGuests, setEuropePlaces } from "./europe";
import { rumourDay } from "./rumours";
import { anyWindowOpen, endLoans, endLoansDue, expireContracts, windowOpen } from "./transfers/market";
import { decideLoanOptions, estimateLoanOptions } from "./transfers/loans";
import { talksDay } from "./transfers/negotiation";
import { checkPromises } from "./transfers/promises";
import { noteRating } from "./conversations";
import { fansSeasonEnd, fansWeek } from "./fans";
import { pressAfterMatch, pressMorning, pressSeasonEnd } from "./press";
import { injuryNews, injuryStory, leagueMatchStory, postNews, tableFor, userMatchReport, weeklyRoundups } from "./news";
import { advanceCompetitions, competitionsComplete, createSeasonCompetitions } from "./competitions";
import { benchSize } from "./matchday";
import { promoteAndRelegate, startPlayoffs } from "./pyramid";
import { playedLeagues } from "./world";
import { initInternational, intlDay } from "./international";
import type { TeamStyle } from "./match/types";

// ---------------------------------------------------------------------------
// Match simulator contract
// ---------------------------------------------------------------------------

export interface MatchContext {
  fixture: Fixture;
  home: Club;
  away: Club;
  /** Players available for selection: at the club, not injured, not suspended. */
  homeSquad: Player[];
  awaySquad: Player[];
  /** The user's chosen line-up, when one of the two clubs is the user's. */
  userLineup: { side: "home" | "away"; lineup: UserLineup } | null;
  seed: number;
  date: string;
  /** Hidden form multiplier for a player in this match (settling.ts). Defaults to 1. */
  form?: (playerId: string) => number;
  /** How much the club's manager favours a player when picking the team (youth trust). Defaults to 1. */
  pick?: (playerId: string, clubId: string) => number;
  /** Substitutes each club may name (matchday.ts). Defaults to 9. */
  benchSize?: number;
  /** A computer club's measured way of playing (its manager's style); none for the user's club. */
  style?: (clubId: string) => TeamStyle | undefined;
  /** How pragmatic a computer club's manager is (managers.ts), for setting up against this opponent
   *  and changing it as the match goes (match/plan.ts); none for the user's club. */
  pragmatism?: (clubId: string) => number | undefined;
}

export interface SimulatedMatch {
  result: MatchResult;
  lineups: { home: string[]; away: string[] };
  /** Condition of each player at the final whistle, if the simulator tracks fatigue. */
  conditions?: { playerId: string; condition: number }[];
}

export type MatchSimulator = (ctx: MatchContext) => SimulatedMatch;

// ---------------------------------------------------------------------------
// Tunable constants (explained in the Phase 3 report)
// ---------------------------------------------------------------------------

export const SEASON_TUNING = {
  /**
   * AI clubs' mentality follows their standing in their own league (see setLeagueTactics):
   * the best-known quarter attack and press high, the bottom tenth sit deep.
   */
  attackingShare: 0.25,
  defensiveShare: 0.1,
  /** Condition lost over 90 minutes = base − stamina / staminaDivisor. */
  conditionLossBase: 26,
  conditionLossStaminaDivisor: 8,
  /** Condition regained per day = base + (stamina − 50) / 20, less with age past 30. */
  recoveryPerDay: 9,
  /** Every this-many yellow cards brings a one-match ban. */
  yellowsPerBan: 5,
  /** Matches banned for a red card. */
  redCardBan: 1,
  /** Morale change for players who featured, by result. */
  moraleWin: 3,
  moraleDraw: 0,
  moraleLoss: -3,
  /** Days before the first matchday that a "Start of Season" save begins. */
  preseasonDays: 3,
};

// ---------------------------------------------------------------------------
// Starting a save
// ---------------------------------------------------------------------------

export interface NewGameOptions {
  userClubId: string;
  startMode: StartMode;
  seed: number;
  name?: string;
  /** The user's own manager; without one he is just "You". */
  manager?: UserManagerInput;
  /** Easy, normal (the default) or hard (difficulty.ts). */
  difficulty?: Difficulty;
  /** Real-world timestamp; passed in so tests are deterministic. */
  now?: string;
}

export function newGame(snapshot: WorldSnapshot, opts: NewGameOptions): GameWorld {
  const clone = structuredClone(snapshot);
  const startDate =
    opts.startMode === "live" ? clone.version : addDays(clone.seasonStart, -SEASON_TUNING.preseasonDays);

  const clubs: Record<string, Club> = {};
  for (const c of clone.clubs) {
    clubs[c.id] = { ...c, pointsAdjustment: clone.adjustments[c.id] ?? c.pointsAdjustment ?? 0 };
  }

  const players: Record<string, Player> = {};
  // The guest clubs' real players (europe.ts) join with their clubs, after the game's own.
  const guestPlayers: Record<string, Player> = {};
  const guestIds = new Set((clone.europe?.players ?? []).map((p) => p.id));
  for (const { seasonStart, ...p } of [...clone.players, ...(clone.europe?.players ?? [])]) {
    // A Start of Season save uses the ratings, potential and market value as they stood when
    // the season began; a Live save uses today's.
    const start = opts.startMode === "season-start" && seasonStart ? seasonStart : null;
    (guestIds.has(p.id) ? guestPlayers : players)[p.id] = {
      ...p,
      ...(start ? { attrs: start.attrs, potential: start.potential, value: start.value } : {}),
      // A Live save keeps the real stats of the season so far. A Start of Season save
      // begins before a ball is kicked, so this season's real numbers are dropped.
      stats: (p.stats ?? []).filter((s) => opts.startMode === "live" || s.season !== clone.season),
      morale: p.morale ?? 65,
      condition: p.condition ?? 100,
      suspendedMatches: 0,
      seasonYellows: 0,
      // Real injuries are kept at the start of every save. In a Start of Season save,
      // the time left on each injury counts from the save's start date.
      injury: p.injury ? shiftInjury(p.injury, clone.version, startDate, opts.startMode) : null,
      ...(p.medical ? { medical: startMedical(p.medical, clone.seasonStart, opts.startMode) } : {}),
    };
  }

  let fixtures: Fixture[];
  // A calendar-year league (Norway) is part-way through its season when the game's starts:
  // what was played before the save's first day stays played.
  const yearLeagues = new Set(clone.leagues.filter(isYearLeague).map((l) => l.id));
  if (opts.startMode === "season-start") {
    fixtures = clone.fixtures.map((f) => (yearLeagues.has(f.competitionId) && f.result && f.date < startDate
      ? { ...f, season: clone.season, real: true }
      : { ...f, ...(yearLeagues.has(f.competitionId) ? { season: clone.season } : {}), result: null, real: false }));
  } else {
    // Live: keep real results. A match whose date has passed without a result
    // (postponed in real life) is moved to the next free Wednesday.
    let wednesday = startDate;
    while (weekday(wednesday) !== 3) wednesday = addDays(wednesday, 1);
    fixtures = clone.fixtures.map((f) => {
      if (f.result) return { ...f, real: true };
      if (f.date < startDate) return { ...f, date: wednesday, real: false };
      return { ...f, real: false };
    });
  }
  // Its fixtures carry the game's season, so the stats of a Norwegian game land in the right one.
  if (yearLeagues.size) fixtures = fixtures.map((f) => (yearLeagues.has(f.competitionId) && f.season !== clone.season ? { ...f, season: clone.season } : f));
  fixtures.sort(byDate);

  const meta: SaveMeta = {
    id: `save-${hashSeed(opts.seed, opts.userClubId, opts.now ?? "").toString(36)}`,
    name: opts.name ?? `${clubs[opts.userClubId]?.name ?? "My club"} · ${clone.season}`,
    userClubId: opts.userClubId,
    startMode: opts.startMode,
    season: clone.season,
    date: startDate,
    createdAt: opts.now ?? new Date(0).toISOString(),
    worldVersion: clone.version,
    seed: opts.seed,
    difficulty: opts.difficulty ?? "normal",
  };

  const world: GameWorld = {
    meta,
    leagues: clone.leagues,
    clubs,
    players,
    fixtures,
    results: {},
    news: [],
    history: [],
    userLineup: null,
    nextId: 0,
    appliedEvents: [],
  };

  // With a manager, the board writes to him instead (postBoardBriefing, below).
  if (!opts.manager) addNews(world, {
    date: startDate,
    category: "board",
    headline: `${clubs[opts.userClubId]?.name ?? "The club"} appoint new manager`,
    body:
      opts.startMode === "live"
        ? `You take over mid-season with the real league table as it stands on ${startDate}. Every result from here on is yours.`
        : `You take charge for the start of the ${clone.season} season with the real squad.`,
    clubIds: [opts.userClubId],
    playerIds: [],
    importance: 3,
  });
  setLeagueTactics(world, null);
  // Leagues that play a third round or split later in the season (formats.ts).
  completeRegular(world);
  // The man in charge in real life, whom a manager of the user's own replaces (read before
  // initManagers puts the user's name in his place).
  const predecessor = clubs[opts.userClubId]?.managerName ?? null;
  initManagers(world);
  if (opts.manager) createUserManager(world, opts.manager);
  // Each top flight's European places, so the boards' plans count on the right competition.
  setEuropePlaces(world);
  initFinances(world);
  applyBudgetDifficulty(world);
  // Clubs from outside the game's leagues that this season's European draw needs (europe.ts).
  addGuestClubs(world, clone.europe, generatePlayer, guestPlayers);
  // National teams first: the cups and Europe keep clear of their windows.
  initInternational(world);
  // Europe and the cups (Phase 12). A Live save plays the rest of this season's real European
  // league phase; its domestic cups start next season.
  createSeasonCompetitions(world, europeEntrants(world, null), { real: clone.europe, live: opts.startMode === "live" });
  initRecruitment(world);
  initAcademies(world, clone.youth);
  settleStartingPassports(world);
  recordStartingSquads(world);
  updateRegistrations(world, true);
  world.ratingScale = ratingScale(world);
  rankPrestige(world);
  estimateOpeningBooks(world);
  // This summer's real signings get their hidden fit too, so a real window can go well or badly.
  const startYear = seasonStartYear(world.meta.season);
  for (const p of Object.values(world.players)) {
    if (p.clubId && p.joined >= `${startYear}-06-01` && p.joined <= `${startYear + 1}-05-31`) settleSigning(world, p, world.clubs[p.clubId], `${startYear + 1}-06-30`);
  }
  // The real loans' options to buy (estimated), then the computer clubs' transfer and loan lists,
  // so the market has them from the first day.
  estimateLoanOptions(world);
  openingSquadReview(world);
  if (opts.manager) postBoardBriefing(world, predecessor);
  return world;
}

/**
 * Set each club's mentality and pressing from its reputation rank inside its own league.
 * A big club in the second tier plays to win it; a small one in the top flight sits deep.
 * Formation, tempo and width are left alone. `skip` (the user's club) keeps its own.
 */
export function setLeagueTactics(world: GameWorld, skip: string | null): void {
  const t = SEASON_TUNING;
  for (const league of playedLeagues(world)) {
    const ranked = [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation);
    const n = ranked.length;
    const attacking = Math.round(n * t.attackingShare);
    const defensive = Math.round(n * t.defensiveShare);
    ranked.forEach((id, rank) => {
      if (id === skip) return;
      const club = world.clubs[id];
      const mentality = rank < attacking ? "attacking" : rank >= n - defensive ? "defensive" : "balanced";
      club.tactics = { ...club.tactics, mentality, pressing: mentality === "attacking" ? "high" : "medium" };
      // A manager plays his own way: formation, press and tempo (managers.ts).
      applyManagerTactics(world, club);
    });
  }
}

/** A Start of Season save forgets injuries from after the season began. */
function startMedical(m: NonNullable<Player["medical"]>, seasonStart: string, mode: StartMode): NonNullable<Player["medical"]> {
  const { atSeasonStart, ...rest } = m;
  if (mode === "live" || !atSeasonStart) return rest;
  return { ...rest, recent: atSeasonStart.recent, log: rest.log.filter((r) => r.from < seasonStart) };
}

function shiftInjury(injury: NonNullable<Player["injury"]>, snapshotDate: string, startDate: string, mode: StartMode) {
  if (mode === "live") return injury;
  const daysLeft = Math.max(1, daysBetween(snapshotDate, injury.until));
  return { ...injury, until: addDays(startDate, daysLeft) };
}

function byDate(a: Fixture, b: Fixture): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1;
}

// ---------------------------------------------------------------------------
// Playing days
// ---------------------------------------------------------------------------

export interface DayReport {
  date: string;
  played: string[];          // fixture ids played today
  userFixtureId: string | null;
  seasonEnded: boolean;
  /** Bids for the user's players that arrived today (Phase 9). */
  offersToUser?: number;
  /** Job offers that reached the user today (careers.ts). */
  jobOffers?: number;
}

/** True when a player can be picked today. */
export function isAvailable(p: Player, date: string): boolean {
  if (p.injury && p.injury.until > date) return false;
  if ((p.suspendedMatches ?? 0) > 0) return false;
  if (p.away && p.away.until > date) return false;
  return true;
}

export function fixturesOn(world: GameWorld, date: string): Fixture[] {
  return world.fixtures.filter((f) => f.date === date && !f.result);
}

export function nextUserFixture(world: GameWorld): Fixture | undefined {
  const id = world.meta.userClubId;
  return world.fixtures.find((f) => !f.result && (f.homeId === id || f.awayId === id));
}

/**
 * Play today's fixtures, then let players recover overnight and move to tomorrow.
 * If the last fixture of the season has been played, the season rolls over.
 */
export function playDay(world: GameWorld, simulate: MatchSimulator): DayReport {
  // The season rolls over the day after its last match, so the final tables can be
  // seen (and celebrated) before the next season's fixtures replace them.
  if (seasonComplete(world)) {
    const date = world.meta.date;
    endSeason(world);
    return { date, played: [], userFixtureId: null, seasonEnded: true };
  }
  const date = world.meta.date;
  const todays = fixturesOn(world, date);
  const userId = world.meta.userClubId;
  let userFixtureId: string | null = null;

  weeklyRoundups(world, date);
  surpriseStories(world, date);

  if (todays.length > 0 || anyWindowOpen(date)) {
    updateRegistrations(world, (club) => windowOpen(date, club.country));
    userListNotices(world);
  }
  if (todays.length > 0) {
    const byClub = playersByClub(world);
    const userLeague = world.clubs[userId]?.leagueId;
    const tableBefore = userLeague && todays.some((f) => f.competitionId === userLeague) ? tableFor(world, userLeague) : [];
    let userMatch: { fixture: Fixture; result: MatchResult } | null = null;
    for (const fixture of todays) {
      const ours = fixture.homeId === userId || fixture.awayId === userId;
      if (ours) userFixtureId = fixture.id;
      const ctx = matchContext(world, fixture, byClub);
      const sim = simulate(ctx);
      applyMatch(world, fixture, sim, byClub);
      recordManagerResult(world, fixture);
      if (ours) userMatch = { fixture, result: sim.result };
      else if (fixture.competitionId === userLeague) leagueMatchStory(world, fixture, sim.result, tableBefore);
      injuryNews(world, fixture, sim.result);
    }
    // The user's report comes last, so the league position it quotes counts every game of the day.
    if (userMatch) {
      userMatchReport(world, userMatch.fixture, userMatch.result);
      pressAfterMatch(world, userMatch.fixture);
    }
    // Cups and Europe: settle ties, draw the next rounds; start play-offs when divisions finish.
    advanceCompetitions(world);
    startPlayoffs(world, (id) => leagueTable(world, id));
    // A league whose regular phase ended today splits into its groups.
    for (const id of splitDay(world, date, (leagueId) => leagueTable(world, leagueId))) splitNews(world, id, date);
  }

  // Norway's season ends in December, and its next one is drawn in January.
  yearLeagueDay(world, date);
  // National teams: call-ups, their matches, players coming home.
  intlDay(world, date);
  trainingInjuries(world, date);
  trainingDay(world, date);
  retirementAnnouncements(world, date);
  financeDay(world, date, todays);
  endLoansDue(world, date);
  const market = marketDay(world, date);
  rumourDay(world, date);
  talksDay(world, date);
  if (weekday(date) === 1) checkPromises(world, date);
  // The fans' mood before the board's Monday review.
  fansWeek(world, date);
  // The user's job market first: a club about to appoint may ask him before it does.
  const jobOffers = careersDay(world, date);
  boardDay(world, date);
  logBoard(world, date);
  inboxDay(world, date);
  recoverOvernight(world, date);
  world.meta.date = addDays(date, 1);
  // A big game today: the press are waiting.
  pressMorning(world);
  return { date, played: todays.map((f) => f.id), userFixtureId, seasonEnded: false, offersToUser: market.offersToUser, jobOffers };
}

/** Every fixture of the current season has been played. */
export function seasonComplete(world: GameWorld): boolean {
  // A calendar-year league's season runs across the game's: it doesn't hold the game's up.
  const year = new Set(world.leagues.filter(isYearLeague).map((l) => l.id));
  const own = world.fixtures.filter((f) => !year.has(f.competitionId));
  return own.length > 0 && own.every((f) => f.result) && competitionsComplete(world);
}

/**
 * Play day after day until `stop` returns true (checked before each day), the season
 * ends, `stopAfter` returns true for a day just played (say, a bid for one of the user's
 * players arrived), or `maxDays` pass.
 */
export function playUntil(
  world: GameWorld,
  simulate: MatchSimulator,
  stop: (world: GameWorld) => boolean,
  maxDays = 400,
  stopAfter?: (report: DayReport) => boolean,
): DayReport[] {
  const reports: DayReport[] = [];
  for (let i = 0; i < maxDays; i++) {
    if (stop(world)) break;
    const report = playDay(world, simulate);
    reports.push(report);
    if (report.seasonEnded || stopAfter?.(report)) break;
  }
  return reports;
}

/** Stop condition: the user's next match is today (so the UI can show it before kick-off). */
export function userMatchToday(world: GameWorld): boolean {
  const f = nextUserFixture(world);
  return !!f && f.date === world.meta.date;
}

/**
 * Everything a simulator needs for one fixture. The live match viewer calls this too,
 * so a watched match uses exactly the same squads and seed as a simulated one.
 */
export function matchContext(world: GameWorld, fixture: Fixture, byClub = playersByClub(world)): MatchContext {
  const date = world.meta.date;
  const userId = world.meta.userClubId;
  const isUser = fixture.homeId === userId || fixture.awayId === userId;
  return {
    fixture,
    home: world.clubs[fixture.homeId],
    away: world.clubs[fixture.awayId],
    homeSquad: matchSquad((byClub.get(fixture.homeId) ?? []).filter((p) => eligible(world, p, fixture.homeId, fixture.competitionId)), date),
    awaySquad: matchSquad((byClub.get(fixture.awayId) ?? []).filter((p) => eligible(world, p, fixture.awayId, fixture.competitionId)), date),
    userLineup:
      isUser && world.userLineup
        ? { side: fixture.homeId === userId ? "home" : "away", lineup: world.userLineup }
        : null,
    seed: hashSeed(world.meta.seed, fixture.id),
    date,
    form: (id) => matchForm(world, world.players[id], date),
    pick: (id, clubId) => youthPick(world, clubId, world.players[id], date),
    benchSize: benchSize(world, fixture.competitionId),
    style: (clubId) => teamStyle(world, clubId),
    pragmatism: (clubId) => pragmatism(world, clubId),
  };
}

/**
 * The players a club can pick from today. In an injury crisis with fewer than eleven fit, the
 * ones closest to coming back are added (and play only if needed to make up the eleven).
 */
function matchSquad(all: Player[], date: string): Player[] {
  const fit = all.filter((p) => isAvailable(p, date));
  if (fit.length >= 11) return fit;
  const back = (p: Player) => p.injury?.until ?? "";
  const rest = all.filter((p) => !fit.includes(p)).sort((a, b) => (back(a) < back(b) ? -1 : back(a) > back(b) ? 1 : 0));
  return [...fit, ...rest.slice(0, 11 - fit.length)];
}

function playersByClub(world: GameWorld): Map<string, Player[]> {
  const map = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId) continue;
    let list = map.get(p.clubId);
    if (!list) map.set(p.clubId, (list = []));
    list.push(p);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Applying a result
// ---------------------------------------------------------------------------

function applyMatch(world: GameWorld, fixture: Fixture, sim: SimulatedMatch, byClub: Map<string, Player[]>): void {
  const { result } = sim;
  fixture.result = { homeGoals: result.homeGoals, awayGoals: result.awayGoals };
  const endConditions = new Map((sim.conditions ?? []).map((c) => [c.playerId, c.condition]));
  const t = SEASON_TUNING;

  // Bans are served by every suspended player of both clubs who sat this match out.
  for (const clubId of [fixture.homeId, fixture.awayId]) {
    for (const p of byClub.get(clubId) ?? []) {
      if ((p.suspendedMatches ?? 0) > 0) p.suspendedMatches = (p.suspendedMatches ?? 0) - 1;
    }
  }

  for (const line of result.players) {
    const p = world.players[line.playerId];
    if (!p) continue;
    const clubId = line.side === "home" ? fixture.homeId : fixture.awayId;
    const s = seasonStatsFor(p, fixture.season, clubId, fixture.competitionId);
    if (line.minutes > 0) {
      s.apps += 1;
      if (line.started) s.starts += 1;
      s.minutes += line.minutes;
      s.goals += line.goals;
      s.assists += line.assists;
      s.shots += line.shots;
      s.shotsOnTarget += line.shotsOnTarget;
      s.xg = round2(s.xg + line.xg);
      s.keyPasses += line.keyPasses;
      s.tackles += line.tackles;
      s.interceptions += line.interceptions;
      s.saves += line.saves;
      s.ratingSum = round2(s.ratingSum + line.rating);
      const conceded = line.side === "home" ? result.awayGoals : result.homeGoals;
      if (p.positions[0] === "GK" && line.minutes >= 60 && conceded === 0) s.cleanSheets += 1;

      // Condition: use the engine's final-whistle value when it has one; otherwise a full
      // match costs 26 − stamina/8 points (a stamina-80 player loses 16).
      const tracked = endConditions.get(p.id);
      const loss = (t.conditionLossBase - p.attrs.stamina / t.conditionLossStaminaDivisor) * (line.minutes / 90);
      p.condition = Math.max(30, Math.round(tracked ?? p.condition - loss));
      regainSharpness(p, line.minutes);

      // Morale follows the result for everyone who featured.
      const us = line.side === "home" ? result.homeGoals : result.awayGoals;
      const delta = us > conceded ? t.moraleWin : us === conceded ? t.moraleDraw : t.moraleLoss;
      p.morale = clamp(p.morale + delta + (line.rating >= 8 ? 2 : 0), 0, 100);
      if (p.clubId === world.meta.userClubId) noteRating(p, line.rating);
    }
    if (line.yellow > 0 && line.red === 0) {
      s.yellow += line.yellow;
      p.seasonYellows = (p.seasonYellows ?? 0) + line.yellow;
      if (p.seasonYellows % t.yellowsPerBan === 0) p.suspendedMatches = (p.suspendedMatches ?? 0) + 1;
    }
    if (line.red > 0) {
      s.red += 1;
      p.suspendedMatches = (p.suspendedMatches ?? 0) + t.redCardBan;
    }
  }

  for (const line of result.players) {
    const p = line.minutes > 0 ? world.players[line.playerId] : undefined;
    if (p) addMatchLoad(p, fixture.date, line.minutes);
  }

  // Playing time: regulars left out lose morale, everyone else drifts back to content.
  const featured = new Set(result.players.filter((l) => l.minutes > 0).map((l) => l.playerId));
  for (const clubId of [fixture.homeId, fixture.awayId]) {
    playingTimeMorale(byClub.get(clubId) ?? [], featured, (p) => isAvailable(p, fixture.date));
  }

  const injuryRng = createRng(hashSeed(world.meta.seed, "injury", fixture.id));
  for (const inj of result.injuries) {
    const p = world.players[inj.playerId];
    if (!p) continue;
    recordInjury(p, inj, fixture.date, injuryRng, fixture.id);
  }

  const keyTypes = new Set(["goal", "own_goal", "penalty_goal", "penalty_miss", "red", "sub", "injury"]);
  const ratings: Record<string, number> = {};
  for (const line of result.players) if (line.minutes > 0) ratings[line.playerId] = line.rating;
  const summary: MatchSummary = {
    fixtureId: fixture.id,
    homeGoals: result.homeGoals,
    awayGoals: result.awayGoals,
    home: result.home,
    away: result.away,
    keyEvents: result.events.filter((e) => keyTypes.has(e.type) || (e.type === "yellow")),
    ratings,
    lineups: sim.lineups,
  };
  world.results[fixture.id] = summary;

}

function seasonStatsFor(p: Player, season: string, clubId: string, competitionId: string): SeasonStats {
  let s = p.stats.find((x) => x.season === season && x.clubId === clubId && x.competitionId === competitionId);
  if (!s) {
    s = {
      season, clubId, competitionId,
      apps: 0, starts: 0, minutes: 0, goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, xg: 0,
      keyPasses: 0, tackles: 0, interceptions: 0, saves: 0, cleanSheets: 0, yellow: 0, red: 0, ratingSum: 0,
    };
    p.stats.push(s);
  }
  return s;
}

/**
 * Injuries in training and illness: each fit player at a club runs a small daily risk (about
 * half of all injuries come from training). Nobody trains in the June break.
 */
export function trainingInjuries(world: GameWorld, date: string): void {
  const md = date.slice(5);
  if (md >= "06-01" && md < "07-05") return;
  const rng = createRng(hashSeed(world.meta.seed, "training", date));
  const base = INJURY_TUNING.trainingPerDay;
  const winter = md >= "12-01" || md < "03-01";
  const illness = INJURY_TUNING.illnessPerDay * (winter ? 2 : 1);
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired || (p.injury && p.injury.until > date)) continue;
    if (chance(rng, illness)) {
      const ill = rollIllness(rng);
      recordIllness(p, ill, date);
      continue;
    }
    const risk = injuryRisk(p, date);
    const load = base * injuryFactor(world, p);
    if (!chance(rng, load * (risk.muscle * (1 - INJURY_TUNING.trainingContact) + risk.contact * INJURY_TUNING.trainingContact))) continue;
    const inj = rollInjury(rng, "training", risk);
    if (playsThrough(rng, inj)) continue;
    recordInjury(p, inj, date, rng);
    injuryStory(world, p.id, inj.days, inj.description, date, inj.recurrence, true);
  }
}

function recoverOvernight(world: GameWorld, date: string): void {
  const t = SEASON_TUNING;
  for (const p of Object.values(world.players)) {
    if (!p.injury) regainSharpness(p, 0, 1);
    if (p.injury && p.injury.until <= date) returnFromInjury(p, date);
    if (p.medical) fadeRecent(p.medical);
    if (p.condition < 100) {
      const age = ageOn(p.birthDate, date);
      const ageSlow = age > 30 ? (age - 30) * 0.4 : 0;
      const gain = Math.max(4, t.recoveryPerDay + (p.attrs.stamina - 50) / 20 - ageSlow) * recoveryFactor(world, p);
      p.condition = Math.min(100, Math.round(p.condition + gain));
    }
  }
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/** La Liga, Serie A and the leagues that say so separate clubs level on points by head-to-head record. */
export function tiebreakFor(league: League): "gd" | "h2h" {
  return tiebreakOf(league);
}

export function leagueTable(world: GameWorld, leagueId: string): TableRow[] {
  const league = world.leagues.find((l) => l.id === leagueId);
  if (!league) return [];
  const adjustments: Record<string, number> = {};
  for (const id of league.clubIds) adjustments[id] = world.clubs[id]?.pointsAdjustment ?? 0;
  return buildTable(
    league.clubIds,
    world.fixtures.filter((f) => f.competitionId === leagueId),
    { adjustments, tiebreak: tiebreakFor(league), split: splitOption(league, world.meta.season) },
  );
}

// ---------------------------------------------------------------------------
// End of season
// ---------------------------------------------------------------------------

/**
 * Hooks later phases add to the season rollover (development, finances, transfers,
 * promotion and relegation). Each runs after the final tables are recorded and before
 * the next season's fixtures are made.
 */
export type EndOfSeasonHook = (world: GameWorld, record: SeasonRecord) => void;
export const endOfSeasonHooks: EndOfSeasonHook[] = [];

export function endSeason(world: GameWorld): SeasonRecord {
  const season = world.meta.season;
  const tables: Record<string, TableRow[]> = {};
  const champions: Record<string, string> = {};
  const topScorers: SeasonRecord["topScorers"] = {};
  for (const league of playedLeagues(world)) {
    // A calendar-year league's season record is the one it finished in December (yearLeagueDay).
    const table = isYearLeague(league) ? league.final?.table ?? leagueTable(world, league.id) : leagueTable(world, league.id);
    tables[league.id] = table;
    champions[league.id] = table[0]?.clubId;
    topScorers[league.id] = Object.values(world.players)
      .map((p) => ({
        playerId: p.id,
        goals: p.stats
          .filter((s) => s.season === season && s.competitionId === league.id)
          .reduce((sum, s) => sum + s.goals, 0),
      }))
      .filter((x) => x.goals > 0)
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 10);
  }
  const userLeague = world.leagues.find((l) => l.clubIds.includes(world.meta.userClubId));
  const userFinish = userLeague
    ? tables[userLeague.id].findIndex((r) => r.clubId === world.meta.userClubId) + 1
    : null;
  const cups: Record<string, string> = {};
  for (const c of world.competitions ?? []) if (c.season === season && c.winnerId && c.kind !== "playoff") cups[c.id] = c.winnerId;
  const record: SeasonRecord = { season, tables, champions, topScorers, userFinish, cups };
  world.history.push(record);
  // The user's season review, before fixtures, results and loans are cleared.
  const review = buildReview(world, record);

  for (const league of playedLeagues(world)) {
    const champ = world.clubs[champions[league.id]];
    // Calendar-year champions were crowned when their season ended.
    if (!champ || isYearLeague(league)) continue;
    addNews(world, {
      date: world.meta.date,
      category: "results",
      headline: `${champ.name} crowned ${league.name} champions`,
      body: `${champ.name} finish ${season} top of the ${league.name} with ${tables[league.id][0].points} points.`,
      clubIds: [champ.id],
      playerIds: [],
      importance: league.clubIds.includes(world.meta.userClubId) ? 3 : 2,
    });
  }

  // Loans end: computer clubs take up the options they want, then everyone else goes back to his
  // own club before the summer decisions.
  decideLoanOptions(world);
  endLoans(world);
  // Summer: development, aging, retirements and the youth intake (Phase 7).
  driftRecruitment(world);
  developWorld(world, record);
  reviewDevelopment(world, review);
  // Contracts ending this summer: computer clubs renew who they want, the rest leave (Phase 9).
  const endYear = seasonStartYear(season) + 1;
  // Clubs in a calendar-year league (Norway) do all this when their season ends, in December.
  const yearClubs = new Set(playedLeagues(world).filter(isYearLeague).flatMap((l) => l.clubIds));
  const inSeason = (clubId: string) => !yearClubs.has(clubId);
  const domestic: Record<string, TableRow[]> = Object.fromEntries(Object.entries(tables).filter(([id]) => !world.leagues.find((l) => l.id === id && isYearLeague(l))));
  expireContracts(world, endYear, inSeason);
  // Promotion and relegation (Phase 12), before the budgets so they use the new division.
  // Boards give their verdict on the season, before the divisions change.
  const relegated = new Set(playedLeagues(world).flatMap((l) => (l.relegation ?? []).map((pos) => tables[l.id]?.[pos - 1]?.clubId).filter((x): x is string => !!x)));
  boardSummer(world, domestic, relegated);
  managersSummer(world, domestic, inSeason);
  contractsSummer(world, domestic, inSeason);
  record.moves = promoteAndRelegate(world, record);
  fansSeasonEnd(world, { ...record, champions: Object.fromEntries(Object.entries(champions).filter(([id]) => id in domestic)) });
  pressSeasonEnd(world);
  const move = record.moves.find((m) => m.clubId === world.meta.userClubId);
  if (move) {
    const tier = (id: string) => world.leagues.find((l) => l.id === id)?.tier ?? 0;
    review.move = tier(move.to) < tier(move.from) ? "promoted" : "relegated";
  }
  // Merit money, closed books, reputation and next season's budgets (Phase 8).
  closeSeasonFinances(world, record);
  // Legacies: this season's finishes and trophies, old ones fading (legacy.ts).
  updateLegacies(world, record);
  for (const hook of endOfSeasonHooks) hook(world, record);

  for (const p of Object.values(world.players)) {
    p.seasonYellows = 0;
    p.suspendedMatches = 0;
  }
  for (const club of Object.values(world.clubs)) club.pointsAdjustment = 0;
  // Financial rules: sanctions land on next season (and some boards gamble).
  fairPlayReview(world, record);

  startNextSeason(world);
  postReview(world, review);
  return record;
}

function startNextSeason(world: GameWorld): void {
  const nextYear = seasonStartYear(world.meta.season) + 1;
  const season = seasonName(nextYear);
  const fixtures: Fixture[] = [];
  for (const league of playedLeagues(world)) {
    // A calendar-year league carries on: its season is part-way through.
    if (isYearLeague(league)) {
      fixtures.push(...world.fixtures.filter((f) => f.competitionId === league.id));
      continue;
    }
    if (formatOf(league)) {
      fixtures.push(...formatFixtures(league, season, world.meta.seed));
      continue;
    }
    const rounds = (league.clubIds.length - 1) * 2;
    const cal = standardCalendar(nextYear, rounds);
    fixtures.push(
      ...generateLeagueFixtures({
        competitionId: league.id,
        season,
        clubIds: league.clubIds,
        firstMatchday: cal.firstMatchday,
        breaks: cal.breaks,
        midweekRounds: cal.midweekRounds,
        seed: world.meta.seed,
      }),
    );
  }
  fixtures.sort(byDate);
  world.fixtures = fixtures;
  world.results = {};
  world.meta.season = season;
  // Only the season just finished is kept (winners also live in the season record).
  const finished = seasonName(nextYear - 1);
  world.competitions = (world.competitions ?? []).filter((c) => c.season === finished);
  const last = world.history[world.history.length - 1] ?? null;
  // Promoted and relegated clubs adjust to their new league.
  setLeagueTactics(world, world.meta.userClubId);
  refreshGuests(world, generatePlayer);
  createSeasonCompetitions(world, europeEntrants(world, last));
  // A calendar-year league's targets are set when its own season starts.
  setExpectations(world, undefined, (l) => !isYearLeague(l));
  // The calendar carries on through the summer: the transfer window is open, wages are
  // paid, and the first match of the new season is in August.
  // Pre-season gets everyone fit and sharp again.
  for (const p of Object.values(world.players)) { p.condition = 100; delete p.sharpness; }
}

// ---------------------------------------------------------------------------
// News (Phase 10 builds the full news centre on top of this)
// ---------------------------------------------------------------------------

export function addNews(world: GameWorld, item: Omit<NewsItem, "id">): NewsItem {
  return postNews(world, item);
}

/**
 * A calendar-year league (Norway). Its season ends with its last round, in December: the final
 * table is kept for the game's season record and next summer's European places, the champions
 * are crowned, and the board, the managers' market, contracts (which run to the end of the
 * season there) and the fans have their end of season, for its clubs only. In January the next
 * season's fixtures are made, March to December.
 */
export function yearLeagueDay(world: GameWorld, date: string): void {
  for (const league of playedLeagues(world)) {
    if (!isYearLeague(league)) continue;
    const own = world.fixtures.filter((f) => f.competitionId === league.id);
    const done = own.every((f) => f.result);
    const label = String(own.length ? Math.max(...own.map((f) => Number(f.date.slice(0, 4)))) : Number(date.slice(0, 4)) - 1);
    if (own.length && done && league.final?.season !== label) closeYearSeason(world, league, label, date);
    const year = Number(date.slice(0, 4));
    if (done && (!own.length || Number(label) < year)) {
      world.fixtures = [...world.fixtures.filter((f) => f.competitionId !== league.id), ...yearFixtures(league, year, world.meta.seed)].sort(byDate);
      setExpectations(world, undefined, (l) => l.id === league.id);
    }
  }
}

function closeYearSeason(world: GameWorld, league: League, label: string, date: string): void {
  const table = leagueTable(world, league.id);
  league.final = { season: label, date, table };
  const champ = world.clubs[table[0]?.clubId];
  if (champ) {
    addNews(world, {
      date, category: "results",
      headline: `${champ.name} crowned ${league.name} champions`,
      body: `${champ.name} finish the ${label} season top of the ${league.name} with ${table[0].points} points.`,
      clubIds: [champ.id], playerIds: [], importance: league.clubIds.includes(world.meta.userClubId) ? 3 : 2,
    });
  }
  const tables = { [league.id]: table };
  const clubs = new Set(league.clubIds);
  const scope = (clubId: string) => clubs.has(clubId);
  // Contracts there run to the end of the season: those that would end next summer end now.
  expireContracts(world, Number(label) + 1, scope);
  boardSummer(world, tables, new Set());
  managersSummer(world, tables, scope);
  contractsSummer(world, tables, scope);
  fansSeasonEnd(world, { season: world.meta.season, tables, champions: champ ? { [league.id]: champ.id } : {}, topScorers: {}, userFinish: null, cups: {}, moves: [] });
}

/** The day a league splits: who made the top group. */
function splitNews(world: GameWorld, leagueId: string, date: string): void {
  const league = world.leagues.find((l) => l.id === leagueId);
  const f = league && formatOf(league);
  if (!league?.split || !f) return;
  const names = (ids: string[]) => ids.map((id) => world.clubs[id]?.shortName ?? id);
  const top = names(league.split.groups[0]);
  const user = world.meta.userClubId;
  const mine = league.split.groups.findIndex((g) => g.includes(user));
  postNews(world, {
    date, category: "results",
    headline: `The ${league.name} splits`,
    body: `After ${f.regular} rounds the ${league.name} splits into its groups${f.groups.some((g) => g.halve) ? `, and the ${f.groups.find((g) => g.halve)!.name.toLowerCase()} have their points halved` : ""}. ${f.groups[0].name}: ${top.join(", ")}.`
      + (mine >= 0 ? ` ${world.clubs[user]?.shortName ?? "You"} play on in the ${f.groups[mine].name.toLowerCase()}.` : ""),
    clubIds: league.split.groups[0], playerIds: [], importance: mine >= 0 ? 2 : 1,
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
