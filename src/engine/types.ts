/**
 * PitchsideGM core data model.
 *
 * Every other part of the game (data pipeline output, match engine, season loop,
 * user interface, save files) agrees on these shapes. If a shape changes here,
 * the matching notes in PROJECT_OVERVIEW.md change too.
 *
 * Conventions
 * - Ids are strings. Real players and clubs use their FotMob id with a prefix
 *   ("p618878", "c8456"); generated youth players use "g" + a counter.
 * - Dates are ISO strings "YYYY-MM-DD" (game calendar days, no time zone).
 * - Money is whole euros. Wages are per week.
 * - Attributes and ratings run from 1 to 99.
 * - Personality traits run from 1 to 20.
 */
import type { Ledger, RevenuePlan } from "./finance";
import type { FanState } from "./fans";

/** A detailed playing position. Players can have several, best first. */
export type Position =
  | "GK"
  | "RB" | "CB" | "LB" | "RWB" | "LWB"
  | "DM" | "CM" | "AM" | "RM" | "LM"
  | "RW" | "LW" | "ST";

/** Broad position group, used for ratings, squad lists and scouting. */
export type PositionGroup = "GK" | "DEF" | "MID" | "ATT";

export const POSITION_GROUP: Record<Position, PositionGroup> = {
  GK: "GK",
  RB: "DEF", CB: "DEF", LB: "DEF", RWB: "DEF", LWB: "DEF",
  DM: "MID", CM: "MID", AM: "MID", RM: "MID", LM: "MID",
  RW: "ATT", LW: "ATT", ST: "ATT",
};

/**
 * The thirteen attributes the match engine reads. Each is 1 to 99.
 * They are derived from real per-90 statistics by the data pipeline
 * (see pipeline/ratings.py), never copied from another game.
 */
export interface Attributes {
  pace: number;        // speed over distance: runs in behind, recovery runs
  finishing: number;   // converting chances inside the box
  longShots: number;   // shooting from outside the box
  passing: number;     // short and medium pass accuracy
  vision: number;      // creating chances: key passes, through balls
  crossing: number;    // delivery from wide areas
  dribbling: number;   // beating a player, carrying the ball under pressure
  tackling: number;    // winning the ball back in a duel
  positioning: number; // defensive reading: interceptions, blocks, marking
  aerial: number;      // heading and aerial duels
  strength: number;    // physical duels, holding the ball up
  stamina: number;     // how fast condition drops during a match
  goalkeeping: number; // shot stopping and handling (low for outfield players)
}

export const ATTRIBUTE_KEYS: (keyof Attributes)[] = [
  "pace", "finishing", "longShots", "passing", "vision", "crossing",
  "dribbling", "tackling", "positioning", "aerial", "strength", "stamina",
  "goalkeeping",
];

/** Hidden personality, 1 to 20. Drives transfer requests and development. */
export interface Personality {
  loyalty: number;         // willingness to stay through bad times (legends, academy products)
  ambition: number;        // desire to play for a bigger club, win trophies
  professionalism: number; // training habits: affects development and decline
}

export interface Contract {
  wage: number;        // euros per week
  expires: number;     // the year the contract ends (on 30 June of that year)
  /** Fee at which his club must let him go (every contract in Spain has one; negotiation.ts). */
  releaseClause?: number;
}

/** Kinds of injury the game knows (injuries.ts holds how common and how long each is). */
export type InjuryType =
  | "hamstring" | "groin" | "calf" | "thigh" | "muscle" | "knock" | "ankle" | "knee" | "acl"
  | "meniscus" | "achilles" | "foot" | "back" | "fracture" | "head" | "upper"
  /** Not an injury, but it keeps him out the same way. */
  | "illness";

export interface Injury {
  description: string; // e.g. "Hamstring injury"
  until: string;       // ISO date the player is expected back
  since?: string;      // ISO date it happened (unknown for injuries carried over from real life)
  fixtureId?: string;  // the match it happened in, for injuries picked up in the game
  type?: InjuryType;   // unknown for injuries carried over from real life
}

/** One past injury, for the re-injury window and the player page. */
export interface InjuryRecord {
  type: InjuryType | "other";
  description: string;
  from: string;        // ISO date
  days: number;
}

/**
 * Hidden medical profile (injuries.ts). Proneness has two parts: `fragility`, the stable
 * build (1 = typical; from the player's real record), and `recent`, injury days lately,
 * which rises with every injury and halves each year he stays fit.
 */
