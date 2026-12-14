/**
 * Messages between the page and the simulation worker.
 *
 * The worker owns the live GameWorld. The page sends commands; after each one the
 * worker replies with the updated world, which React then displays.
 */
import type { NewGameOptions, SimulatedMatch } from "../engine/season";
import type { Position, Tactics } from "../engine/types";
import type { TrainingFocus, TrainingIntensity } from "../engine/training";
import type { PlayerTalk, TeamTalk } from "../engine/conversations";
import type { GameWorld, UserLineup } from "../engine/world";
import type { BidInput } from "../engine/transfers/market";
import type { DealPackage, LoanOffer, PersonalTerms } from "../engine/transfers/negotiation";

export type PlayMode =
  | "day"          // one day
  | "toMatchday"   // until the user's next match day (stops before kick-off)
  | "week"         // seven days
  | "toSeasonEnd"  // until every fixture is played
  | "toWindow"     // until the next transfer window opens (1 June or 1 January)
  | "toDeadline"   // until deadline day of the current or next window (31 August or 31 January)
  | "toDate";      // until the morning of `until` (the calendar); your matches on the way are quick-simmed

export type Command =
  | { type: "new"; snapshotUrl: string; options: NewGameOptions }
  | { type: "load"; saveId: string }
  | { type: "loadWorld"; world: GameWorld }
  | { type: "play"; mode: PlayMode; until?: string }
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
  /** Sacked: take one of the jobs offered. */
  | { type: "takeJob"; clubId: string }
  /** In work: apply for a vacancy, or answer a club's offer. */
  | { type: "applyJob"; clubId: string }
  | { type: "answerJob"; clubId: string; accept: boolean }
  | { type: "release"; playerId: string }
  /** The youth academy: move a prospect into the first team, or let him go. */
  | { type: "promoteProspect"; playerId: string }
  | { type: "releaseProspect"; playerId: string }
  /** Split time: a prospect joins the first-team squad but keeps playing for the academy; or a young player goes back down. */
  | { type: "dualRegister"; playerId: string }
  | { type: "sendToAcademy"; playerId: string }
  | { type: "setDual"; playerId: string; on: boolean }
  | { type: "readInbox"; ids: string[] | "all" }
  | { type: "setListed"; playerId: string; listed: boolean; kind?: "listed" | "loanListed" }
  /** Ask to borrow a player, paying this share (0.25–1) of his wages. */
  | { type: "openLoanTalks"; playerId: string }
  | { type: "loanOffer"; negId: string; offer: LoanOffer }
  | { type: "exerciseOption"; playerId: string }
  /** Budgets (budgets.ts): move money between them (euros a week into wages), or ask the board for more. */
  | { type: "moveBudget"; weekly: number }
  | { type: "trainingIntensity"; intensity: TrainingIntensity }
  | { type: "trainingPlan"; playerId: string; focus: TrainingFocus; learn: Position | null }
  | { type: "talkPlayer"; playerId: string; talk: PlayerTalk }
  | { type: "teamTalk"; talk: TeamTalk }
  | { type: "answerPress"; question: number; answer: number }
  | { type: "askBoard"; kind: "transfer" | "wage"; amount: number }
  /** Negotiations (negotiation.ts): open talks, bid a fee package, offer terms, walk away. */
  | { type: "openTalks"; playerId: string }
  | { type: "bidFee"; negId: string; pkg: DealPackage }
  | { type: "offerTerms"; negId: string; terms: PersonalTerms }
  | { type: "walkAway"; negId: string }
  /** Name a price for a computer club's bid for one of the user's players. */
  | { type: "counterOffer"; offerId: string; fee: number }
  | { type: "save" }
  | { type: "close" }
  /** Close the open save and delete it from this browser. */
  | { type: "deleteOpen" }
  /** Stop the simulation in progress after the day it is playing (not queued; no reply). */
  | { type: "stop" };

export type Reply =
  | { type: "world"; requestId: number; world: GameWorld | null }
  | { type: "progress"; requestId: number; date: string }
  /** The world so far, during a long simulation, so the screens follow along. */
  | { type: "snapshot"; requestId: number; world: GameWorld }
  | { type: "error"; requestId: number; message: string };

export interface Envelope {
  requestId: number;
  command: Command;
}
