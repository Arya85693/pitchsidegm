/**
 * Messages between the page and the simulation worker.
 *
 * The worker owns the live GameWorld. The page sends commands; after each one the
 * worker replies with the updated world, which React then displays.
 */
import type { NewGameOptions, SimulatedMatch } from "../engine/season";
import type { Tactics } from "../engine/types";
import type { GameWorld, UserLineup } from "../engine/world";
import type { BidInput } from "../engine/transfers/market";

export type PlayMode =
  | "day"          // one day
  | "toMatchday"   // until the user's next match day (stops before kick-off)
  | "week"         // seven days
  | "toSeasonEnd"  // until every fixture is played
  | "toWindow"     // until the next transfer window opens (1 June or 1 January)
  | "toDeadline";  // until deadline day of the current or next window (31 August or 31 January)

export type Command =
  | { type: "new"; snapshotUrl: string; options: NewGameOptions }
  | { type: "load"; saveId: string }
  | { type: "loadWorld"; world: GameWorld }
  | { type: "play"; mode: PlayMode }
  /** Play today's matches, using a result the user watched live for their own fixture. */
  | { type: "playUserMatch"; fixtureId: string; watched?: SimulatedMatch }
  | { type: "setLineup"; lineup: UserLineup | null }
  | { type: "setTactics"; tactics: Tactics }
  | { type: "rename"; name: string }
  | { type: "toggleShortlist"; playerId: string }
  /** Phase 9: the transfer market. */
  | { type: "bid"; bid: BidInput }
  | { type: "respondOffer"; offerId: string; accept: boolean }
  | { type: "renew"; playerId: string; wage: number; years: number }
  | { type: "release"; playerId: string }
  /** The youth academy: move a prospect into the first team, or let him go. */
  | { type: "promoteProspect"; playerId: string }
  | { type: "releaseProspect"; playerId: string }
  | { type: "setListed"; playerId: string; listed: boolean; kind?: "listed" | "loanListed" }
  /** Ask to borrow a player, paying this share (0.25–1) of his wages. */
  | { type: "loanBid"; playerId: string; wageShare: number }
  | { type: "save" }
  | { type: "close" }
  /** Close the open save and delete it from this browser. */
  | { type: "deleteOpen" };

export type Reply =
  | { type: "world"; requestId: number; world: GameWorld | null }
  | { type: "progress"; requestId: number; date: string }
  | { type: "error"; requestId: number; message: string };

export interface Envelope {
  requestId: number;
  command: Command;
}