export interface Medical {
  fragility: number;
  recent: number;
  log: InjuryRecord[];
  /** Last match he played in (congestion). */
  lastMatch?: string;
  /** Recent match minutes, halving every 10 days: overuse raises his risk (injuries.ts). */
  load?: number;
  /** The injury he last came back from, and when (re-injury window). */
  returned?: { type: InjuryType | "other"; date: string } | null;
  /** Overall points a long injury will cost him this summer ("never the same"). */
  setback?: number;
  /** Must retire this summer: a career-ending injury or a medical condition (very rare). */
  retiring?: "injury" | "condition";
  /** In the world file only: recent injury days as they stood when the season began
   *  (a Start of Season save uses this and drops later injuries from the record). */
  atSeasonStart?: { recent: number };
}

/** A player's totals for one season in one competition. */
export interface SeasonStats {
  season: string;      // "2026/2027"
  clubId: string;
  competitionId: string;
  apps: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  keyPasses: number;
  tackles: number;
  interceptions: number;
  saves: number;
  cleanSheets: number;
  yellow: number;
  red: number;
  ratingSum: number;   // sum of match ratings; average = ratingSum / apps
}

export interface Player {
  id: string;
  name: string;
  birthDate: string;           // ISO date
  nationality: string;         // country code, e.g. "ENG"
  nationalityName: string;     // e.g. "England"
  height: number | null;       // cm
  positions: Position[];       // best first
  clubId: string | null;       // null = free agent
  shirtNumber: number | null;
  attrs: Attributes;
  /** Ceiling the player can grow towards, same 1 to 99 scale as overall. */
  potential: number;
  personality: Personality;
  contract: Contract;
  value: number;               // market value in euros
  injury: Injury | null;
  /** Hidden injury proneness and record. Missing for older saves: injuries.ts fills a default. */
  medical?: Medical;
  /** Hidden: how the player's season is going apart from his ratings (1 = normal; a slump
   *  is below 1). Drawn each summer (development.ts). */
  seasonForm?: number;
  morale: number;              // 0 to 100, 60 = content
  condition: number;           // 0 to 100 match fitness
  /** Match sharpness after a long injury, in percent (missing = 100): a little short of his
   *  best on match days until he has played some games (injuries.ts). */
  sharpness?: number;
  /** Away with his national team (or on holiday after a summer tournament) until this date (international.ts). */
  away?: { nation: string; until: string; comp: string; holiday?: boolean } | null;
  /** Caps and goals for his country in this save, and the tournaments he won. */
  intl?: { caps: number; goals: number; debut?: string; last?: string; honours?: string[] };
  /** Date the player joined the current club (ISO). */
  joined: string;
  /** Clubs whose squad he was in when the save began (his club, and his parent club if he was on
   *  loan): he keeps his place on their registration lists until he is sold or released. */
  startClubs?: string[];
  /** Came through this club's academy. */
  academy: boolean;
  /** Registered with the first team while still young enough for the academy: he plays youth
   *  football when not picked, so the bench doesn't hold him back (academy.ts). */
  dual?: boolean;
  /** Where he was trained, for the homegrown rules (registration.ts): the club and the country
   *  where he spent three seasons between 15 and 21. Missing when not known. */
  trainedAt?: string | null;
  trainedIn?: string | null;
  /** Other nationalities he holds (from the real records, or gained by residence): an EU passport
   *  keeps him off the non-EU quotas (registration.ts). */
  passports?: string[];
  /** Born or trained in the Basque Country: Athletic Club may field him. */
  basque?: boolean;
  /** Academy players: a real youth player (from records or the news) rather than a generated one,
   *  and how much the press talks about him (0 to 3). */
  realYouth?: { level: number; ageEstimated?: boolean };
  captain: boolean;
  /** True for players created by the game (youth intake), false for real players. */
  generated: boolean;
  /** On loan from another club, if any (clubId is then the club he is on loan at). */
  loanFrom: string | null;
  /** While on loan: when it ends and the share of his wage the borrowing club pays (0 to 1). */
  loan?: {
    until: string;
    wageShare: number;
    /** An option to buy (the borrower may take it up) or an obligation, at this fee, when the loan ends (negotiation.ts). */
    buy?: { fee: number; obligation: boolean; exercised?: boolean };
  } | null;
  /**
   * listed: the club will sell · loanListed: the club wants him out on loan ·
   * requested: he has asked to leave · unsettled: unhappy, may ask to leave.
   */
  transferStatus: "none" | "listed" | "loanListed" | "requested" | "unsettled";
  /** Playing time his club promised when he signed, for that season (promises.ts). */
  promise?: { role: "starter" | "rotation"; clubId: string; season: string; from: string; broken?: boolean } | null;
  /** A former club's share of his next fee (negotiation.ts). */
  sellOn?: { clubId: string; share: number } | null;
  /** What his club paid, spread over his first contract for the books (fairplay.ts). */
  book?: { cost: number; from: number; years: number } | null;
  /** Hidden: years by which this player's decline comes later (+) or earlier (-) than usual.
   *  Real players get it from their record (still a regular at 36 means a slow ager). */
  longevity?: number;
  /** Hidden: how well he has settled at his new club this season (settling.ts). */
  settle?: { clubId: string; fit: number; until: string } | null;
  /** Why he is listed or wants out, in plain words ("Surplus at centre-back"). */
  statusReason?: string;
  /** The user's players: his last five match ratings, and when the manager last talked to him (conversations.ts). */
  lastRatings?: number[];
  talkedOn?: string;
  stats: SeasonStats[];
  /** League matches still to sit out for cards. Filled in by the season loop. */
  suspendedMatches?: number;
  /** Yellow cards this season (every 5th brings a one-match ban). */
  seasonYellows?: number;
  /** Overall, potential and value at the end of each season (Phase 7 development). */
  history?: { season: string; clubId: string | null; overall: number; potential: number; value: number }[];
  /** Season the player left the game in (retired or moved abroad). They stay in the world for their records. */
  retired?: string;
  leftFor?: "retirement" | "abroad";
  /** Decided in the spring (development.ts retirementAnnouncements): whether he retires when the
   *  season ends. When he does, it has been announced. */
  retirePlan?: { season: string; retire: boolean };
  /** Where the real numbers came from (for players taken from real data). */
  source?: { fotmobId: number; realRating: number | null; realMinutes: number | null };
}

