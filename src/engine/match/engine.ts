/**
 * PitchsideGM match engine.
 *
 * A match is a state machine. createMatch() builds the state, step() plays one action
 * (a pass, a dribble, a shot, a restart...) and moves the clock on by the seconds that
 * action takes. simulateToEnd() calls step() until full time, and finalize() turns the
 * state into a MatchResult.
 *
 * Coordinates
 *   Absolute frame: x 0..100 along the pitch, y 0..100 across it. Home attacks x = 100.
 *   Attack frame of a side: the same pitch turned so that side attacks x = 100.
 *   For home the two frames are equal. For away the pitch is rotated 180 degrees:
 *   (x, y) -> (100 - x, 100 - y). The transform is its own inverse, so fx/fy convert
 *   both ways. All football logic is written in the attack frame of the side on the ball.
 *   One unit of x is 1.05 m and one unit of y is 0.68 m (a 105 x 68 m pitch).
 *
 * Everything random goes through state.rng (seeded), so a match replays exactly.
 */
import type {
  Attributes, MatchEvent, MatchEventType, MatchResult, PlayerMatchLine, Position, Tactics,
  TeamMatchStats,
} from "../types";
import { POSITION_GROUP } from "../types";
import { ratingInPosition, overallAt } from "../ratings";
import { chance, createRng, int, next, normal, range, weightedIndex } from "../rng";
import { FORMATION_BALANCE, FORMATIONS } from "./formations";
import { inMatchTactics } from "./plan";
import { decisionOdds } from "./decisions";
import { passWeight } from "./passes";
import { INJURY_TUNING, musclePerMinute, playsThrough, rollInjury, type InjuryCause } from "../injuries";
import type {
  ActionInfo, ActionType, MatchInput, MatchPlayer, MatchPlayerInput, MatchState, PlayerCounters,
  Side, StepResult, TeamSheet, TeamState,
} from "./types";

const HALF_SECONDS = 45 * 60;

/**
 * Every number that shapes how matches play out. Changing these changes the league's
 * goals per game, draw rate, shot counts and so on: scripts/calibrate-match.ts checks
 * them against real top-five-league averages.
 */
export const TUNING = {
  /** Out of position: this share of the drop in his rating there reaches his play (a full-back at
   *  centre-back plays about 4% below himself, a defender in midfield about 12%). */
  outOfPosition: 0.5,
  /** Home players' attributes are multiplied by 1 + this. */
  homeAdvantage: 0.05,
  /** How much of an attribute gap reaches the dice (see eff). 1 = all of it. Raised a little with
   *  the passing and take-on coefficients so the better side wins more (+8 overall: 49%, was 45%).
   *  Pushed further (0.8) the champions improved but the weakest promoted sides finished on 2 to 6
   *  points (real last place: 15 to 30). */
  spread: 0.72,
  /** Attribute multiplier from morale: 1 - this/2 at 0 morale, 1 + this/2 at 100. */
  moraleWeight: 0.06,
  /** The score changes how sides play: the side in front eases off and the side behind pushes,
   *  each by this share of its level, so leads are less safe and more games end level. Without
   *  it a side in front played on as hard as ever: 21% draws in a season (real ~25%), and
   *  champions racked up too many wins. Kept small: at 0.03 it also flattened the gap between
   *  strong and weak sides. */
  gameState: 0.01,
  /** Seconds of game time each action uses. */
  secs: {
    short_pass: 3.1, long_pass: 4.6, through_ball: 4.2, dribble: 4.2, hold: 3.6, cross: 4.6,
    goal: 50, shot_dead: 28, foul: 22, card: 25, corner: 25, goal_kick: 20, sub: 25, injury: 60,
  },
  pass: {
    short_pass: 0.98, long_pass: 0.66, through_ball: 0.48,
    passingCoef: 0.0035,   // per attribute point of the passer's passing above 65
    visionCoef: 0.003,     // per point of vision (long and through balls)
    defCoef: 0.0035,       // per point of the nearest defender's positioning above 65
    pressure: 0.08,        // taken off at full pressure
    finalThird: 0.03,      // harder to find a man in the final third
    box: 0.65,             // and a pass into the box gets through this share as often (real: 37%, StatsBomb)
    offsideShare: 0.3,     // share of failed through balls that are flagged offside
  },
  dribble: {
    bias: 0.05,            // logistic intercept: equal players win ~51% of take-ons
    scale: 15,             // attribute points per logistic unit
    pressure: 0.35,
    foul: 0.21,            // a lost duel is a foul this often outside the box
    foulInBox: 0.12,       // a lost take-on in the box (real: about 0.27 penalties a match)
  },
  cross: {
    base: 0.27,            // share of open-play crosses that find an attacker
    coef: 0.005,
    aerialScale: 16,
    aerialBias: -0.15,     // defenders attack the ball facing it
    headerShare: 0.6,      // won headers that become shots (the rest are knock-downs)
    cornerOnFail: 0.26,
    cornerDelivery: 0.6,   // corners that reach the six-yard area
    cbOnCorners: 3,        // centre-backs' weight as a corner target (real CBs: ~0.5 shots a game)
  },
  /** How deep a side defends: +1 for a defensive mentality, -1 attacking, and `press` more for a
   *  low press. A deep block leaves no space in behind and crowds the box, so
   *  final-third passes and open-play chances against it are worse; a side pushed up leaves room
   *  for the counter. Balanced with a medium press is 0, the calibrated match. */
  block: { press: 1, pass: 0.05, through: 0.08, shot: 0.12, pushed: 1.6 },
  shot: {
    finishScale: 130,      // finishing minus goalkeeping, points per factor e
    pressure: 0.21,        // xG taken off at full pressure
    breakaway: 1.15,       // shots right after a through ball are cleaner chances
    header: 0.6,
    block: 0.24,
    onTarget: 0.33,        // non-goal, unblocked shots that still hit the target
    woodwork: 0.06,
    parryCorner: 0.3,
    rebound: 0.08,
  },
  card: { yellow: 0.195, red: 0.0016 },
  /** Off-the-ball movement when attacking (see updatePositions). */
  runs: {
    midfield: 0.75,        // how far CM/wide midfielders push on into the box
    attackingMid: 0.5,     // and the No. 10, who mostly arrives at the edge of the box
    wingerInside: 0.55,    // how far wide forwards come inside near the box
    strikerShort: 0.4,     // share of the time a striker comes short to the ball
    wingerAhead: 5,        // and stays this far ahead of the ball, to receive it down the line
    wingerWidth: 38,       // how wide (from the middle) the ball-side winger stays
    overlap: 3,            // how far past the ball the ball-side full-back overlaps (half the time)
    fullback: 0.5,         // how far full-backs overlap
    wideMaxX: 95,          // how far up wide players get (the byline); others stop at 89
    outside: 0.55,         // wide dribbles in the final third that go down the line, not inside
  },
  /** How compact a side is: its formation's lines are drawn in towards `anchor` (pitch units) by these
   *  shares, and its width scaled. Measured on real tracking data (SkillCorner, 10 fps), a side is about
   *  29 m from back to front and 34 m wide without the ball, 34 m long and 43 m wide with it; the
   *  formation drawn as it is would be 53 m long. */
  shape: { anchor: 45, inPoss: 0.66, outPoss: 0.56, widthInPoss: 0.88, widthOutPoss: 0.7 },
  /** What a player on the ball chooses comes from the learned decision model (decisions.ts):
   *  odds learned from 1.9 million real decisions (StatsBomb open data), by where he is, his
   *  position, the pressure on him and the score. These turn the odds into weights beside "hold"
   *  (keeping the ball, which isn't a real-match event), and fit each choice's overall rate to the
   *  engine's steps, which are coarser than real touches. */
  decisions: { scale: 86, short_pass: 1, long_pass: 1, through_ball: 1, dribble: 1, cross: 4, shot: 1.45, shotOutside: 1.6,
    boxShot: { ST: 0.55, CM: 1.2, DM: 1.2, AM: 0.6, LW: 1.8, RW: 1.8, LM: 1.8, RM: 1.8 } as Partial<Record<Position, number>>,
    // Outside the box: a striker who comes short lays it off rather than shooting (real strikers
    // take 22% of their shots from outside the box; StatsBomb). A No. 10 shot from distance twice
    // as often as a real one (5 shots a game; real ~2.5), and the wingers too little.
    outsideShot: { ST: 0.4, AM: 0.25, CM: 0.8, LW: 1.3, RW: 1.3, LM: 1.3, RM: 1.3 } as Partial<Record<Position, number>> },
  /** Carrying the ball before deciding, as real players do before 64% of their passes and shots
   *  (StatsBomb open data, 250 matches): metres forward (mean and spread) and across, by how far up
   *  the pitch he is (x bands as `carry.bands`). */
  /** Marking near goal: with the ball in the final third, defenders pick up the attackers in and
   *  around their box and stand goal-side of each, this many metres off. Real attackers in the box
   *  have the nearest opponent a median 2.3 m away (StatsBomb 360 frames); zonal shape alone left 4.5 m. */
  boxMarking: { from: 66, inside: 80, gap: 2.3 },
  // Centre-backs live on the striker: a ball into him in the box is picked less often than the
  // open space suggests (real strikers get 28% of a team's box touches, the engine's had half).
  strikerInBox: 0.4,
  /** A computer club's measured style (0 to 1, 0.5 average) tilting its choices on top of its
   *  tactics: exp(k x (style - 0.5)) on holding, short and long passes and through balls, and the
   *  press it puts on the ball in the opponent's half. */
  style: { hold: 1.2, short: 0.5, long: 0.9, through: 0.7, press: 1.0, pull: 0.3 },
  carry: {
    share: 0.64,
    secs: 1.0,             // seconds a carry takes
    bands: [15, 30, 45, 55, 66, 75, 84, 92],
    forward: [2.4, 3.1, 2.6, 2.3, 2.2, 2.0, 1.8, 1.3, -0.1],
    spread: [5.7, 7.4, 6.7, 6.4, 6.2, 5.6, 5.1, 4.0, 3.0],
    across: [3.1, 2.9, 2.7, 2.7, 2.5, 2.6, 2.6, 2.4, 2.1],
  },
  /** Shot weight is divided by 1 + this x shots the player has already taken in the match: a
   *  side's main scorer gets marked closer, so goals spread round the team (real top scorers: ~30%). */
  marking: 1.2,
  /** Chance per open-play action that the press ends in a foul (scaled by pressure). */
  pressFoul: 0.017,
  pressFoulInBox: 0.32,  // share of that in the box, where defenders are careful
  /** Condition lost per minute by a player with 65 stamina at normal tempo and pressing. */
  fatiguePerMin: 0.24,
};

// ---------------------------------------------------------------- helpers

