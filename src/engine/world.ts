/**
 * The game world: everything one save contains, held in memory while you play.
 *
 * A save is stored as one GameWorld object (see src/db). Keeping the whole world in
 * one object makes saving, exporting to a file and (later) cloud saves simple: it is
 * a single JSON document.
 */
import type { Competition } from "./competitions";
import type { Move } from "./pyramid";
import type { ClubRegistration } from "./registration";
import type {
  Club, Fixture, League, MatchEvent, NewsItem, Player, SaveMeta, TableRow, TeamMatchStats,
} from "./types";
import type { TransferOffer, TransferRecord } from "./transfers/market";
import type { Negotiation, Payment } from "./transfers/negotiation";
import type { InboxMessage, SeasonReview } from "./inbox";
import type { Manager, ManagerMove } from "./managers";
import type { Rumour } from "./rumours";
import type { TalkRecord } from "./conversations";

/** What we keep about a finished match. Full detail is kept only for the user's matches. */
export interface MatchSummary {
  fixtureId: string;
  homeGoals: number;
  awayGoals: number;
  home: TeamMatchStats;
  away: TeamMatchStats;
  /** Goals, cards, subs and injuries only. */
  keyEvents: MatchEvent[];
  /** Player id → match rating, for the players who featured. */
  ratings: Record<string, number>;
  /** Starting XIs (player ids), for match pages. */
  lineups?: { home: string[]; away: string[] };
}

/** One finished season, kept for the club and league history pages. */
export interface SeasonRecord {
  season: string;
  tables: Record<string, TableRow[]>;
  champions: Record<string, string>;   // league id → club id
  topScorers: Record<string, { playerId: string; goals: number }[]>;
  userFinish: number | null;
  /** Cup and European winners (Phase 12): competition id → club id. */
  cups?: Record<string, string>;
  /** Clubs promoted and relegated at the end of the season (Phase 12). */
  moves?: Move[];
}

/** A line-up the user has chosen: player per formation slot, then the bench. */
export interface UserLineup {
  starters: string[]; // 11 player ids in formation-slot order
  bench: string[];
}

export interface GameWorld {
  meta: SaveMeta;
  /** National teams and their competitions (international.ts). */
  intl?: import("./international").IntlState;
  /** The user's applications and the clubs that came to him (careers.ts). */
  jobLeads?: import("./careers").JobLead[];
  leagues: League[];
  clubs: Record<string, Club>;
  players: Record<string, Player>;
  /** Fixtures of the current season, all competitions, sorted by date. */
  fixtures: Fixture[];
  results: Record<string, MatchSummary>;
  news: NewsItem[];
  history: SeasonRecord[];
  userLineup: UserLineup | null;
  /** Counter for ids of generated players and news items. */
  nextId: number;
  /** Cups, the Champions League and play-offs (Phase 12), this season's and past seasons'. */
  competitions?: Competition[];
  /** Real-world events (Phase 11) already applied to this save, so none is applied twice. */
  appliedEvents: string[];
  /** Academy prospects (15 to 20), by id: outside every first-team squad until promoted (academy.ts). */
  prospects?: Record<string, Player>;
  /** The rating scale the save started on: overall of the k-th best player at a club, at the
   *  ranks in SCALE_RANKS (development.ts). Each summer ratings are pulled back towards it. */
  ratingScale?: number[];
  /** Players the user is tracking (Phase 6 scouting). */
  shortlist?: string[];
  /** Transfer rumours the papers ran (rumours.ts), most recent last. */
  rumours?: Rumour[];
  /** Bids made by or to the user (Phase 9). */
  offers?: TransferOffer[];
  /** The user's transfer and contract talks (negotiation.ts). */
  negotiations?: Negotiation[];
  /** Instalments and add-ons still to be paid between clubs (negotiation.ts). */
  payments?: Payment[];
  /** Every completed move, most recent last (Phase 9; the oldest are dropped after 3,000). */
  transfers?: TransferRecord[];
  /** Start date of the last transfer window in which computer clubs reviewed their squads. */
  lastSquadReview?: string;
  /** Each club's league and Champions League lists (registration.ts). */
  registration?: Record<string, ClubRegistration>;
  /** When the starting squads were recorded (registration.ts recordStartingSquads). */
  startSquads?: string;
  /** Every manager in the game, employed or free, by id (managers.ts). */
  managers?: Record<string, Manager>;
  /** Sackings and appointments, oldest first. */
  managerMoves?: ManagerMove[];
  /** The user's training: intensity and each player's plan (training.ts). */
  training?: import("./training").TrainingState;
  /** The manager's inbox, newest first (inbox.ts). */
  inbox?: InboxMessage[];
  /** The user's talks with his players and squad meetings, latest first, and the last meeting (conversations.ts). */
  talks?: TalkRecord[];
  /** This season's Mondays: the board's confidence and the fans' mood at the user's club (managers.ts logBoard). */
  /** Press conferences (press.ts). */
  press?: import("./press").PressState;
  boardLog?: { season: string; date: string; confidence: number; fans: number | null; clubId: string }[];
  teamTalkOn?: string;
  /** The user's club, one review per finished season (inbox.ts). */
  reviews?: SeasonReview[];
  /** Outcome of the user's last market action (bid, renewal, release), for the screen to show. */
  /** The answer to the user's last action; `loan` marks loan talks, shown in their own panel. */
  notice?: { ok: boolean; text: string; playerId?: string; loan?: boolean; budget?: boolean };
  /** The user's requests to the board for more money (budgets.ts), oldest first. */
  boardRequests?: import("./budgets").BoardRequest[];
  /** The user's standing with his board as last reported (managers.ts watchBoard): 0 secure to 3 on the line. */
  boardWatch?: { season: string; level: number };
}

/** The leagues the game plays: not the clubs from outside it, who only play in Europe (europe.ts). */
export function playedLeagues(world: Pick<GameWorld, "leagues">): League[] {
  return world.leagues.filter((l) => !l.external);
}

/** A club from outside the game's leagues (it plays only in Europe, and doesn't buy). */
export function isExternalClub(world: GameWorld, clubId: string): boolean {
  const leagueId = world.clubs[clubId]?.leagueId;
  return !!world.leagues.find((l) => l.id === leagueId)?.external;
}

export function leagueOf(world: GameWorld, clubId: string): League | undefined {
  const leagueId = world.clubs[clubId]?.leagueId;
  return world.leagues.find((l) => l.id === leagueId);
}

export function squadOf(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === clubId);
}

export function newId(world: GameWorld, prefix: string): string {
  world.nextId += 1;
  return `${prefix}${world.nextId}`;
}
