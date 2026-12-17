/**
 * The commentary director: turns each engine step into what the two commentators say.
 * Pure and testable; the player (player.ts) decides whether there is room to say it and plays the clips.
 *
 * George (lead) calls the play and every name; Fable (co) adds a word after big moments and in quiet spells.
 */
import type { ActionInfo, MatchState, Side, StepResult } from "../../engine/match/types";
import type { MatchEvent } from "../../engine/types";

export type Role = "lead" | "co";

/** One thing to say: a phrase key, with what fills its slot, or the score read out. */
export interface Line {
  role: Role;
  key?: string;
  /** Player id for {name}, club id for {club}, a number for {n}. */
  name?: string;
  club?: string;
  n?: number;
  /** "Arsenal two, Chelsea one". */
  score?: { home: string; away: string; h: number; a: number };
  /** 3 goals, reds, half and full time; 2 chances, cards, changes; 1 the run of play; 0 filler. */
  pri: number;
  /** Real seconds it may wait in the queue before it is stale. */
  ttl: number;
  /** Stops whatever is being said and clears the queue (goals). */
  cut?: boolean;
}

export const DIRECTOR_TUNING = {
  /** Chance of the co-commentator adding a word after a chance, card or change. */
  coAfter: 0.45,
  /** And after a goal. */
  coGoal: 0.85,
  /** Game minutes between the co-commentator's words on how the game is going. */
  coGap: 7,
  /** Game minutes without a chance before the co-commentator calls it quiet. */
  lull: 9,
  /** Chance a completed pass gets the receiver's name, when nothing else is said. */
  receive: 0.35,
  /** Further from goal than this (pitch units) is a long-range shot. */
  longRange: 22,
  /** A free kick nearer the goal than this is dangerous. */
  danger: 30,
  /** xG at or above this makes a save great and a miss a big one. */
  bigChance: 0.3,
  /** From this minute a goal that changes the result is a late one. */
  late: 85,
};

const TIME_MARKS = [15, 30, 60, 75, 85];

export interface DirectorContext {
  homeClub: string;
  awayClub: string;
  /** 1, 2, 4 or 8: faster play leaves less room to talk. */
  speed: number;
  rng?: () => number;
}

/** What the director remembers between steps. */
export class Director {
  private goals = new Map<string, number>();
  private wasBehind: Record<Side, boolean> = { home: false, away: false };
  private lastChance = 0;
  private lastCo = 0;
  private marks = new Set<number>();
  private addedSaid = new Set<number>();
  /** The next kick-off starts a half: the first, or the second once half time is over. */
  private kickoff: 1 | 2 | null = 1;
  private rng: () => number;

  constructor(private ctx: DirectorContext) {
    this.rng = ctx.rng ?? Math.random;
  }

  setSpeed(speed: number) {
    this.ctx.speed = speed;
  }

  /** Lines for one step, in the order they are said. `s` is the state after the step. */
  step(s: MatchState, res: StepResult): Line[] {
    const out: Line[] = [];
    const minute = matchMinuteOf(s);
    const quiet = this.ctx.speed >= 4;
    const busy = this.ctx.speed >= 2;
    const chance = (p: number) => this.rng() < (busy ? p * 0.5 : p);

    if (res.events.some((e) => e.type === "kickoff") && s.half === 2) this.kickoff = 2;
    // The run of play: said before what came of it (a shot, then the save).
    if (!quiet && res.action) this.action(res.action, res.events, out);
    else if (res.action?.type === "kickoff") this.kickoff = null;

    for (const e of res.events) this.event(e, s, minute, out, quiet, chance);

    if (res.events.some((e) => CHANCES.has(e.type))) this.lastChance = minute;

    if (!quiet) {
      // Time checks and the board for added time.
      for (const m of TIME_MARKS) {
        if (minute >= m && !this.marks.has(m)) {
          this.marks.add(m);
          if (minute - m <= 1) out.push({ role: "lead", key: `time.${m}`, pri: 0, ttl: 4 });
        }
      }
      const half = s.half - 1;
      if (s.added[half] > 0 && !this.addedSaid.has(half) && s.phase !== "half_time" && s.phase !== "full_time") {
        this.addedSaid.add(half);
        out.push({ role: "lead", key: "added_time", n: Math.min(10, Math.max(1, Math.round(s.added[half] / 60))), pri: 1, ttl: 8 });
      }
      // The co-commentator on how the game is going, now and then.
      // Only over the run of play, which makes way for it.
      if (!busy && out.every((l) => l.pri === 0) && minute - this.lastCo >= DIRECTOR_TUNING.coGap && minute > 5) {
        const key = this.mood(s, minute);
        if (key) {
          this.lastCo = minute;
          out.length = 0;
          out.push({ role: "co", key, pri: 1, ttl: 4 });
        }
      }
    }
    return out;
  }