export interface ClubColors {
  primary: string;   // hex
  secondary: string; // hex, the club's second colour (white or near-black if it has none of its own)
}

export type Formation =
  | "4-3-3" | "4-2-3-1" | "4-4-2" | "4-1-4-1" | "4-4-1-1" | "4-5-1" | "4-3-2-1" | "4-1-2-1-2" | "4-2-2-2" | "4-2-4"
  | "3-5-2" | "3-4-3" | "3-4-2-1" | "3-4-1-2" | "5-3-2" | "5-4-1";

export interface Tactics {
  formation: Formation;
  mentality: "defensive" | "balanced" | "attacking";
  pressing: "low" | "medium" | "high";
  tempo: "slow" | "normal" | "fast";
  width: "narrow" | "normal" | "wide";
}

export interface ClubFinances {
  balance: number;        // cash in euros
  transferBudget: number; // euros available for fees this season
  wageBudget: number;     // euros per week the board allows on wages
  revenueBase: number;    // expected yearly revenue, euros (the board's forecast from Phase 8 on)
  /** Phase 8 fields, filled in when a save starts. */
  ownerWealth?: number;   // 1 (no money) to 5 (state-backed)
  owner?: string;         // who owns the club (club_balance.json), for the Finances screen
  commercial?: number;    // yearly sponsorship and merchandise income, euros
  tier?: number;          // division the club played in last season
  costShare?: number;     // other costs as a share of revenue (fixed per club when the save starts)
  wageShare?: number;     // wages as a share of revenue the board accepts
  plan?: RevenuePlan;     // what the board expects to earn this season, by source
  ledger?: Ledger;        // this season's income and spending so far
  /** `fresh`: started this summer, so the season-end step must not use up a year of it. */
  parachute?: { seasonsLeft: number; amount: number; schedule: number[]; fresh?: boolean };
  /** From the snapshot: a second-division club that was in its country's top flight this many
   *  seasons ago (1 or 2), so its parachute payments are already running when the save starts. */
  relegatedSeasonsAgo?: number;
  /** Bank loans and bonds from the club's latest published balance sheet (not owner loans):
   *  what is still owed, and the yearly repayment with interest (set when the save starts). */
  debt?: { amount: number; payment?: number };
  /** The club's real figures from its latest published accounts (pipeline/data/club_finances.json). */
  real?: RealFinances;
  /** Set from `real` when the save starts: domestic TV money beyond the league's formula (its own
   *  deals, the merit it really earns), for the league it was measured in. */
  tvExtra?: { leagueId: string; amount: number };
  /** Set from `real`: the club's matchday income against the formula's (its prices, hospitality). */
  matchdayFactor?: number;
}