const fx = (side: Side, x: number) => (side === "home" ? x : 100 - x);
const fy = (side: Side, y: number) => (side === "home" ? y : 100 - y);
const other = (side: Side): Side => (side === "home" ? "away" : "home");
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function team(s: MatchState, side: Side): TeamState {
  return side === "home" ? s.home : s.away;
}

/**
 * A player's working value for one attribute right now. Condition, morale and home
 * advantage scale it (mult), then the distance from an average player (65) is
 * compressed by TUNING.spread. Without the compression, small edges compound over the
 * hundreds of duels in a match and the better team wins almost every time.
 */
function eff(p: MatchPlayer, key: keyof Attributes): number {
  return 65 + (p.attrs[key] * p.mult - 65) * TUNING.spread;
}

function findPlayer(s: MatchState, id: string | null): MatchPlayer | null {
  if (!id) return null;
  for (const t of [s.home, s.away]) for (const p of t.players) if (p.id === id) return p;
  return null;
}

/** A player's spot in a side's attack frame. */
function posIn(side: Side, p: MatchPlayer): [number, number] {
  return [fx(side, p.x), fy(side, p.y)];
}

/** Distance in metres between two points given in the same frame. */
function metres(ax: number, ay: number, bx: number, by: number): number {
  const dx = (ax - bx) * 1.05;
  const dy = (ay - by) * 0.68;
  return Math.sqrt(dx * dx + dy * dy);
}

function inBox(ax: number, ay: number): boolean {
  return ax >= 84.3 && ay > 20.4 && ay < 79.6;
}

function emptyCounters(): PlayerCounters {
  return {
    passes: 0, passesCompleted: 0, keyPasses: 0, dribbles: 0, dribblesWon: 0, dispossessed: 0,
    shots: 0, shotsOnTarget: 0, xg: 0, goals: 0, assists: 0, tackles: 0, interceptions: 0,
    clearances: 0, aerialsWon: 0, fouls: 0, saves: 0, goalsConceded: 0, errors: 0, beaten: 0,
  };
}

function nameOf(p: MatchPlayer): string {
  const parts = p.name.split(" ");
  return parts.length > 1 ? parts.slice(1).join(" ") : p.name;
}

// ---------------------------------------------------------------- set-up

function makePlayer(input: MatchPlayerInput, side: Side, slot: number, tactics: Tactics, started: boolean): MatchPlayer {
  const s = slot >= 0 ? FORMATIONS[tactics.formation][slot] : null;
  return {
    id: input.id,
    name: input.name ?? input.id,
    side,
    attrs: input.attrs,
    positions: input.positions,
    role: s ? s.pos : null,
    slot,
    baseX: s ? s.x : 0,
    baseY: s ? s.y : 50,
    condition: clamp(input.condition, 0, 100),
    morale: clamp(input.morale, 0, 100),
    form: input.form ?? 1,
    mult: 1,
    onPitch: started,
    started,
    enteredAt: started ? 0 : -1,
    leftAt: -1,
    yellow: 0,
    red: false,
    injured: false,
    risk: input.risk ?? { contact: 1, muscle: 1, layoff: 1 },
    x: 50,
    y: 50,
    c: emptyCounters(),
  };
}

function makeTeam(sheet: TeamSheet, side: Side, autoSubs: boolean): TeamState {
  if (sheet.starters.length !== 11) throw new Error(`${side} team sheet needs 11 starters, got ${sheet.starters.length}`);
  const starters = sheet.starters.map((p, i) => makePlayer(p, side, i, sheet.tactics, true));
  const bench = sheet.bench.map((p) => makePlayer(p, side, -1, sheet.tactics, false));
  const outfield = starters.filter((p) => p.positions[0] !== "GK");
  return {
    side,
    clubId: sheet.clubId,
    passingLevel: outfield.reduce((t, p) => t + p.attrs.passing, 0) / Math.max(1, outfield.length),
    tactics: { ...sheet.tactics },
    style: sheet.style ?? null,
    ...(sheet.adapt ? { plan: { tactics: { ...sheet.tactics }, ...sheet.adapt } } : {}),
    players: [...starters, ...bench],
    pitch: starters.slice(),
    subsUsed: 0,
    subWindows: 0,
    lastSubMinute: -1,
    lastSubCheck: 0,
    autoSubs,
    penaltyTakerId: sheet.penaltyTakerId,
    setPieceTakerId: sheet.setPieceTakerId,
    ...(sheet.limit ? { limit: sheet.limit } : {}),
    goals: 0, shots: 0, shotsOnTarget: 0, xg: 0, possessionSeconds: 0, passes: 0,
    passesCompleted: 0, corners: 0, fouls: 0, yellow: 0, red: 0,
  };
}

export function createMatch(input: MatchInput): MatchState {
  const rng = createRng(input.seed);
  const auto = input.autoSubs ?? { home: true, away: true };
  const s: MatchState = {
    home: makeTeam(input.home, "home", auto.home),
    away: makeTeam(input.away, "away", auto.away),
    rng,
    phase: "first_half",
    half: 1,
    clock: 0,
    elapsed: 0,
    added: [-1, -1],
    ball: { x: 50, y: 50 },
    possession: "home",
    carrierId: null,
    restart: null,
    firstKickoff: "home",
    lastPass: null,
    events: [],
    lastAction: null,
    tick: 0,
    homeAdvantage: input.neutral ? 0 : input.homeAdvantage ?? TUNING.homeAdvantage,
    maxSubs: input.maxSubs ?? 5,
    momentum: 0,
    injuries: [],
    stoppageCredit: 0,
    errorCandidate: null,
  };
  s.firstKickoff = chance(rng, 0.5) ? "home" : "away";
  s.possession = s.firstKickoff;
  s.restart = { kind: "kickoff", side: s.firstKickoff };
  updateMultipliers(s);
  updatePositions(s);
  s.events.push(ev(s, "kickoff", null, null));
  return s;
}

// ---------------------------------------------------------------- clock and events

/** Match minute shown on screen, and minutes of added time if in stoppage. */
export function matchMinute(s: MatchState): { minute: number; added: number } {
  const base = s.half === 1 ? 0 : 45;
  const m = Math.floor(s.clock / 60) + 1;
  if (m > 45) return { minute: base + 45, added: m - 45 };
  return { minute: base + m, added: 0 };
}

function ev(
  s: MatchState, type: MatchEventType, side: Side | null, playerId: string | null,
  otherPlayerId: string | null = null, extra: Partial<MatchEvent> = {},
): MatchEvent {
  const { minute, added } = matchMinute(s);
  const e: MatchEvent = { minute, type, side, playerId, otherPlayerId, ...extra };
  if (added > 0) e.addedTime = added;
  return e;
}

// ---------------------------------------------------------------- per-tick upkeep

function updateMultipliers(s: MatchState): void {
  for (const t of [s.home, s.away]) {
    const home = t.side === "home" ? 1 + s.homeAdvantage : 1;
    const lead = t.goals - team(s, other(t.side)).goals;
    const score = 1 - Math.sign(lead) * TUNING.gameState;
    for (const p of t.pitch) {
      const cond = 0.8 + 0.2 * (p.condition / 100);
      const morale = 1 + TUNING.moraleWeight * (p.morale / 100 - 0.5);
      const hurt = p.injured ? 0.85 : 1;
      p.mult = cond * morale * home * hurt * p.form * score * positionFit(p);
    }
  }
}

/** How well a player suits the role he is in: 1 in his own position, less out of it. */
export function positionFit(p: MatchPlayer): number {
  if (!p.role) return 1;
  if (p.fitRole !== p.role || p.fit == null) {
    const own = ratingInPosition(p, p.positions[0]);
    const ratio = own > 0 ? Math.min(1, ratingInPosition(p, p.role) / own) : 1;
    p.fit = 1 - TUNING.outOfPosition * (1 - ratio);
    p.fitRole = p.role;
  }
  return p.fit;
}

function applyFatigue(s: MatchState, seconds: number): void {
  for (const t of [s.home, s.away]) {
    const tempo = t.tactics.tempo === "fast" ? 1.15 : t.tactics.tempo === "slow" ? 0.9 : 1;
    const press = t.tactics.pressing === "high" ? 1.2 : t.tactics.pressing === "low" ? 0.9 : 1;
    for (const p of t.pitch) {
      const staminaF = p.role === "GK" ? 0.25 : 1.35 - p.attrs.stamina / 100 + 0.0;
      p.condition = Math.max(0, p.condition - (seconds / 60) * TUNING.fatiguePerMin * staminaF * tempo * press / 0.7);
    }
  }
  // Non-contact injuries: a muscle or joint gives way, more often as a player tires.
  // Keepers sprint far less, so they carry a fifth of the risk.
  const hurt: MatchPlayer[] = [];
  for (const t of [s.home, s.away]) {
    for (const p of t.pitch) {
      if (p.injured) continue;
      const keeper = p.role === "GK" ? 0.2 : 1;
      if (chance(s.rng, musclePerMinute(p.risk, p.condition) * keeper * seconds / 60)) hurt.push(p);
    }
  }
  for (const p of hurt) injure(s, p, "muscle");
}

/**
 * Where every player stands this tick.
 *
 * Each player starts from their formation slot and the whole shape slides with the
 * ball: forward and wider when the team has it, deeper and narrower without it. The
 * player on the ball stands on the ball, and the nearest opponent steps out to press.
 * A small sine-wave wobble keeps the dots alive when the ball barely moves. Nothing
 * here is random, so positions never change the match result's random sequence.
 */
