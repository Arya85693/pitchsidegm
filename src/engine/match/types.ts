/**
 * Types used only inside the match engine (and by the match viewer that draws it).
 * The finished match is reported with the shared MatchResult type from ../types.
 */
import type { Attributes, InjuryType, MatchEvent, MatchInjury, Position, Tactics } from "../types";
import type { Rng } from "../rng";

export type Side = "home" | "away";

/** What the engine needs to know about a player for one match. */
export interface MatchPlayerInput {
  id: string;
  name?: string;
  attrs: Attributes;
  positions: Position[];
  condition: number; // 0 to 100 at kick-off
  morale: number;    // 0 to 100
  /** Hidden form: how well he has settled and the club's spirit. 1 = as rated. */
  form?: number;
  /** Injury risk today (injuries.ts injuryRisk): 1 = typical. Missing = typical. */
  risk?: InjuryRisk;
}

/** How likely a player is to get hurt today, and for how long, against a typical player. */
export interface InjuryRisk {
  /** Hurt in a tackle or a foul. */
  contact: number;
  /** A muscle or joint giving way with no contact (fatigue raises it in the match). */
  muscle: number;
  /** Lay-off length (older players take longer to come back). */
  layoff: number;
  /** Recently back from this injury: a new one is often the same again. */
  reinjury?: { type: InjuryType; share: number } | null;
}

/** One side's team sheet: the XI in formation-slot order, the bench and the tactics. */
/** How a club plays beyond its tactics, 0 to 1 each, measured from its real games (managers.ts). */
export interface TeamStyle {
  possession: number;
  directness: number;
  pressing: number;
}

export interface TeamSheet {
  clubId: string;
  tactics: Tactics;
  /** The manager's measured style, for a computer club (none for the user's side). */
  style?: TeamStyle;
  /** A computer manager who changes his tactics as the match goes (plan.ts): how pragmatic he is.
   *  None for the user's side. */
  adapt?: { pragmatism: number };
  /** Exactly 11 players, in the slot order of FORMATIONS[tactics.formation]. */
  starters: MatchPlayerInput[];
  bench: MatchPlayerInput[];
  penaltyTakerId?: string;
  setPieceTakerId?: string;
  /** A league's limit on foreign players (registration.ts PITCH_LIMITS): at most `max` of `ids` on the pitch at once, or (`appear`) taking part at all. */
  limit?: PitchLimit;
}

export interface PitchLimit {
  ids: string[];
  max: number;
  appear?: boolean;
  /** What they are called, for the reason a substitution is refused ("non-EU players"). */
  label: string;
}

export interface MatchInput {
  home: TeamSheet;
  away: TeamSheet;
  seed: number;
  /** Neutral ground: no home advantage. */
  neutral?: boolean;
  /** Fractional boost to home players' effective attributes. Default TUNING.homeAdvantage. */
  homeAdvantage?: number;
  /** Let the engine make substitutions for a side. Default true for both. */
  autoSubs?: { home: boolean; away: boolean };
  /** Substitutions allowed per side. Default 5. */
  maxSubs?: number;
}

/** Per-player counters gathered during the match (turned into a PlayerMatchLine at the end). */
export interface PlayerCounters {
  passes: number;
  passesCompleted: number;
  keyPasses: number;
  dribbles: number;
  dribblesWon: number;
  dispossessed: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  goals: number;
  assists: number;
  tackles: number;
  interceptions: number;
  clearances: number;
  aerialsWon: number;
  fouls: number;
  saves: number;
  goalsConceded: number;
  errors: number;
  /** Times an opponent dribbled past him: how he is faring in his own duels. */
  beaten: number;
}