/** A club's published accounts, euros a year. Revenue leaves out player sales; broadcast
 *  includes UEFA prize money (`uefa` where it is known) and any parachute payment. */
export interface RealFinances {
  season: string;
  revenue: number;
  matchday?: number | null;
  broadcast?: number | null;
  commercial?: number | null;
  uefa?: number | null;
  parachute?: number | null;
  europe?: "ucl" | "uel" | "uecl" | null;
  /** All staff costs, as reported. */
  wages?: number | null;
}

export interface Club {
  id: string;
  name: string;
  shortName: string;
  abbrev: string;          // three letters, e.g. "MCI"
  leagueId: string;
  /** Last emergency signing outside a window (transfers/ai.ts: at most one a month). */
  lastEmergencySigning?: string;
  /** How much the manager rotates: a player who played three days ago (or is overworked)
   *  counts this much less when the team is picked. From real minutes (pipeline/rotation.py). */
  rotation?: number;
  country: string;         // country code
  colors: ClubColors;
  badgeUrl: string | null; // remote image; the UI falls back to a monogram
  stadium: string | null;
  capacity: number | null;
  /** The real average home league crowd when the world was built, and the club's reputation then
   *  (FotMob). Matchday income follows it, moved by reputation and the fans' mood. */
  attendance?: { average: number; reputation: number };
  reputation: number;      // 1 to 100, how attractive the club is to players
  /** Hidden: how good the club is at recruiting, about -2 to +2 (settling.ts). */
  recruitment?: number;
  /** Youth academy (academy.ts): rating about 35 to 85 from real records, and real graduates
   *  (player ids) now in the game, best first. */
  academy?: {
    rating: number;
    graduates: string[];
    /** Nationalities of the academy's real youth players and graduates, as shares. */
    nations?: Record<string, number>;
    /** For the rating's drift (academy.ts): the rating the save started with, and the score of
     *  the academy's graduates in the game at that time. */
    base?: number;
    start?: number;
  };
  /** The club's record (legacy.ts): honours points (league titles 1, European Cups 3, fading over
   *  60 years) and standing points (high finishes, fading over 3 years). */
  legacy?: { honours: number; standing: number };
  /** Legacy on the reputation scale: the historical pull a club keeps in a bad season. */
  prestige?: number;
  finances: ClubFinances;
  tactics: Tactics;
  managerName: string | null;
  /** The manager (managers.ts); null for the user's club and while a caretaker is in charge. */
  managerId?: string | null;
  /** The board: the league position it expects this season, and how quick it is to sack (1 = usual). */
  /** The board: its league target, how patient it is, and (when the target was set with games
   *  played) the squad's own rank and the club's place then (expectations.ts). */
  board?: { expected: number; patience: number; squadRank?: number; setAt?: { pos: number; played: number } };
  /** The fans' mood (fans.ts). */
  fans?: FanState;
  /** No manager: a caretaker until the new one arrives. */
  /** A caretaker is in charge until `fillOn`. `approached`: the club has already asked the user. */
  vacancy?: { since: string; fillOn: string; approached?: boolean };
  /** The user's club: extra pull with players from his own reputation (managers.ts). */
  managerPull?: number;
  /** Points added or removed by sanctions this season (negative = deduction). */
  pointsAdjustment: number;
  /** Banned from registering new players until this date (ISO), if any. */
  transferBanUntil: string | null;
  /** Closed books of past seasons (most recent last, at most 10). */
  financeHistory?: Ledger[];
  /** Financial rules: recent checks, allowances and restrictions (fairplay.ts). */
  fairPlay?: FairPlayState;
  /** FotMob ids of the club and of its manager when the snapshot was built. */
  source?: { fotmobId: number; managerFotmobId?: number | null };
  /** ClubElo rating when the snapshot was built (pipeline/europe.py), where the club was matched. */
  elo?: number;
}