export function updatePositions(s: MatchState): void {
  for (const t of [s.home, s.away]) {
    const side = t.side;
    const inPoss = s.possession === side;
    const bx = fx(side, s.ball.x);
    const by = fy(side, s.ball.y);
    const tac = t.tactics;
    const push = inPoss
      ? tac.mentality === "attacking" ? 7 : tac.mentality === "defensive" ? -2 : 3
      : tac.pressing === "high" ? 3 : tac.pressing === "low" ? -10 : -4;
    const k = inPoss ? 0.55 : 0.5;
    const sh = TUNING.shape;
    const width = inPoss ? sh.widthInPoss * (tac.width === "wide" ? 1.15 : tac.width === "narrow" ? 0.85 : 1) : sh.widthOutPoss;
    const compact = inPoss ? sh.inPoss : sh.outPoss;
    const wob = s.tick * 0.35;
    for (const p of t.pitch) {
      let x: number;
      let y: number;
      if (p.role === "GK") {
        x = 4 + Math.max(0, bx - 35) * 0.12;
        y = 50 + (by - 50) * 0.18;
      } else {
        // Near goal a side's forwards and midfielders spread forward into the box again; its
        // back line stays pushed up, so the side stays compact behind the ball.
        const c = inPoss && p.baseX > sh.anchor ? compact + (1 - compact) * clamp((bx - 35) / 25, 0, 1) : compact;
        x = sh.anchor + (p.baseX - sh.anchor) * c + k * (bx - 50) + push;
        y = 50 + (p.baseY - 50) * width + (by - 50) * 0.25;
        if (inPoss && bx > 55) {
          // Late runs: midfielders arrive in the box in waves, full-backs overlap.
          const wave = 0.5 + 0.5 * Math.sin(wob * 0.25 + p.slot * 1.3);
          const runF = tac.mentality === "attacking" ? 1.3 : tac.mentality === "defensive" ? 0.6 : 1;
          const r = p.role;
          const reach = r === "AM" ? TUNING.runs.attackingMid : r === "CM" || r === "LM" || r === "RM" ? TUNING.runs.midfield : r === "DM" ? 0.2
            : r === "LB" || r === "RB" || r === "LWB" || r === "RWB" ? TUNING.runs.fullback : 0;
          x += (bx - 55) * reach * wave * runF;
          // The full-back on the ball's side overlaps past it in the final third.
          if ((r === "LB" || r === "RB" || r === "LWB" || r === "RWB") && bx > 62 && (by - 50) * (y - 50) > 0 && Math.abs(by - 50) > 12 && wave > 0.5) {
            x = Math.max(x, bx + TUNING.runs.overlap * runF);
            y = 50 + Math.sign(y - 50) * Math.max(Math.abs(y - 50), TUNING.runs.wingerWidth);
          }
          // A striker doesn't live on the last line: in waves he comes short to link play, leaving
          // the box to the runners from midfield and the far winger (real strikers have 28% of a
          // side's touches in the box, StatsBomb; standing there all the time he had 56%).
          if (r === "ST" && bx > 60 && wave < TUNING.runs.strikerShort) x = Math.min(x, bx - 4);
          // Wide forwards: the one on the ball's side holds the touchline to take his man on or cross,
          // the far one comes inside towards the far post. Wide midfielders (a 4-4-2's, a 4-5-1's)
          // push on and do the same once the ball is in the final third.
          if ((r === "LW" || r === "RW" || r === "LM" || r === "RM") && bx > 62) {
            if ((by - 50) * (y - 50) > 0 && Math.abs(by - 50) > 12) {
              y = 50 + Math.sign(y - 50) * Math.max(Math.abs(y - 50), TUNING.runs.wingerWidth);
              x = Math.max(x, bx + TUNING.runs.wingerAhead);
            } else {
              const inside = TUNING.runs.wingerInside * Math.min(1, (bx - 62) / 20) * (0.6 + 0.4 * wave);
              y += (50 - y) * inside;
              x += 4 * inside;
            }
          }
        }
        x += Math.sin(wob + p.slot * 1.7) * 1.2;
        y += Math.cos(wob * 0.8 + p.slot * 2.3) * 1.4;
        const minX = POSITION_GROUP[p.role ?? "CM"] === "DEF" ? 6 : 3;
        // Wide players can get to the byline; everyone else stays onside of the last line.
        x = clamp(x, minX, inPoss && Math.abs(y - 50) > 25 ? TUNING.runs.wideMaxX : 89);
        y = clamp(y, 2, 98);
      }
      p.x = fx(side, x);
      p.y = fy(side, y);
    }
  }
  // Near goal the defenders mark: each attacker in and around the box gets the nearest free
  // defender, goal-side of him.
  const M = TUNING.boxMarking;
  const atk = team(s, s.possession), dfn = team(s, other(s.possession));
  if (fx(atk.side, s.ball.x) > M.from) {
    const free = dfn.pitch.filter((p) => p.role !== "GK");
    const targets = atk.pitch
      .filter((p) => p.role !== "GK" && p.id !== s.carrierId && fx(atk.side, p.x) >= M.inside)
      .sort((a, b) => fx(atk.side, b.x) - fx(atk.side, a.x));
    for (const a of targets) {
      if (!free.length) break;
      const ax = fx(atk.side, a.x), ay = fy(atk.side, a.y);
      let bi = 0, bd = Infinity;
      free.forEach((d, i) => {
        const dd = metres(fx(atk.side, d.x), fy(atk.side, d.y), ax, ay);
        if (dd < bd) { bd = dd; bi = i; }
      });
      const d = free.splice(bi, 1)[0];
      // Between him and the middle of the goal.
      const gx = (100 - ax) * 1.05, gy = (50 - ay) * 0.68, gl = Math.hypot(gx, gy) || 1;
      const nx = clamp(ax + (gx / gl) * M.gap / 1.05, 2, 99.5), ny = clamp(ay + (gy / gl) * M.gap / 0.68, 2, 98);
      d.x = fx(atk.side, nx);
      d.y = fy(atk.side, ny);
    }
  }
  const carrier = findPlayer(s, s.carrierId);
  if (carrier && carrier.onPitch) {
    carrier.x = s.ball.x;
    carrier.y = s.ball.y;
  }
  // The nearest defender closes the ball down.
  const def = team(s, other(s.possession));
  let best: MatchPlayer | null = null;
  let bestD = Infinity;
  for (const p of def.pitch) {
    if (p.role === "GK") continue;
    const d = metres(p.x, p.y, s.ball.x, s.ball.y);
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best) {
    const pull = (def.tactics.pressing === "high" ? 0.58 : def.tactics.pressing === "low" ? 0.33 : 0.45)
      + (def.style ? TUNING.style.pull * (def.style.pressing - 0.5) : 0);
    best.x += (s.ball.x - best.x) * pull;
    best.y += (s.ball.y - best.y) * pull;
  }
}

/** How deep a side sits (TUNING.block): positive defends deep, negative is pushed up. */
function deepBlock(t: TeamState): number {
  const m = t.tactics.mentality === "defensive" ? 1 : t.tactics.mentality === "attacking" ? -1 : 0;
  // A high press already pays for itself in legs and in the space it leaves (its pressure and fouls).
  const p = t.tactics.pressing === "low" ? 1 : 0;
  const b = m + TUNING.block.press * p;
  // Pushed up, the space in behind it leaves is worth more to the counter than a deep block saves.
  return b < 0 ? b * TUNING.block.pushed : b;
}

/** Nearest opponent of `side` to a point given in `side`'s attack frame. */
function nearestOpponent(s: MatchState, side: Side, ax: number, ay: number): { p: MatchPlayer | null; d: number } {
  let best: MatchPlayer | null = null;
  let bestD = Infinity;
  for (const p of team(s, other(side)).pitch) {
    const [px, py] = posIn(side, p);
    const d = metres(px, py, ax, ay);
    if (d < bestD) { bestD = d; best = p; }
  }
  return { p: best, d: bestD };
}

/** 0 (free) to 1 (tightly marked), from the distance to the nearest opponent and their pressing. */
function pressureOn(s: MatchState, side: Side, ax: number, ay: number): { pressure: number; defender: MatchPlayer | null } {
  const { p, d } = nearestOpponent(s, side, ax, ay);
  const press = team(s, other(side)).tactics.pressing;
  // Good defenders close space better: positioning and pace scale the pressure.
  const quality = p ? 0.6 + 0.4 * ((eff(p, "positioning") * 0.7 + eff(p, "pace") * 0.3) / 65) : 1;
  let pr = clamp((1 - d / 11) * quality, 0, 1);
  if (press === "high" && ax < 60) pr = Math.min(1, pr + 0.15);
  if (press === "low" && ax < 50) pr *= 0.7;
  const st = team(s, other(side)).style;
  if (st && ax < 60) pr = clamp(pr * (1 + TUNING.style.press * (st.pressing - 0.5)), 0, 1);
  if (team(s, other(side)).pitch.length < 11) pr *= 0.9;
  return { pressure: pr, defender: p };
}

// ---------------------------------------------------------------- possession changes

function giveBall(s: MatchState, p: MatchPlayer, absX: number, absY: number): void {
  if (s.possession !== p.side) s.lastPass = null;
  s.possession = p.side;
  s.carrierId = p.id;
  s.ball = { x: clamp(absX, 0.5, 99.5), y: clamp(absY, 0.5, 99.5) };
}

/** Give the ball to `p` at a point in p's attack frame. */
function giveBallAt(s: MatchState, p: MatchPlayer, ax: number, ay: number): void {
  giveBall(s, p, fx(p.side, ax), fy(p.side, ay));
}

function goalkeeper(t: TeamState): MatchPlayer | null {
  return t.pitch.find((p) => p.role === "GK") ?? null;
}