  private action(a: ActionInfo, events: MatchEvent[], out: Line[]) {
    const T = DIRECTOR_TUNING;
    const attackX = a.side === "home" ? 100 : 0;
    const dist = Math.hypot(a.from.x - attackX, (a.from.y - 50) * 0.65);
    const offside = /flagged offside/i.test(a.text);
    switch (a.type) {
      case "kickoff":
        if (this.kickoff) out.push({ role: "lead", key: this.kickoff === 2 ? "kickoff.second" : "kickoff.first", club: this.club(a.side), pri: 2, ttl: 5 });
        this.kickoff = null;
        return;
      case "short_pass":
        if (!a.success) out.push({ role: "lead", key: "intercept", pri: 0, ttl: 2 });
        else if (a.targetId && this.rng() < T.receive) out.push({ role: "lead", key: "receive", name: a.targetId, pri: 0, ttl: 1.5 });
        return;
      case "long_pass":
        if (offside) return void out.push({ role: "lead", key: "offside", name: a.targetId ?? undefined, pri: 1, ttl: 3 });
        out.push({ role: "lead", key: "pass.long", name: a.playerId, pri: 0, ttl: 2 });
        if (a.success && a.targetId) out.push({ role: "lead", key: "pass.long.target", name: a.targetId, pri: 0, ttl: 2.5 });
        return;
      case "through_ball":
        if (offside) return void out.push({ role: "lead", key: "offside", name: a.targetId ?? undefined, pri: 1, ttl: 3 });
        out.push(a.success
          ? { role: "lead", key: "through", name: a.targetId ?? undefined, pri: 1, ttl: 2.5 }
          : { role: "lead", key: "through.fail", pri: 1, ttl: 2 });
        return;
      case "dribble":
        out.push(a.success
          ? { role: "lead", key: "dribble.win", name: a.playerId, pri: 1, ttl: 2 }
          : { role: "lead", key: "dribble.lose", pri: 0, ttl: 2 });
        return;
      case "cross":
        out.push({ role: "lead", key: "cross", name: a.playerId, pri: 1, ttl: 2 });
        if (!a.success) out.push({ role: "lead", key: "cross.fail", pri: 0, ttl: 2.5 });
        return;
      case "clearance":
        out.push({ role: "lead", key: "clearance", pri: 0, ttl: 2 });
        return;
      case "corner":
        out.push({ role: "lead", key: "corner", club: this.club(a.side), pri: 1, ttl: 3 });
        out.push({ role: "lead", key: "corner.taker", name: a.playerId, pri: 1, ttl: 4 });
        return;
      case "free_kick":
        out.push(dist < T.danger
          ? { role: "lead", key: "freekick.danger", name: a.playerId, pri: 1, ttl: 4 }
          : { role: "lead", key: "freekick", pri: 0, ttl: 3 });
        return;
      case "penalty":
        out.push({ role: "lead", key: "penalty.award", pri: 3, ttl: 6 });
        out.push({ role: "lead", key: "penalty.taker", name: a.playerId, pri: 3, ttl: 8 });
        return;
      case "shot":
      case "header": {
        // A goal is called in full by the goal lines; the strike is only said before saves, misses and blocks.
        if (events.some((e) => GOALS.has(e.type))) return;
        const key = a.type === "header" ? "header" : dist > T.longRange ? "shot.long" : "shot";
        out.push({ role: "lead", key, name: a.playerId, pri: 2, ttl: 2.5 });
        return;
      }
      default:
        return;
    }
  }