export interface League {
  id: string;
  name: string;
  shortName: string;
  country: string;
  tier: number;           // 1 = top division
  clubIds: string[];
  /** Places that qualify for Europe, by competition, as table positions (1-based). */
  europe: { ucl: number[]; uel: number[]; uecl: number[] };
  relegation: number[];   // table positions relegated (1-based)
  source?: { fotmobId: number };
  /** Not played in the game: the clubs from countries outside it that only play in Europe (europe.ts). */
  external?: boolean;
  /** A league that splits late in the season (formats.ts): its groups, top to bottom, once it has. */
  split?: { season: string; groups: string[][] };
  /** A calendar-year league (Norway): the final table of its last finished season, which the
   *  game's season record and the next summer's European places use (formats.ts). */
  final?: { season: string; date: string; table: TableRow[] };
}

/** One team's side of a finished match. */
export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  possession: number;   // percent
  passes: number;
  passAccuracy: number; // percent
  corners: number;
  fouls: number;
  yellow: number;
  red: number;
}

export type MatchEventType =
  | "kickoff" | "goal" | "own_goal" | "penalty_goal" | "penalty_miss"
  | "shot_saved" | "shot_missed" | "shot_blocked" | "woodwork"
  | "yellow" | "red" | "sub" | "injury" | "half_time" | "full_time";

export interface MatchEvent {
  minute: number;
  /** Minutes into added time, e.g. 2 for "45+2" (minute is then 45 or 90). */
  addedTime?: number;
  type: MatchEventType;
  side: "home" | "away" | null;
  playerId: string | null;
  /** Second player: assister for goals, player coming on for subs. */
  otherPlayerId: string | null;
  xg?: number;
  /** Ball position when the event happened, 0 to 100 on each axis (home attacks towards x = 100). */
  x?: number;
  y?: number;
}

export interface PlayerMatchLine {
  playerId: string;
  side: "home" | "away";
  started: boolean;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  keyPasses: number;
  tackles: number;
  interceptions: number;
  saves: number;
  yellow: number;
  red: number;
  rating: number;       // match rating, 3.0 to 10.0
}

export interface MatchResult {
  homeGoals: number;
  awayGoals: number;
  home: TeamMatchStats;
  away: TeamMatchStats;
  events: MatchEvent[];
  players: PlayerMatchLine[];
  /** Injuries picked up in this match: player id and days out. */
  injuries: MatchInjury[];
}

export interface MatchInjury {
  playerId: string;
  days: number;
  description: string;
  type?: InjuryType;
  /** Same injury again soon after coming back. */
  recurrence?: boolean;
}

export interface Fixture {
  id: string;
  competitionId: string; // league id or cup id
  season: string;        // "2026/2027"
  round: number;         // matchweek
  date: string;          // ISO date
  homeId: string;
  awayId: string;
  /** Final score once played, otherwise null. */
  result: { homeGoals: number; awayGoals: number } | null;
  /** True when the result came from real life (Live start), not the game. */
  real: boolean;
}