/** Player of a team closest to a point in that team's own attack frame (optionally not the keeper). */
function closestOf(t: TeamState, ax: number, ay: number, skipGk = true): MatchPlayer | null {
  let best: MatchPlayer | null = null;
  let bestD = Infinity;
  for (const p of t.pitch) {
    if (skipGk && p.role === "GK" && t.pitch.length > 1) continue;
    const [px, py] = posIn(t.side, p);
    const d = metres(px, py, ax, ay);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function action(
  s: MatchState, type: ActionType, p: MatchPlayer, target: MatchPlayer | null,
  fromAbs: { x: number; y: number }, success: boolean, seconds: number, text: string,
): ActionInfo {
  return {
    type, side: p.side, playerId: p.id, targetId: target ? target.id : null,
    from: fromAbs, to: { x: s.ball.x, y: s.ball.y }, success, seconds, text,
  };
}

// ---------------------------------------------------------------- open play

type Choice = "short_pass" | "long_pass" | "through_ball" | "dribble" | "cross" | "shot" | "hold";
const CHOICES: Choice[] = ["short_pass", "long_pass", "through_ball", "dribble", "cross", "shot", "hold"];

function chooseAction(s: MatchState, t: TeamState, p: MatchPlayer, ax: number, ay: number, pressure: number): Choice {
  const box = inBox(ax, ay);
  // short, long, through, dribble, cross, shot, hold
  // What a real player does from here (the learned model), and how often he keeps the ball instead.
  const D = TUNING.decisions;
  const opp = team(s, other(t.side));
  const odds = decisionOdds(ax, ay, p.role ?? "CM", nearestOpponent(s, t.side, ax, ay).d, t.goals - opp.goals, matchMinute(s).minute);
  const hold = p.role === "GK" ? 0 : ax < 33 ? 14 : ax < 66 ? 8 : !box ? 6 : 4;
  const w = [
    odds[0] * D.short_pass, odds[1] * D.long_pass, odds[2] * D.through_ball,
    odds[3] * D.dribble, odds[4] * D.cross, odds[5] * D.shot,
  ].map((v) => v * D.scale);
  w.push(hold);

  const a = p.attrs;
  w[3] *= a.dribbling / 65;
  w[2] *= a.vision / 65;
  w[4] *= a.crossing / 65;
  w[5] *= box ? (a.finishing / 65) ** 0.25 : (a.longShots / 65) * D.shotOutside;
  // In the box, how often each position shoots against the model's average there (real rates by
  // position: StatsBomb, shots per touch in the box).
  w[5] *= (box ? D.boxShot : D.outsideShot)[p.role ?? "CM"] ?? 1;
  // Technical edge: the side that passes better keeps the ball, the other goes long.
  const edge = clamp((t.passingLevel - team(s, other(t.side)).passingLevel) / 8, -1.5, 1.5);
  w[0] *= Math.exp(0.15 * edge);
  w[6] *= Math.exp(0.3 * edge);
  w[1] *= Math.exp(-0.3 * edge);
  // Marking: the more a player has shot today, the closer the defence watches him.
  w[5] /= 1 + TUNING.marking * p.c.shots;

  const tac = t.tactics;
  if (tac.mentality === "attacking") { w[2] *= 1.2; w[5] *= 1.15; w[6] *= 0.7; w[1] *= 1.1; }
  if (tac.mentality === "defensive") { w[6] *= 1.4; w[2] *= 0.8; w[5] *= 0.85; w[1] *= 1.2; }
  if (tac.tempo === "fast") { w[6] *= 0.5; w[1] *= 1.3; w[2] *= 1.2; }
  if (tac.tempo === "slow") { w[6] *= 1.6; w[1] *= 0.8; }
  // The club's own way, measured from its real games: a possession side keeps it and passes short,
  // a direct one goes long and in behind.
  if (t.style) {
    const S = TUNING.style, keep = t.style.possession - 0.5, direct = t.style.directness - 0.5;
    w[6] *= Math.exp(S.hold * keep); w[0] *= Math.exp(S.short * keep);
    w[1] *= Math.exp(S.long * direct - S.short * keep); w[2] *= Math.exp(S.through * direct);
  }
  if (tac.width === "wide") w[4] *= 1.4;
  if (tac.width === "narrow") { w[4] *= 0.6; w[0] *= 1.1; }
  // (Pressure already shapes the odds; it only cuts how long he can keep it.)
  if (pressure > 0.6) w[6] *= 0.5;

  const i = weightedIndex(s.rng, w);
  return CHOICES[i < 0 ? 0 : i];
}

function chooseReceiver(
  s: MatchState, t: TeamState, passer: MatchPlayer, ax: number, ay: number,
  kind: "short_pass" | "long_pass" | "through_ball",
): MatchPlayer | null {
  // Who real passers pick (the learned pass-target model, passes.ts), with the team's mentality
  // leaning it forward or back and each team-mate's own strengths for the kind of ball.
  const fwd = t.tactics.mentality === "attacking" ? 0.3 : t.tactics.mentality === "defensive" ? -0.4 : 0;
  const cands: MatchPlayer[] = [];
  const weights: number[] = [];
  for (const m of t.pitch) {
    if (m === passer) continue;
    const [mx, my] = posIn(t.side, m);
    const d = metres(mx, my, ax, ay);
    const forward = (mx - ax) * 1.05;
    let w = 0;
    if (kind === "short_pass") {
      if (d >= 4 && d <= 32) w = 1;
    } else if (kind === "long_pass") {
      if (forward > 12 && d > 22) w = 1 + m.attrs.aerial / 100;
    } else {
      const g = m.role ? POSITION_GROUP[m.role] : "MID";
      const runner = g === "ATT" || m.role === "AM" || m.role === "LM" || m.role === "RM" || m.role === "LWB" || m.role === "RWB";
      const late = m.role === "CM" ? 0.6 : 0;
      if ((runner || late) && forward > 3 && mx > 55) w = Math.sqrt(m.attrs.pace / 70) * (runner ? 1 : late);
    }
    if (m.role === "GK") w *= ax < 30 ? 0.3 : 0;
    if (m.role === "ST" && inBox(mx, my)) w *= TUNING.strikerInBox;
    if (w > 0) {
      const free = nearestOpponent(s, t.side, mx, my).d;
      w *= passWeight(kind, ax, mx, my, d, forward, Math.abs(my - ay) * 0.68, free) * Math.exp(fwd * forward / 30);
    }
    if (w > 0) { cands.push(m); weights.push(w); }
  }
  const i = weightedIndex(s.rng, weights);
  return i < 0 ? null : cands[i];
}

function doPass(s: MatchState, t: TeamState, p: MatchPlayer, ax: number, ay: number, kind: "short_pass" | "long_pass" | "through_ball", pressure: number): ActionInfo {
  const from = { x: s.ball.x, y: s.ball.y };
  const r = chooseReceiver(s, t, p, ax, ay, kind);
  if (!r) return doHold(s, p, ax, ay);
  const [rx, ry] = posIn(t.side, r);
  const tx = kind === "through_ball" ? Math.min(rx + 7, Math.abs(ry - 50) > 25 ? 96 : 92) : rx;
  const ty = kind === "through_ball" ? ry + (50 - ry) * 0.15 : ry;
  const C = TUNING.pass;
  const defAtTarget = nearestOpponent(s, t.side, tx, ty).p;
  let prob = C[kind]
    + C.passingCoef * (eff(p, "passing") - 65)
    + (kind !== "short_pass" ? C.visionCoef * (eff(p, "vision") - 65) : 0)
    - (defAtTarget ? C.defCoef * (eff(defAtTarget, "positioning") - 65) : 0)
    - C.pressure * pressure;
  if (tx >= 66 && !inBox(tx, ty)) prob -= C.finalThird;
  if (kind === "short_pass" && metres(tx, ty, ax, ay) > 25) prob -= 0.05;
  // A long ball is usually a header: the receiver has to beat his marker in the air.
  if (kind === "long_pass" && defAtTarget) prob += 0.004 * (eff(r, "aerial") - eff(defAtTarget, "aerial"));
  if (t.tactics.tempo === "slow") prob += 0.04;
  if (t.tactics.tempo === "fast") prob -= 0.04;
  const oppPress = team(s, other(t.side)).tactics.pressing;
  if (oppPress === "low" && tx < 60) prob += 0.05;
  if (oppPress === "high" && tx < 50) prob -= 0.02;
  const blk = deepBlock(team(s, other(t.side)));
  if (tx >= 66) prob -= blk * (kind === "through_ball" ? TUNING.block.through : TUNING.block.pass);
  if (inBox(tx, ty)) prob *= C.box;
  prob = clamp(prob, 0.05, 0.97);

  p.c.passes++;
  t.passes++;
  const secs = TUNING.secs[kind];
  if (chance(s.rng, prob)) {
    p.c.passesCompleted++;
    t.passesCompleted++;
    s.lastPass = { playerId: p.id, side: t.side, through: kind === "through_ball" };
    giveBallAt(s, r, tx + range(s.rng, -1.5, 1.5), ty + range(s.rng, -1.5, 1.5));
    const verb = kind === "through_ball" ? "slips in" : kind === "long_pass" ? "goes long to" : "finds";
    return action(s, kind, p, r, from, true, secs, `${nameOf(p)} ${verb} ${nameOf(r)}`);
  }
  // Failed: offside, or intercepted somewhere along the line.
  const opp = team(s, other(t.side));
  if (kind === "through_ball" && chance(s.rng, C.offsideShare)) {
    const [oax, oay] = [100 - tx, 100 - ty];
    s.restart = { kind: "free_kick", side: opp.side, ax: oax, ay: oay };
    s.ball = { x: fx(t.side, tx), y: fy(t.side, ty) };
    s.carrierId = null;
    return action(s, kind, p, r, from, false, secs + 15, `${nameOf(r)} is flagged offside`);
  }
  const f = range(s.rng, 0.45, 1);
  const ix = ax + (tx - ax) * f;
  const iy = ay + (ty - ay) * f;
  const interceptor = nearestOpponent(s, t.side, ix, iy).p;
  if (interceptor) {
    interceptor.c.interceptions++;
    if (ax < 20 && p.role && POSITION_GROUP[p.role] !== "ATT") s.errorCandidate = { playerId: p.id, side: t.side, tick: s.tick };
    giveBall(s, interceptor, fx(t.side, ix), fy(t.side, iy));
    return action(s, kind, p, r, from, false, secs, `${nameOf(interceptor)} cuts out the pass`);
  }
  return action(s, kind, p, r, from, false, secs, "Pass goes astray");
}

function doHold(s: MatchState, p: MatchPlayer, ax: number, ay: number): ActionInfo {
  const from = { x: s.ball.x, y: s.ball.y };
  const nx = clamp(ax + range(s.rng, -4, 3), 2, 97);
  const ny = clamp(ay + range(s.rng, -5, 5), 2, 98);
  giveBallAt(s, p, nx, ny);
  return action(s, "hold", p, null, from, true, TUNING.secs.hold, `${nameOf(p)} keeps the ball`);
}

function doDribble(s: MatchState, t: TeamState, p: MatchPlayer, ax: number, ay: number, pressure: number): ActionInfo {
  const from = { x: s.ball.x, y: s.ball.y };
  const def = nearestOpponent(s, t.side, ax, ay).p;
  p.c.dribbles++;
  const C = TUNING.dribble;
  const att = eff(p, "dribbling") * 0.65 + eff(p, "pace") * 0.35;
  const dq = def ? eff(def, "tackling") * 0.6 + eff(def, "positioning") * 0.4 : 30;
  const prob = sigmoid((att - dq) / C.scale + C.bias - pressure * C.pressure);
  if (chance(s.rng, prob) || !def) {
    p.c.dribblesWon++;
    if (def) def.c.beaten++;
    // Wide in the final third he goes down the line to the byline, or cuts inside.
    const line = ax >= 66 && Math.abs(ay - 50) >= 18 && chance(s.rng, TUNING.runs.outside);
    const nx = clamp(ax + range(s.rng, 6, 13), 2, Math.max(ax, line ? 97 : 92));
    const ny = clamp(line ? ay + range(s.rng, -2, 2) : ax >= 66 ? ay + (50 - ay) * 0.25 : ay + range(s.rng, -6, 6), 2, 98);
    giveBallAt(s, p, nx, ny);
    return action(s, "dribble", p, def, from, true, TUNING.secs.dribble, `${nameOf(p)} skips past ${def ? nameOf(def) : "his man"}`);
  }
  def.c.tackles++;
  p.c.dispossessed++;
  duelInjuries(s, p, def);
  const foulP = (inBox(ax, ay) ? C.foulInBox : C.foul) * (1.3 - eff(def, "tackling") / 200);
  if (chance(s.rng, foulP)) {
    return commitFoul(s, def, p, ax, ay, from);
  }
  if (ax < 20 && p.role && POSITION_GROUP[p.role] === "DEF") s.errorCandidate = { playerId: p.id, side: t.side, tick: s.tick };
  giveBall(s, def, s.ball.x, s.ball.y);
  return action(s, "dribble", p, def, from, false, TUNING.secs.dribble, `${nameOf(def)} wins it off ${nameOf(p)}`);
}

/** A cross into the box: a header, a knock-down, a clearance, or a corner. */
function doCross(s: MatchState, t: TeamState, p: MatchPlayer, accuracy: number, isCorner: boolean): ActionInfo {
  const from = { x: s.ball.x, y: s.ball.y };
  const opp = team(s, other(t.side));
  p.c.passes++;
  t.passes++;
  const secs = isCorner ? TUNING.secs.corner : TUNING.secs.cross;
  if (chance(s.rng, clamp(accuracy, 0.05, 0.9))) {
    // Who attacks the ball, and who defends it.
    const atk = t.pitch.filter((m) => m !== p && m.role !== "GK" && (isCorner ? POSITION_GROUP[m.role!] !== "MID" || m.attrs.aerial > 70 : posIn(t.side, m)[0] > 72));
    const pool = atk.length ? atk : t.pitch.filter((m) => m !== p && m.role !== "GK");
    // Who gets on the end of it: aerial ability matters, but everyone in the box has a chance.
    // Centre-backs come up for corners and are the main set-piece threat.
    const a = pool[weightedIndex(s.rng, pool.map((m) => (m.attrs.aerial / 70) ** 1.5 * (isCorner && m.role === "CB" ? TUNING.cross.cbOnCorners : 1)))] ?? pool[0];
    const defPool = opp.pitch.filter((m) => m.role !== "GK" && (posIn(t.side, m)[0] > 70 || isCorner));
    const d = defPool.length ? defPool.reduce((b, m) => (m.attrs.aerial > b.attrs.aerial ? m : b)) : null;
    const gk = goalkeeper(opp);
    const C = TUNING.cross;
    let win = d ? sigmoid((eff(a, "aerial") - eff(d, "aerial")) / C.aerialScale + C.aerialBias) : 0.8;
    if (gk && chance(s.rng, 0.12 * (eff(gk, "goalkeeping") / 70))) win = 0; // keeper claims it
    const hx = range(s.rng, 87, 93);
    const hy = range(s.rng, 38, 62);
    if (chance(s.rng, win)) {
      a.c.aerialsWon++;
      p.c.passesCompleted++;
      t.passesCompleted++;
      s.lastPass = { playerId: p.id, side: t.side, through: false };
      giveBallAt(s, a, hx, hy);
      if (chance(s.rng, C.headerShare)) {
        return shoot(s, t, a, hx, hy, "header", from, secs);
      }
      giveBallAt(s, a, hx - 4, hy + range(s.rng, -8, 8));
      return action(s, "cross", p, a, from, true, secs, `${nameOf(a)} wins the header and knocks it down`);
    }
    const clearer = d ?? (gk as MatchPlayer);
    if (clearer) {
      clearer.c.clearances++;
      clearer.c.aerialsWon++;
    }
    s.ball = { x: fx(t.side, hx), y: fy(t.side, hy) };
    if (chance(s.rng, C.cornerOnFail * 0.5)) {
      s.restart = { kind: "corner", side: t.side, top: chance(s.rng, 0.5) };
      s.carrierId = null;
      return action(s, "cross", p, a, from, false, secs, `${clearer ? nameOf(clearer) : "The defence"} heads it behind for a corner`);
    }
    return secondBall(s, t, opp, 70, from, p, secs);
  }
  // Overhit, blocked or straight at the keeper.
  if (chance(s.rng, TUNING.cross.cornerOnFail) && !isCorner) {
    s.restart = { kind: "corner", side: t.side, top: chance(s.rng, 0.5) };
    s.carrierId = null;
    return action(s, "cross", p, null, from, false, secs, `${nameOf(p)}'s cross is blocked for a corner`);
  }
  const gk = goalkeeper(opp);
  if (gk && chance(s.rng, 0.4)) {
    giveBallAt(s, gk, 7, 50);
    return action(s, "cross", p, gk, from, false, secs, `${nameOf(gk)} claims the cross`);
  }
  return secondBall(s, t, opp, 70, from, p, secs);
}

/** A cleared ball drops on the edge of the area: either side may win it. */
function secondBall(s: MatchState, t: TeamState, opp: TeamState, atX: number, from: { x: number; y: number }, p: MatchPlayer, secs: number): ActionInfo {
  if (chance(s.rng, 0.42)) {
    const m = closestOf(t, atX, 50) ?? p;
    giveBallAt(s, m, atX + range(s.rng, -4, 4), range(s.rng, 30, 70));
    return action(s, "clearance", p, m, from, true, secs, `${nameOf(m)} picks up the loose ball`);
  }
  const m = closestOf(opp, 100 - atX, 50) ?? goalkeeper(opp)!;
  giveBallAt(s, m, 100 - atX + range(s.rng, -4, 6), range(s.rng, 25, 75));
  return action(s, "clearance", p, m, from, false, secs, "Cleared");
}

// ---------------------------------------------------------------- shots

/**
 * Expected goals for a shot from (ax, ay) in the shooter's attack frame.
 * A logistic curve in distance (metres to the centre of the goal) and the angle the
 * goal mouth makes from the shot spot. Fitted so that a central shot from 5.5 m is
 * ~0.45, from 11 m ~0.22, from 20 m ~0.07 and from 25 m ~0.04.
 */
export function expectedGoals(ax: number, ay: number, kind: "foot" | "header" | "free_kick"): number {
  const dx = (100 - ax) * 1.05;
  const dy = (ay - 50) * 0.68;
  const d = Math.sqrt(dx * dx + dy * dy);
  const angle = Math.atan2(7.32 * dx, dx * dx + dy * dy - 3.66 * 3.66);
  const a = angle < 0 ? angle + Math.PI : angle;
  let xg = sigmoid(-0.383 + 0.738 * a - 0.1237 * d);
  if (kind === "header") xg *= TUNING.shot.header;
  if (kind === "free_kick") xg *= 0.75;
  return clamp(xg, 0.01, 0.8);
}

function shoot(
  s: MatchState, t: TeamState, shooter: MatchPlayer, ax: number, ay: number,
  kind: "foot" | "header" | "free_kick" | "penalty", fromAbs: { x: number; y: number }, extraSecs = 0,
): ActionInfo {
  const opp = team(s, other(t.side));
  const gk = goalkeeper(opp);
  const { pressure } = kind === "penalty" || kind === "free_kick" ? { pressure: 0 } : pressureOn(s, t.side, ax, ay);
  const C = TUNING.shot;
  let xg: number;
  let pGoal: number;
  const gkq = gk ? eff(gk, "goalkeeping") : 25;
  if (kind === "penalty") {
    xg = 0.76;
    pGoal = clamp(0.77 * Math.exp((eff(shooter, "finishing") - gkq) / 200), 0.65, 0.86);
  } else {
    xg = expectedGoals(ax, ay, kind);
    if (kind !== "free_kick") xg *= 1 - C.pressure * pressure;
    if (s.lastPass && s.lastPass.through && s.lastPass.side === t.side && kind === "foot") xg *= C.breakaway;
    if (kind !== "free_kick") xg *= 1 - TUNING.block.shot * deepBlock(opp);
    xg *= FORMATION_BALANCE[t.tactics.formation].attack * FORMATION_BALANCE[opp.tactics.formation].defence;
    xg = clamp(xg, 0.01, 0.85);
    const outside = !inBox(ax, ay);
    const skill = kind === "header"
      ? eff(shooter, "aerial") * 0.5 + eff(shooter, "finishing") * 0.5
      : outside ? eff(shooter, "longShots") : eff(shooter, "finishing");
    pGoal = clamp(xg * Math.exp((skill - gkq) / C.finishScale), 0.004, 0.93);
  }
  shooter.c.shots++;
  shooter.c.xg += xg;
  t.shots++;
  t.xg += xg;
  const assister = s.lastPass && s.lastPass.side === t.side && s.lastPass.playerId !== shooter.id ? findPlayer(s, s.lastPass.playerId) : null;
  if (assister) assister.c.keyPasses++;
  s.ball = { x: fx(t.side, ax), y: fy(t.side, ay) };
  const at = { x: s.ball.x, y: s.ball.y };
  const verb = kind === "header" ? "heads" : "shoots";

  if (chance(s.rng, pGoal)) {
    shooter.c.goals++;
    shooter.c.shotsOnTarget++;
    t.shotsOnTarget++;
    t.goals++;
    if (assister && kind !== "penalty") assister.c.assists++;
    for (const m of opp.pitch) m.c.goalsConceded++;
    const ec = s.errorCandidate;
    if (ec && ec.side === opp.side && s.tick - ec.tick <= 3) {
      const culprit = findPlayer(s, ec.playerId);
      if (culprit) culprit.c.errors++;
    }
    s.errorCandidate = null;
    s.events.push(ev(s, kind === "penalty" ? "penalty_goal" : "goal", t.side, shooter.id,
      kind === "penalty" ? null : assister?.id ?? null, { xg: round2(xg), ...at }));
    s.stoppageCredit++;
    s.momentum += t.side === "home" ? 25 : -25;
    s.restart = { kind: "kickoff", side: opp.side };
    s.carrierId = null;
    s.lastPass = null;
    const info = action(s, kind === "header" ? "header" : kind === "penalty" ? "penalty" : "shot", shooter, null, fromAbs, true,
      TUNING.secs.goal + extraSecs, `GOAL! ${nameOf(shooter)} ${kind === "penalty" ? "scores the penalty" : kind === "header" ? "heads it in" : "scores"}`);
    info.to = { x: fx(t.side, 100), y: fy(t.side, 50) };
    return info;
  }
  s.lastPass = null;
  const type: ActionType = kind === "header" ? "header" : kind === "penalty" ? "penalty" : "shot";
  if (kind === "penalty") {
    s.events.push(ev(s, "penalty_miss", t.side, shooter.id, null, { xg: 0.76, ...at }));
    if (gk && chance(s.rng, 0.7)) {
      gk.c.saves++;
      shooter.c.shotsOnTarget++;
      t.shotsOnTarget++;
      giveBallAt(s, gk, 6, 50);
      return action(s, type, shooter, gk, fromAbs, false, TUNING.secs.shot_dead, `${nameOf(gk)} saves the penalty!`);
    }
    s.restart = { kind: "goal_kick", side: opp.side };
    s.carrierId = null;
    return action(s, type, shooter, null, fromAbs, false, TUNING.secs.shot_dead, `${nameOf(shooter)} misses the penalty`);
  }
  // Blocked?
  const blockP = kind === "header" ? 0.08 : kind === "free_kick" ? 0.3 : C.block * (0.7 + pressure * 0.6);
  if (chance(s.rng, blockP)) {
    const blocker = nearestOpponent(s, t.side, ax, ay).p;
    if (blocker) blocker.c.clearances++;
    s.events.push(ev(s, "shot_blocked", t.side, shooter.id, blocker?.id ?? null, { xg: round2(xg), ...at }));
    const roll = next(s.rng);
    if (roll < 0.35) {
      s.restart = { kind: "corner", side: t.side, top: chance(s.rng, 0.5) };
      s.carrierId = null;
      return action(s, type, shooter, blocker, fromAbs, false, TUNING.secs.shot_dead, `${nameOf(shooter)}'s shot is blocked behind`);
    }
    return secondBall(s, t, opp, 74, fromAbs, shooter, TUNING.secs.dribble);
  }
  // On target?
  const onT = clamp(C.onTarget + 0.004 * (eff(shooter, kind === "header" ? "aerial" : "finishing") - 65) + xg * 0.4, 0.12, 0.75);
  if (gk && chance(s.rng, onT)) {
    shooter.c.shotsOnTarget++;
    t.shotsOnTarget++;
    gk.c.saves++;
    s.events.push(ev(s, "shot_saved", t.side, shooter.id, gk.id, { xg: round2(xg), ...at }));
    const roll = next(s.rng);
    if (roll < C.parryCorner) {
      s.restart = { kind: "corner", side: t.side, top: chance(s.rng, 0.5) };
      s.carrierId = null;
      return action(s, type, shooter, gk, fromAbs, false, TUNING.secs.shot_dead, `${nameOf(gk)} tips it over`);
    }
    if (roll < C.parryCorner + C.rebound) {
      const m = closestOf(t, range(s.rng, 84, 93), range(s.rng, 30, 70)) ?? shooter;
      giveBallAt(s, m, range(s.rng, 85, 93), range(s.rng, 35, 65));
      return action(s, type, shooter, gk, fromAbs, false, TUNING.secs.dribble, `${nameOf(gk)} parries, ${nameOf(m)} follows up`);
    }
    giveBallAt(s, gk, 6, 50);
    return action(s, type, shooter, gk, fromAbs, false, TUNING.secs.shot_dead, `${nameOf(gk)} saves from ${nameOf(shooter)}`);
  }
  const woodwork = chance(s.rng, C.woodwork);
  s.events.push(ev(s, woodwork ? "woodwork" : "shot_missed", t.side, shooter.id, null, { xg: round2(xg), ...at }));
  s.restart = { kind: "goal_kick", side: opp.side };
  s.carrierId = null;
  return action(s, type, shooter, null, fromAbs, false, TUNING.secs.shot_dead,
    woodwork ? `${nameOf(shooter)} hits the woodwork!` : `${nameOf(shooter)} ${verb} wide`);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------- fouls, cards, injuries

function commitFoul(s: MatchState, offender: MatchPlayer, victim: MatchPlayer, ax: number, ay: number, from: { x: number; y: number }): ActionInfo {
  const ot = team(s, offender.side);
  offender.c.fouls++;
  ot.fouls++;
  let secs = TUNING.secs.foul;
  let text = `Foul by ${nameOf(offender)} on ${nameOf(victim)}`;
  if (!victim.injured && chance(s.rng, INJURY_TUNING.contactPerDuel * victim.risk.contact)) injure(s, victim, "contact");
  if (chance(s.rng, TUNING.card.red)) {
    sendOff(s, offender);
    secs += TUNING.secs.card;
    text = `RED CARD! ${nameOf(offender)} is sent off`;
  } else if (chance(s.rng, TUNING.card.yellow * (inBox(ax, ay) ? 1.4 : 1) * (offender.yellow > 0 ? 0.2 : 1))) {
    secs += TUNING.secs.card;
    offender.yellow++;
    ot.yellow++;
    s.events.push(ev(s, "yellow", offender.side, offender.id));
    s.stoppageCredit += 0.5;
    text = `${nameOf(offender)} is booked`;
    if (offender.yellow >= 2) {
      sendOff(s, offender);
      text = `Second yellow! ${nameOf(offender)} is off`;
    }
  }
  s.ball = { x: fx(victim.side, ax), y: fy(victim.side, ay) };
  s.carrierId = null;
  if (inBox(ax, ay)) {
    s.restart = { kind: "penalty", side: victim.side };
    text = `PENALTY! ${text}`;
  } else {
    s.restart = { kind: "free_kick", side: victim.side, ax, ay };
  }
  s.possession = victim.side;
  return action(s, "dribble", victim, offender, from, false, secs, text);
}

function sendOff(s: MatchState, p: MatchPlayer): void {
  const t = team(s, p.side);
  p.red = true;
  t.red++;
  s.events.push(ev(s, "red", p.side, p.id));
  s.stoppageCredit++;
  removeFromPitch(s, p);
  if (p.role === "GK") {
    const keeperOnBench = t.players.find((m) => !m.onPitch && m.enteredAt === -1 && m.positions[0] === "GK" && !breaksLimit(t, null, m));
    if (t.autoSubs && keeperOnBench && t.subsUsed < s.maxSubs && t.pitch.length > 0) {
      const sacrifice = t.pitch.reduce((w, m) => (overallAt(m.attrs, m.role!) < overallAt(w.attrs, w.role!) ? m : w));
      substitute(s, t, sacrifice, keeperOnBench, "GK");
    } else if (t.pitch.length > 0) {
      const stand = t.pitch.reduce((b, m) => (m.attrs.goalkeeping > b.attrs.goalkeeping ? m : b));
      stand.role = "GK";
      stand.baseX = 5;
      stand.baseY = 50;
    }
  }
  p.role = null;
}

function removeFromPitch(s: MatchState, p: MatchPlayer): void {
  const t = team(s, p.side);
  p.onPitch = false;
  p.leftAt = s.elapsed;
  t.pitch = t.pitch.filter((m) => m !== p);
  if (s.carrierId === p.id) s.carrierId = null;
}

function duelInjuries(s: MatchState, a: MatchPlayer, b: MatchPlayer): void {
  for (const p of [a, b]) {
    if (!p.injured && chance(s.rng, INJURY_TUNING.contactPerDuel * p.risk.contact)) injure(s, p, "contact");
  }
}

/** Hurt in a tackle, a foul or a sprint: injuries.ts decides what it is and for how long. */
function injure(s: MatchState, p: MatchPlayer, cause: InjuryCause): void {
  const inj = rollInjury(s.rng, cause, p.risk);
  // Most minor knocks are played through: he carries on.
  if (playsThrough(s.rng, inj)) return;
  p.injured = true;
  s.injuries.push({ playerId: p.id, days: inj.days, description: inj.description, type: inj.type, ...(inj.recurrence ? { recurrence: true } : {}) });
  s.events.push(ev(s, "injury", p.side, p.id));
  s.stoppageCredit++;
  const t = team(s, p.side);
  if (t.autoSubs && t.subsUsed < s.maxSubs && p.role) {
    const repl = bestBench(t, p.role, p);
    if (repl) substitute(s, t, p, repl, p.role);
  }
}

// ---------------------------------------------------------------- substitutions and tactics

/**
 * Would bringing `inn` on for `out` break the league's limit on foreign players? On the pitch at
 * once (Switzerland, Greece), or taking part in the match at all (Czechia).
 */
function breaksLimit(t: TeamState, out: MatchPlayer | null, inn: MatchPlayer): boolean {
  const l = t.limit;
  if (!l || !l.ids.includes(inn.id)) return false;
  const counted = l.appear
    ? t.players.filter((p) => p.enteredAt !== -1)
    : t.pitch.filter((p) => p !== out);
  return counted.filter((p) => l.ids.includes(p.id)).length + 1 > l.max;
}

function limitReason(t: TeamState): string {
  const l = t.limit!;
  return l.appear ? `Only ${l.max} ${l.label} may play in a match` : `Only ${l.max} ${l.label} may be on the pitch at once`;
}

function bestBench(t: TeamState, role: Position, out: MatchPlayer | null = null): MatchPlayer | null {
  let best: MatchPlayer | null = null;
  let bestR = -1;
  for (const m of t.players) {
    if (m.onPitch || m.enteredAt !== -1 || m.red) continue;
    if (breaksLimit(t, out, m)) continue;
    if ((role === "GK") !== (m.positions[0] === "GK")) continue;
    const r = ratingInPosition(m, role) * (0.85 + 0.15 * m.condition / 100);
    if (r > bestR) { bestR = r; best = m; }
  }
  return best;
}

function substitute(s: MatchState, t: TeamState, out: MatchPlayer, inn: MatchPlayer, role: Position): void {
  const { minute } = matchMinute(s);
  inn.role = role;
  inn.slot = out.slot;
  inn.baseX = out.baseX;
  inn.baseY = out.baseY;
  inn.onPitch = true;
  inn.enteredAt = s.elapsed;
  inn.x = out.x;
  inn.y = out.y;
  const idx = t.pitch.indexOf(out);
  out.onPitch = false;
  out.leftAt = s.elapsed;
  out.role = null;
  if (idx >= 0) t.pitch[idx] = inn; else t.pitch.push(inn);
  if (s.carrierId === out.id) s.carrierId = inn.id;
  t.subsUsed++;
  // Changes at the same moment share a stoppage; half-time doesn't count as one.
  if (minute !== t.lastSubMinute && s.phase !== "half_time") t.subWindows++;
  t.lastSubMinute = minute;
  s.events.push(ev(s, "sub", t.side, out.id, inn.id));
  s.stoppageCredit += 0.5;
  updateMultipliers(s);
}

/** Stoppages a side may use for substitutions, half-time not counted (the real rule). */
export const MAX_STOPPAGES = 3;

/** Whether a substitution now would need a new stoppage, and how many are left. */
export function stoppages(s: MatchState, side: Side): { used: number; left: number; newOne: boolean } {
  const t = team(s, side);
  const newOne = s.phase !== "half_time" && matchMinute(s).minute !== t.lastSubMinute;
  return { used: t.subWindows, left: Math.max(0, MAX_STOPPAGES - t.subWindows), newOne };
}

function stoppageBlock(s: MatchState, side: Side): string | null {
  const st = stoppages(s, side);
  return st.newOne && st.left <= 0 ? `All ${MAX_STOPPAGES} stoppages for substitutions used: you can still make changes at half-time` : null;
}

/**
 * Make a substitution (for the user's side, or any side). Returns ok: false with a
 * reason if it is not allowed.
 */
export function makeSubstitution(s: MatchState, side: Side, outId: string, inId: string): { ok: boolean; reason?: string } {
  const t = team(s, side);
  if (s.phase === "full_time") return { ok: false, reason: "The match is over" };
  if (t.subsUsed >= s.maxSubs) return { ok: false, reason: `All ${s.maxSubs} substitutions used` };
  const out = t.pitch.find((p) => p.id === outId);
  if (!out || !out.role) return { ok: false, reason: "That player is not on the pitch" };
  const inn = t.players.find((p) => p.id === inId);
  if (!inn || inn.onPitch || inn.enteredAt !== -1 || inn.red) return { ok: false, reason: "That player is not available on the bench" };
  if (breaksLimit(t, out, inn)) return { ok: false, reason: limitReason(t) };
  const block = stoppageBlock(s, side);
  if (block) return { ok: false, reason: block };
  substitute(s, t, out, inn, out.role);
  return { ok: true };
}

/** Put a player in formation slot i of his team's shape. */
function seat(t: TeamState, p: MatchPlayer, i: number): void {
  const slot = FORMATIONS[t.tactics.formation][i];
  p.slot = i;
  p.role = slot.pos;
  p.baseX = slot.x;
  p.baseY = slot.y;
}

/** Players on the bench who can still come on. */
export function available(t: TeamState): MatchPlayer[] {
  return t.players.filter((p) => !p.onPitch && p.enteredAt === -1 && !p.red);
}

/**
 * Several changes at once: `plan` gives the slot of every player who should be on the pitch
 * afterwards. Players in it from the bench come on, players on the pitch left out go off, and
 * everyone else moves to his new slot. Returns ok: false with a reason, changing nothing, if
 * it is not allowed.
 */
export function reshape(s: MatchState, side: Side, plan: { playerId: string; slot: number }[]): { ok: boolean; reason?: string; subs?: { outId: string; inId: string }[] } {
  const t = team(s, side);
  if (s.phase === "full_time") return { ok: false, reason: "The match is over" };
  const slots = FORMATIONS[t.tactics.formation];
  if (plan.length !== t.pitch.length) return { ok: false, reason: `You need ${t.pitch.length} players on the pitch` };
  const ids = new Set(plan.map((x) => x.playerId));
  const used = new Set(plan.map((x) => x.slot));
  if (ids.size !== plan.length || used.size !== plan.length) return { ok: false, reason: "Each player and each position once" };
  if (plan.some((x) => x.slot < 0 || x.slot >= slots.length)) return { ok: false, reason: "No such position" };
  const bench = available(t);
  const ins = plan.filter((x) => !t.pitch.some((p) => p.id === x.playerId));
  for (const x of ins) if (!bench.some((p) => p.id === x.playerId)) return { ok: false, reason: "That player is not available on the bench" };
  const outs = t.pitch.filter((p) => !ids.has(p.id));
  if (ins.length > s.maxSubs - t.subsUsed) return { ok: false, reason: `Only ${s.maxSubs - t.subsUsed} substitution${s.maxSubs - t.subsUsed === 1 ? "" : "s"} left` };
  const block = ins.length ? stoppageBlock(s, side) : null;
  if (block) return { ok: false, reason: block };
  if (t.limit) {
    const l = t.limit;
    const after = plan.filter((x) => l.ids.includes(x.playerId)).length;
    const appeared = t.players.filter((p) => l.ids.includes(p.id) && p.enteredAt !== -1).length;
    const newOnes = ins.filter((x) => l.ids.includes(x.playerId)).length;
    if ((l.appear ? appeared + newOnes : after) > l.max) return { ok: false, reason: limitReason(t) };
  }
  const subs: { outId: string; inId: string }[] = [];
  ins.forEach((x, i) => {
    const out = outs[i];
    const inn = bench.find((p) => p.id === x.playerId)!;
    substitute(s, t, out, inn, out.role!);
    subs.push({ outId: out.id, inId: inn.id });
  });
  for (const x of plan) seat(t, t.pitch.find((p) => p.id === x.playerId)!, x.slot);
  updateMultipliers(s);
  return { ok: true, subs };
}

/**
 * The best slots for a group of players among the given slots: highest rating in position
 * (allowing for tiredness), found greedily and then improved by swapping pairs.
 */
export function bestSeats<P extends { id: string; attrs: MatchPlayer["attrs"]; positions: Position[]; condition: number }>(
  players: P[], slotIndices: number[], formation: Tactics["formation"],
): Map<string, number> {
  const slots = FORMATIONS[formation];
  const score = (p: P, i: number) => ratingInPosition(p, slots[i].pos) * (0.8 + 0.2 * p.condition / 100);
  const pairs: { p: P; i: number; r: number }[] = [];
  for (const p of players) for (const i of slotIndices) pairs.push({ p, i, r: score(p, i) });
  pairs.sort((a, b) => b.r - a.r);
  const at = new Map<string, number>();
  const taken = new Set<number>();
  for (const { p, i } of pairs) {
    if (at.has(p.id) || taken.has(i)) continue;
    at.set(p.id, i);
    taken.add(i);
  }
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (const a of players) for (const b of players) {
      if (a === b) continue;
      const ia = at.get(a.id)!;
      const ib = at.get(b.id)!;
      if (score(a, ib) + score(b, ia) > score(a, ia) + score(b, ib) + 1e-9) {
        at.set(a.id, ib);
        at.set(b.id, ia);
        improved = true;
      }
    }
  }
  return at;
}

/** Change a side's tactics mid-match. A new formation re-seats the players on the pitch. */
export function setTactics(s: MatchState, side: Side, tactics: Tactics): void {
  const t = team(s, side);
  const changed = tactics.formation !== t.tactics.formation;
  t.tactics = { ...tactics };
  if (!changed) return;
  const slots = FORMATIONS[tactics.formation];
  const assigned = new Set<number>();
  const keeper = t.pitch.find((p) => p.role === "GK");
  const outfield = t.pitch.filter((p) => p !== keeper);
  if (keeper) { seat(t, keeper, 0); assigned.add(0); }
  const pairs: { p: MatchPlayer; i: number; r: number }[] = [];
  for (const p of outfield) for (let i = 1; i < slots.length; i++) pairs.push({ p, i, r: ratingInPosition(p, slots[i].pos) });
  pairs.sort((a, b) => b.r - a.r);
  const done = new Set<MatchPlayer>();
  for (const { p, i } of pairs) {
    if (done.has(p) || assigned.has(i)) continue;
    seat(t, p, i);
    done.add(p);
    assigned.add(i);
  }
  updateMultipliers(s);
}

function autoSubCheck(s: MatchState, t: TeamState): void {
  if (!t.autoSubs || t.subsUsed >= s.maxSubs || s.half !== 2) return;
  const { minute } = matchMinute(s);
  const checkpoints = [58, 68, 76, 84];
  let cp = 0;
  for (const c of checkpoints) if (minute >= c) cp = c;
  if (cp === 0 || t.lastSubCheck >= cp) return;
  t.lastSubCheck = cp;
  if (t.subWindows >= MAX_STOPPAGES) return;
  const threshold = cp >= 76 ? 82 : 74;
  const tired = t.pitch.filter((p) => p.role !== "GK" && p.condition < threshold).sort((a, b) => a.condition - b.condition);
  const oppGoals = team(s, other(t.side)).goals;
  const losing = t.goals < oppGoals;
  let budget = Math.min(2, s.maxSubs - t.subsUsed);
  for (const out of tired) {
    if (budget <= 0) break;
    let role = out.role!;
    if (losing && cp >= 68 && POSITION_GROUP[role] === "DEF" && t.pitch.filter((p) => p.role && POSITION_GROUP[p.role] === "DEF").length > 3) {
      // Chasing the game: swap a tired defender for an attacker, keep his slot.
      const att = bestBench(t, "ST", out);
      if (att) { substitute(s, t, out, att, role); budget--; continue; }
    }
    const repl = bestBench(t, role, out);
    if (!repl) continue;
    substitute(s, t, out, repl, role);
    budget--;
  }
}

// ---------------------------------------------------------------- restarts

function takeRestart(s: MatchState): ActionInfo {
  const r = s.restart!;
  s.restart = null;
  const t = team(s, r.side);
  const from = { x: s.ball.x, y: s.ball.y };
  switch (r.kind) {
    case "kickoff": {
      const taker = t.pitch.find((p) => p.role === "ST") ?? t.pitch.find((p) => p.role !== "GK") ?? t.pitch[0];
      const recv = t.pitch.find((p) => p.role === "CM" || p.role === "DM") ?? taker;
      s.ball = { x: 50, y: 50 };
      s.lastPass = null;
      giveBallAt(s, recv, 45, 50);
      return action(s, "kickoff", taker, recv, { x: 50, y: 50 }, true, 3, "Kick-off");
    }
    case "goal_kick": {
      const gk = goalkeeper(t) ?? t.pitch[0];
      giveBallAt(s, gk, 6, 50);
      const info = doPass(s, t, gk, 6, 50, chance(s.rng, 0.5) ? "long_pass" : "short_pass", 0);
      info.type = "goal_kick";
      info.seconds += TUNING.secs.goal_kick;
      return info;
    }
    case "corner": {
      t.corners++;
      const taker = (t.setPieceTakerId && t.pitch.find((p) => p.id === t.setPieceTakerId)) ||
        t.pitch.filter((p) => p.role !== "GK").reduce((b, p) => (p.attrs.crossing > b.attrs.crossing ? p : b));
      giveBallAt(s, taker, 99.5, r.top ? 1 : 99);
      const info = doCross(s, t, taker, TUNING.cross.cornerDelivery + 0.004 * (eff(taker, "crossing") - 65), true);
      if (info.type === "cross") info.type = "corner";
      return info;
    }
    case "free_kick": {
      const { ax, ay } = r;
      if (ax >= 72 && ay > 28 && ay < 72 && chance(s.rng, 0.45)) {
        const taker = (t.setPieceTakerId && t.pitch.find((p) => p.id === t.setPieceTakerId)) ||
          t.pitch.reduce((b, p) => (p.attrs.longShots > b.attrs.longShots ? p : b));
        giveBallAt(s, taker, ax, ay);
        s.lastPass = null;
        const info = shoot(s, t, taker, ax, ay, "free_kick", from);
        info.seconds += TUNING.secs.foul;
        return info;
      }
      if (ax >= 64) {
        const taker = (t.setPieceTakerId && t.pitch.find((p) => p.id === t.setPieceTakerId)) ||
          t.pitch.reduce((b, p) => (p.attrs.crossing > b.attrs.crossing ? p : b));
        giveBallAt(s, taker, ax, ay);
        return doCross(s, t, taker, 0.42 + 0.004 * (eff(taker, "crossing") - 65), true);
      }
      const taker = closestOf(t, ax, ay) ?? t.pitch[0];
      giveBallAt(s, taker, ax, ay);
      return doPass(s, t, taker, ax, ay, ax < 40 && chance(s.rng, 0.4) ? "long_pass" : "short_pass", 0);
    }
    case "penalty": {
      const taker = (t.penaltyTakerId && t.pitch.find((p) => p.id === t.penaltyTakerId)) ||
        t.pitch.filter((p) => p.role !== "GK").reduce((b, p) => (p.attrs.finishing > b.attrs.finishing ? p : b));
      giveBallAt(s, taker, 89.5, 50);
      s.lastPass = null;
      return shoot(s, t, taker, 89.5, 50, "penalty", from, 40);
    }
  }
}

// ---------------------------------------------------------------- the tick

function openPlay(s: MatchState): ActionInfo {
  const t = team(s, s.possession);
  let p = findPlayer(s, s.carrierId);
  if (!p || !p.onPitch) {
    p = closestOf(t, fx(t.side, s.ball.x), fy(t.side, s.ball.y), false) ?? t.pitch[0];
    s.carrierId = p.id;
  }
  let ax = fx(t.side, s.ball.x);
  let ay = fy(t.side, s.ball.y);
  // He usually carries it a few yards first, as real players do, then decides from there.
  const C = TUNING.carry;
  const carried = p.role !== "GK" && chance(s.rng, C.share);
  if (carried) {
    let b = C.bands.findIndex((e) => ax < e);
    if (b < 0) b = C.bands.length;
    const fwd = clamp(C.forward[b] + normal(s.rng) * C.spread[b], -8, 25) / 1.05;
    const side = (Math.abs(normal(s.rng)) * C.across[b] / 0.68) * (chance(s.rng, 0.5) ? 1 : -1);
    ax = clamp(ax + fwd, 2, 97);
    ay = clamp(ay + side, 3, 97);
    giveBallAt(s, p, ax, ay);
  }
  const { pressure, defender } = pressureOn(s, t.side, ax, ay);
  // Pressing sometimes ends in a foul before the carrier can act.
  if (defender && p.role !== "GK") {
    const press = team(s, defender.side).tactics.pressing;
    const pf = TUNING.pressFoul * (0.4 + pressure) * (press === "high" ? 1.25 : press === "low" ? 0.8 : 1) * (inBox(ax, ay) ? TUNING.pressFoulInBox : 1);
    if (chance(s.rng, pf)) return commitFoul(s, defender, p, ax, ay, { x: s.ball.x, y: s.ball.y });
  }
  const choice = chooseAction(s, t, p, ax, ay, pressure);
  const info = ((): ActionInfo => {
    switch (choice) {
      case "short_pass":
      case "long_pass":
      case "through_ball":
        return doPass(s, t, p, ax, ay, choice, pressure);
      case "dribble":
        return doDribble(s, t, p, ax, ay, pressure);
      case "cross":
        return doCross(s, t, p, TUNING.cross.base + TUNING.cross.coef * (eff(p, "crossing") - 65) - 0.1 * pressure, false);
      case "shot":
        return shoot(s, t, p, ax, ay, "foot", { x: s.ball.x, y: s.ball.y });
      case "hold":
        return doHold(s, p, ax, ay);
    }
  })();
  // The carry before it takes time too.
  if (carried) info.seconds += C.secs;
  return info;
}

/**
 * Play one action and move the clock on. Returns the events it produced and a
 * description of the action for the viewer. Safe to call after full time (does nothing).
 */
export function step(s: MatchState): StepResult {
  if (s.phase === "full_time") return { events: [], action: null };
  const before = s.events.length;
  if (s.phase === "half_time") {
    s.phase = "second_half";
    s.half = 2;
    s.clock = 0;
    s.stoppageCredit = 0;
    s.restart = { kind: "kickoff", side: other(s.firstKickoff) };
    s.possession = other(s.firstKickoff);
    s.ball = { x: 50, y: 50 };
    s.carrierId = null;
    updatePositions(s);
    s.events.push(ev(s, "kickoff", null, null));
    return { events: s.events.slice(before), action: null };
  }

  const side = s.possession;
  const wasRestart = s.restart !== null;
  const info = wasRestart ? takeRestart(s) : openPlay(s);
  s.tick++;
  const secs = info.seconds;
  s.clock += secs;
  s.elapsed += secs;
  if (!wasRestart) team(s, side).possessionSeconds += Math.min(secs, 8);

  // Momentum: territory and threat, decaying.
  const axNow = fx(info.side, s.ball.x);
  const sign = info.side === "home" ? 1 : -1;
  let push = axNow > 66 ? 2.5 : axNow < 33 ? -0.5 : 0.5;
  if (info.type === "shot" || info.type === "header") push += 6;
  s.momentum = clamp(s.momentum * 0.95 + sign * push, -100, 100);

  applyFatigue(s, secs);
  updateMultipliers(s);
  autoSubCheck(s, s.home);
  autoSubCheck(s, s.away);
  if (s.half === 2) { rethink(s, s.home); rethink(s, s.away); }

  // End of a half?
  if (s.clock >= HALF_SECONDS && s.added[s.half - 1] < 0) {
    const base = s.half === 1 ? 45 : 150;
    s.added[s.half - 1] = Math.round(base + s.stoppageCredit * 30 + int(s.rng, 0, s.half === 1 ? 100 : 130));
  }
  if (s.added[s.half - 1] >= 0 && s.clock >= HALF_SECONDS + s.added[s.half - 1] && s.restart?.kind !== "penalty") {
    if (s.half === 1) {
      s.events.push(ev(s, "half_time", null, null));
      s.phase = "half_time";
    } else {
      s.events.push(ev(s, "full_time", null, null));
      s.phase = "full_time";
    }
  }
  updatePositions(s);
  s.lastAction = info;
  return { events: s.events.slice(before), action: info };
}

/** A computer manager looks at the score and changes his mentality, tempo and press (never the formation). */
function rethink(s: MatchState, t: TeamState): void {
  if (!t.plan) return;
  const lead = t.goals - team(s, other(t.side)).goals;
  const want = inMatchTactics(t.plan.tactics, matchMinute(s).minute, lead, t.plan.pragmatism);
  if (want.mentality !== t.tactics.mentality || want.tempo !== t.tactics.tempo || want.pressing !== t.tactics.pressing) {
    t.tactics = { ...t.tactics, mentality: want.mentality, tempo: want.tempo, pressing: want.pressing };
  }
}

/** Play the rest of the match at full speed. */
export function simulateToEnd(s: MatchState): MatchState {
  let guard = 0;
  while (s.phase !== "full_time" && guard++ < 5000) step(s);
  return s;
}

// ---------------------------------------------------------------- the result

function teamStats(t: TeamState, o: TeamState): TeamMatchStats {
  const total = t.possessionSeconds + o.possessionSeconds || 1;
  return {
    goals: t.goals,
    shots: t.shots,
    shotsOnTarget: t.shotsOnTarget,
    xg: round2(t.xg),
    possession: Math.round((100 * t.possessionSeconds) / total),
    passes: t.passes,
    passAccuracy: t.passes ? Math.round((100 * t.passesCompleted) / t.passes) : 0,
    corners: t.corners,
    fouls: t.fouls,
    yellow: t.yellow,
    red: t.red,
  };
}

/**
 * Match rating, 3.0 to 10.0. Everyone starts at 6.0; involvement and outcomes move it.
 * Defenders and keepers also carry goals conceded and clean sheets; everyone shares a
 * little of the result.
 */
function rate(p: MatchPlayer, minutes: number, teamGoals: number, oppGoals: number, rng: MatchState["rng"]): number {
  const r = baseRating(p, minutes, teamGoals, oppGoals) + normal(rng, 0, 0.15);
  return Math.round(clamp(r, 3, 10) * 10) / 10;
}

/** A player's rating so far, as the match report will work it out (without its small random touch). */
export function liveRating(s: MatchState, p: MatchPlayer): number {
  const t = team(s, p.side);
  const o = team(s, other(p.side));
  const left = p.leftAt >= 0 ? p.leftAt : s.elapsed;
  const minutes = Math.max(1, Math.round((left - Math.max(0, p.enteredAt)) / 60));
  return Math.round(clamp(baseRating(p, minutes, t.goals, o.goals), 3, 10) * 10) / 10;
}

function baseRating(p: MatchPlayer, minutes: number, teamGoals: number, oppGoals: number): number {
  const c = p.c;
  const group = POSITION_GROUP[(p.positions[0] ?? "CM") as Position];
  let r = 5.78;
  r += c.goals * (group === "DEF" ? 1.2 : 1.0);
  r += c.assists * 0.6;
  r += c.keyPasses * 0.15;
  r += c.shotsOnTarget * 0.08 - (c.shots - c.shotsOnTarget) * 0.03;
  r += c.passesCompleted * 0.012 - (c.passes - c.passesCompleted) * 0.035;
  r += c.dribblesWon * 0.1 - c.dispossessed * 0.06;
  r += c.tackles * 0.12 + c.interceptions * 0.1 + c.clearances * 0.06 + c.aerialsWon * 0.05;
  r -= c.fouls * 0.05 + p.yellow * 0.3 + (p.red ? 1.5 : 0) + c.errors * 0.6;
  if (group === "GK") {
    r += c.saves * 0.3 - c.goalsConceded * 0.3;
    if (c.goalsConceded === 0 && minutes >= 60) r += 0.6;
  } else if (group === "DEF") {
    r -= c.goalsConceded * 0.15;
    if (c.goalsConceded === 0 && minutes >= 60) r += 0.4;
  }
  r += teamGoals > oppGoals ? 0.3 : teamGoals < oppGoals ? -0.3 : 0;
  if (minutes < 20) r = 6.0 + (r - 6.0) * 0.5;
  return r;
}

/** Turn a finished (or abandoned) match into the shared MatchResult shape. */
export function finalize(s: MatchState): MatchResult {
  const end = s.elapsed;
  const lines: PlayerMatchLine[] = [];
  for (const t of [s.home, s.away]) {
    const o = team(s, other(t.side));
    for (const p of t.players) {
      if (p.enteredAt < 0) continue;
      const left = p.leftAt >= 0 ? p.leftAt : end;
      const minutes = Math.max(1, Math.round(Math.min(90, ((left - p.enteredAt) / Math.max(end, 1)) * 90)));
      lines.push({
        playerId: p.id,
        side: t.side,
        started: p.started,
        minutes,
        goals: p.c.goals,
        assists: p.c.assists,
        shots: p.c.shots,
        shotsOnTarget: p.c.shotsOnTarget,
        xg: round2(p.c.xg),
        keyPasses: p.c.keyPasses,
        tackles: p.c.tackles,
        interceptions: p.c.interceptions,
        saves: p.c.saves,
        yellow: p.yellow,
        red: p.red ? 1 : 0,
        rating: rate(p, minutes, t.goals, o.goals, s.rng),
      });
    }
  }
  return {
    homeGoals: s.home.goals,
    awayGoals: s.away.goals,
    home: teamStats(s.home, s.away),
    away: teamStats(s.away, s.home),
    events: s.events.filter((e) => e.type !== "shot_missed" && e.type !== "shot_saved" && e.type !== "shot_blocked"),
    players: lines,
    injuries: s.injuries.slice(),
  };
}

/** Convenience: build, play and report a whole match in one call. */
export function playMatch(input: MatchInput): MatchResult {
  return finalize(simulateToEnd(createMatch(input)));
}

/** Final condition of every player who took part (for the season loop to store). */
export function finalConditions(s: MatchState): { playerId: string; condition: number }[] {
  const out: { playerId: string; condition: number }[] = [];
  for (const t of [s.home, s.away]) for (const p of t.players) if (p.enteredAt >= 0) out.push({ playerId: p.id, condition: Math.round(p.condition) });
  return out;
}