  private event(e: MatchEvent, s: MatchState, minute: number, out: Line[], quiet: boolean, chance: (p: number) => boolean) {
    const T = DIRECTOR_TUNING;
    const big = (e.xg ?? 0) >= T.bigChance;
    const co = (key: string, p = T.coAfter) => {
      if (!quiet && chance(p)) {
        out.push({ role: "co", key, pri: 1, ttl: 6 });
        this.lastCo = minute;
      }
    };
    switch (e.type) {
      case "goal":
      case "penalty_goal":
      case "own_goal":
        return this.goal(e, s, minute, out, quiet, chance);
      case "shot_saved":
        if (quiet) return;
        out.push({ role: "lead", key: big ? "save.great" : "save", name: keeperOf(s, e) ?? undefined, pri: 2, ttl: 4 });
        return co("save");
      case "shot_missed":
        if (quiet) return;
        out.push({ role: "lead", key: big ? "miss.big" : "miss", pri: 2, ttl: 4 });
        return co("miss", big ? T.coAfter : T.coAfter * 0.5);
      case "shot_blocked":
        if (quiet) return;
        out.push({ role: "lead", key: "blocked", pri: 2, ttl: 3 });
        return co("blocked", T.coAfter * 0.5);
      case "woodwork":
        if (quiet) return;
        out.push({ role: "lead", key: "woodwork", pri: 2, ttl: 4 });
        return co("woodwork", 0.8);
      case "penalty_miss":
        out.push({ role: "lead", key: "penalty.miss", pri: 3, ttl: 5, cut: true });
        return co("miss", 0.8);
      case "yellow":
        if (quiet) return;
        out.push({ role: "lead", key: "yellow", name: e.playerId ?? undefined, pri: 2, ttl: 5 });
        return co("yellow", T.coAfter * 0.6);
      case "red":
        out.push({ role: "lead", key: "red", name: e.playerId ?? undefined, pri: 3, ttl: 6, cut: true });
        return co("red", 0.9);
      case "injury":
        if (quiet) return;
        out.push({ role: "lead", key: "injury", name: e.playerId ?? undefined, pri: 2, ttl: 6 });
        return co("injury", T.coAfter * 0.6);
      case "sub":
        if (quiet) return;
        out.push({ role: "lead", key: "sub.intro", club: this.club(e.side ?? "home"), pri: 1, ttl: 8 });
        if (e.playerId) out.push({ role: "lead", key: "sub.off", name: e.playerId, pri: 1, ttl: 10 });
        if (e.otherPlayerId) out.push({ role: "lead", key: "sub.on", name: e.otherPlayerId, pri: 1, ttl: 12 });
        return co("sub", T.coAfter * 0.4);
      case "half_time":
        out.push({ role: "lead", key: "half_time", pri: 3, ttl: 25 });
        out.push({ ...this.score(s, 3), ttl: 28 });
        if (!quiet) out.push({ role: "co", key: "half_time", pri: 3, ttl: 32 });
        return;
      case "full_time": {
        out.push({ role: "lead", key: "full_time", pri: 3, ttl: 25 });
        const h = s.home.goals, a = s.away.goals;
        out.push(h === a ? { role: "lead", key: "full_time.draw", pri: 3, ttl: 27 } : { role: "lead", key: "full_time.win", club: h > a ? this.ctx.homeClub : this.ctx.awayClub, pri: 3, ttl: 27 });
        out.push({ ...this.score(s, 3), ttl: 30 });
        if (!quiet) out.push({ role: "co", key: "full_time", pri: 3, ttl: 34 });
        return;
      }
      default:
        return;
    }
  }