export interface TableRow {
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

export type NewsCategory = "results" | "transfers" | "rumours" | "club" | "real-world" | "injuries" | "board";

export interface NewsItem {
  id: string;
  date: string;          // ISO game date
  category: NewsCategory;
  headline: string;
  body: string;
  clubIds: string[];
  playerIds: string[];
  /** For real-world items: the outside article this came from. */
  sourceUrl?: string;
  sourceName?: string;
  importance: 1 | 2 | 3; // 3 = lead story
  /** False: a board or club story the inbox doesn't repeat (it has its own message). */
  inbox?: boolean;
}

export type StartMode = "season-start" | "live";

/** Save-level settings and progress. One per save. */
export interface SaveMeta {
  id: string;
  name: string;
  userClubId: string;
  startMode: StartMode;
  season: string;        // current season, "2026/2027"
  date: string;          // current game date
  createdAt: string;     // real-world timestamp
  worldVersion: string;  // which world snapshot the save started from
  seed: number;          // random seed, so a save can be reproduced
  /** The user's own manager (managers.ts), when he made one; older saves have none. */
  userManagerId?: string;
  /** The user's board can sack him. */
  sackable?: boolean;
  /** Chosen when the save starts (difficulty.ts); older saves are normal. */
  difficulty?: "easy" | "normal" | "hard";
  /** Sacked and choosing a new job: the club he left and the clubs offering him one. */
  sacked?: { date: string; clubId: string; offers: string[] } | null;
}

/** The real-world snapshot the pipeline produces (public/data/world.json). */
/** A player as the snapshot ships him: the live ratings, plus his ratings as they stood when the
 *  season began (used by Start of Season saves, which must not know this season's form). */
export interface SnapshotPlayer extends Player {
  seasonStart?: { attrs: Attributes; potential: number; value: number };
}

export interface WorldSnapshot {
  version: string;       // e.g. "2026-12-10"
  generatedAt: string;   // ISO timestamp
  season: string;        // "2026/2027"
  seasonStart: string;   // ISO date of the first matchday
  seasonEnd: string;     // ISO date of the last matchday
  leagues: League[];
  clubs: Club[];
  /** Players with attributes but without overall: the game computes overall from attrs. */
  players: SnapshotPlayer[];
  /** Every league fixture of the season with real dates. Results filled for matches already played. */
  fixtures: Fixture[];
  /** The real table as of `version`, per league id. Used by the Live start. */
  tables: Record<string, TableRow[]>;
  /** Real points adjustments already in force at snapshot time, per club id. */
  adjustments: Record<string, number>;
  /** Real academy players (pipeline/youth.py): academies start with these, then generated ones. */
  youth?: SnapshotYouth[];
  /** This season's European competitions as they really stand (pipeline/europe.py). */
  europe?: SnapshotEurope;
}

/** The real Champions League, Europa League and Conference League of the snapshot's season. */
export interface SnapshotEurope {
  season: string;
  competitions: Partial<Record<"ucl" | "uel" | "uecl", {
    clubs: string[];
    fixtures: { round: number; date: string; homeId: string; awayId: string; result: { homeGoals: number; awayGoals: number } | null }[];
  }>>;
  /** UEFA's knockout calendar for the season: the Wednesday of each week (two per two-legged round), and the finals. */
  calendar?: { playoff: string[]; r16: string[]; quarters: string[]; semis: string[]; finals: Record<"ucl" | "uel" | "uecl", string> };
  /** Clubs from countries outside the game, playing only European football. */
  others: {
    id: string; fotmobId: number; name: string; shortName: string; badgeUrl: string; country: string | null; elo: number | null; entered: string;
    colors?: { primary: string; secondary: string }; stadium?: string | null; capacity?: number | null;
  }[];
  /** Their real squads, rated on the game's scale (pipeline/build_world.py place_guests). */
  players?: SnapshotPlayer[];
  /** The Super Cup at the start of the season: last season's Champions League and Europa League winners. */
  superCup?: { homeId: string; awayId: string; date: string; result?: { homeGoals: number; awayGoals: number } | null };
}

export interface SnapshotYouth {
  id: string;
  name: string;
  birthDate: string;
  nationality: string;
  position: Position | null;
  height: number | null;
  clubId: string;
  /** 0 = in the records only; 1 to 3 = prospect, highly rated, wonderkid in the news. */
  level: number;
  debuted?: boolean;
  basque?: boolean;
  ageEstimated?: boolean;
}

export type Restriction = "laliga-limit" | "saldo-zero" | "dncg-supervision" | "dncg-ban";

/** One season checked against the financial rules (fairplay.ts). */
export interface FairPlayCheck {
  season: string;
  /** League the club played in that season. */
  leagueId: string;
  /** Football revenue (not counting owner money or fees), euros. */
  revenue: number;
  /** Wages plus amortisation, euros. */
  squadCost: number;
  /** Profit on player sales, euros. */
  saleProfit: number;
  /** The season's result on the rules' books (negative = loss), euros. */
  result: number;
  /** What the rules said. */
  outcome: string;
  points?: number;
  fine?: number;
}

export interface FairPlayState {
  /** Latest checks, oldest first (at most 6). */
  checks: FairPlayCheck[];
  /** England: the squad cost allowance left, as a share of revenue. */
  allowance?: number;
  /** UEFA: suspended fine that falls due on a second breach. */
  suspendedFine?: number;
  /** A market restriction for the season named; `reinvest` is the share of sale fees that may be spent. */
  restriction?: { kind: Restriction; season: string; reinvest: number } | null;
  /** Earliest season a breach can be judged again (seasons already punished don't count twice). */
  countFrom?: string;
  /** Last season the club went into administration. */
  administration?: string;
  /** Season the owners spent money the club doesn't have. */
  gamble?: string;
  /** Computer clubs: profit to raise from sales this summer to stay inside the rules, euros. */
  sell?: number;
}