export interface MatchPlayer {
  id: string;
  name: string;
  side: Side;
  attrs: Attributes;
  positions: Position[];
  /** Position of the slot currently filled (null on the bench). */
  role: Position | null;
  /** Formation slot index currently filled (-1 on the bench). */
  slot: number;
  /** Base spot of the slot in the team's attack frame. */
  baseX: number;
  baseY: number;
  condition: number;
  morale: number;
  /** Hidden form at kick-off (1 = as rated). */
  form: number;
  /** Multiplier applied to every attribute this tick: condition, morale, home advantage, position. */
  mult: number;
  /** How well he suits the role he is playing (1 = his own position), and the role it was worked out for. */
  fit?: number;
  fitRole?: Position | null;
  onPitch: boolean;
  started: boolean;
  /** Match second the player came on (0 for starters), -1 if never played. */
  enteredAt: number;
  /** Match second the player went off (subbed, sent off, injured), or -1. */
  leftAt: number;
  yellow: number;
  red: boolean;
  injured: boolean;
  risk: InjuryRisk;
  /** Current spot on the pitch, absolute frame (home attacks towards x = 100). */
  x: number;
  y: number;
  c: PlayerCounters;
}

export interface TeamState {
  side: Side;
  clubId: string;
  /** Average passing of the starting outfielders: the better passing side keeps the ball. */
  passingLevel: number;
  tactics: Tactics;
  style: TeamStyle | null;
  /** A computer manager's plan for the match, which he changes for the score (plan.ts). */
  plan?: { tactics: Tactics; pragmatism: number };
  /** Everyone named on the team sheet: starters first, then the bench. */
  players: MatchPlayer[];
  /** Players currently on the pitch (kept in sync with players[].onPitch). */
  pitch: MatchPlayer[];
  subsUsed: number;
  subWindows: number;
  /** Match minute of the last substitution (a new minute opens a new window). */
  lastSubMinute: number;
  /** Last automatic-substitution checkpoint already handled (58, 68, 76, 84). */
  lastSubCheck: number;
  autoSubs: boolean;
  penaltyTakerId?: string;
  setPieceTakerId?: string;
  limit?: PitchLimit;
  goals: number;
  shots: number;
  shotsOnTarget: number;
  xg: number;
  possessionSeconds: number;
  passes: number;
  passesCompleted: number;
  corners: number;
  fouls: number;
  yellow: number;
  red: number;
}

export type ActionType =
  | "kickoff" | "short_pass" | "long_pass" | "through_ball" | "dribble" | "cross"
  | "shot" | "header" | "hold" | "clearance" | "corner" | "free_kick" | "penalty" | "goal_kick";

/** What happened on the last tick, so a viewer can animate the ball from `from` to `to`. */
export interface ActionInfo {
  type: ActionType;
  side: Side;
  playerId: string;
  targetId: string | null;
  from: { x: number; y: number };
  to: { x: number; y: number };
  success: boolean;
  /** Game seconds the action took. */
  seconds: number;
  /** Short text for a commentary line, e.g. "Saka beats his man". */
  text: string;
}

export type Restart =
  | { kind: "kickoff"; side: Side }
  | { kind: "goal_kick"; side: Side }
  | { kind: "corner"; side: Side; top: boolean }
  | { kind: "free_kick"; side: Side; ax: number; ay: number }
  | { kind: "penalty"; side: Side };

export type MatchPhase = "first_half" | "half_time" | "second_half" | "full_time";

export interface MatchState {
  home: TeamState;
  away: TeamState;
  rng: Rng;
  phase: MatchPhase;
  half: 1 | 2;
  /** Seconds played in the current half, including added time. */
  clock: number;
  /** Total seconds played in the match so far. */
  elapsed: number;
  /** Added time for each half in seconds (decided when the half reaches 45:00). */
  added: [number, number];
  ball: { x: number; y: number };
  possession: Side;
  carrierId: string | null;
  restart: Restart | null;
  /** Who kicked off the first half (the other side kicks off the second). */
  firstKickoff: Side;
  /** Last completed pass by the side in possession, for assists and key passes. */
  lastPass: { playerId: string; side: Side; through: boolean } | null;
  events: MatchEvent[];
  lastAction: ActionInfo | null;
  tick: number;
  homeAdvantage: number;
  maxSubs: number;
  /** -100 (away on top) to +100 (home on top): recent territory and threat. */
  momentum: number;
  injuries: MatchInjury[];
  /** Goals, cards, subs and injuries this half: each adds to the added time. */
  stoppageCredit: number;
  /** A defender who just lost the ball near his own goal; blamed if a goal follows quickly. */
  errorCandidate: { playerId: string; side: Side; tick: number } | null;
}

export interface StepResult {
  events: MatchEvent[];
  action: ActionInfo | null;
}