  private goal(e: MatchEvent, s: MatchState, minute: number, out: Line[], quiet: boolean, chance: (p: number) => boolean) {
    const T = DIRECTOR_TUNING;
    const side = e.side ?? "home";
    const other: Side = side === "home" ? "away" : "home";
    const mine = s[side].goals, theirs = s[other].goals; // after the goal
    const club = this.club(side);
    const say = (key: string, extra: Partial<Line> = {}): Line => ({ role: "lead", key, pri: 3, ttl: 8, ...extra });

    if (e.type === "own_goal") {
      out.push(say("goal.own", { name: e.playerId ?? undefined, cut: true, ttl: 6 }));
    } else {
      const count = (this.goals.get(e.playerId ?? "") ?? 0) + 1;
      if (e.playerId) this.goals.set(e.playerId, count);
      const header = s.lastAction?.type === "header";
      const from = s.lastAction?.from;
      const dist = from ? Math.hypot(from.x - (side === "home" ? 100 : 0), (from.y - 50) * 0.65) : 0;
      let key = "goal";
      if (e.type === "penalty_goal") key = "goal.penalty";
      else if (minute >= T.late && mine - theirs >= 0 && mine - theirs <= 1) key = "goal.late";
      else if (this.wasBehind[side] && mine - theirs === 1) key = "goal.comeback";
      else if (mine === theirs) key = "goal.equaliser";
      else if (mine === 1 && theirs === 0) key = "goal.opener";
      else if (mine - theirs === 1) key = "goal.ahead";
      else if (mine - theirs >= 2) key = "goal.extend";
      else if (theirs - mine >= 2 && minute >= 75) key = "goal.consolation";
      else if (header) key = "goal.header";
      else if (dist > T.longRange) key = "goal.long";
      const calm = key === "goal.consolation";
      out.push(say(key, { club, cut: true, ttl: 6, pri: 3 }));
      if (count === 3) out.push(say("goal.hattrick", { name: e.playerId ?? undefined }));
      else if (e.playerId) out.push(say("goal.scorer", { name: e.playerId }));
      if (count === 2) out.push(say("goal.brace", { name: e.playerId ?? undefined, pri: 2 }));
      if (e.otherPlayerId && !calm) out.push(say("goal.assist", { name: e.otherPlayerId, pri: 2 }));
    }
    if (s.home.goals + s.away.goals >= 2) out.push(this.score(s, 2));

    if (!quiet && chance(T.coGoal)) {
      const late = minute >= T.late && Math.abs(mine - theirs) <= 1;
      const key = e.type === "own_goal" ? "goal.poor"
        : late ? "goal.late"
        : mine === theirs ? "goal.equaliser"
        : mine - theirs >= 2 ? "goal.extend"
        : "goal.good";
      out.push({ role: "co", key, pri: 2, ttl: 15 });
      this.lastCo = minute;
    }
    if (theirs > mine) this.wasBehind[side] = true;
    if (mine > theirs) this.wasBehind[other] = true;
    this.lastChance = minute;
  }

  /** How the game is going, for the co-commentator, or nothing worth saying. */
  private mood(s: MatchState, minute: number): string | null {
    const lead = s.home.goals - s.away.goals;
    if (minute - this.lastChance >= DIRECTOR_TUNING.lull) return "lull";
    if (lead !== 0 && minute >= 60) return this.rng() < 0.5 ? "chasing" : "holding";
    if (Math.abs(s.momentum) >= 35) return "dominant";
    if (Math.abs(s.momentum) >= 20 && inBoxNow(s)) return "danger";
    if (lead === 0 && this.rng() < 0.6) return "even";
    return null;
  }

  private club(side: Side): string {
    return side === "home" ? this.ctx.homeClub : this.ctx.awayClub;
  }

  private score(s: MatchState, pri: number): Line {
    return { role: "lead", score: { home: this.ctx.homeClub, away: this.ctx.awayClub, h: s.home.goals, a: s.away.goals }, pri, ttl: 12 };
  }
}

const GOALS = new Set(["goal", "penalty_goal", "own_goal"]);
const CHANCES = new Set(["goal", "penalty_goal", "own_goal", "shot_saved", "shot_missed", "woodwork", "penalty_miss", "shot_blocked"]);

function matchMinuteOf(s: MatchState): number {
  const m = Math.floor(s.clock / 60) + 1;
  return (s.half === 1 ? 0 : 45) + Math.min(45, m);
}

function inBoxNow(s: MatchState): boolean {
  const { x, y } = s.ball;
  return (x <= 15.7 || x >= 84.3) && y >= 20.3 && y <= 79.7;
}

/** The keeper who made a save: the shot's target in the engine, else the defending side's keeper. */
function keeperOf(s: MatchState, e: MatchEvent): string | null {
  if (s.lastAction?.targetId && (s.lastAction.type === "shot" || s.lastAction.type === "header")) return s.lastAction.targetId;
  const team = e.side === "home" ? s.away : s.home;
  return team.players.find((p) => p.role === "GK" || p.positions?.[0] === "GK")?.id ?? null;
}

/** A variant for a key, avoiding the last ones used: each key cycles through its lines in a shuffled order. */
export class Bag {
  private order = new Map<string, number[]>();
  constructor(private rng: () => number = Math.random) {}
  pick(key: string, usable: number[]): number | null {
    if (usable.length === 0) return null;
    let q = (this.order.get(key) ?? []).filter((i) => usable.includes(i));
    if (q.length === 0) {
      q = [...usable];
      for (let i = q.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [q[i], q[j]] = [q[j], q[i]];
      }
    }
    const i = q.shift()!;
    this.order.set(key, q);
    return i;
  }
}
