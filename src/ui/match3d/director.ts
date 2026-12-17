/**
 * Acts out the match engine's steps in 3D. The engine stays in charge: each step says who played the
 * ball, from where, where it ended up and who has it now, and where every player stands. The director
 * turns that into movement a viewer can follow, at real speed: the man on the ball gets to it and
 * kicks, the ball travels (along the grass, in an arc, or at goal), the man it is meant for runs to
 * meet it, and everyone else heads for the spot the engine gives him, speeding up and pulling up like
 * a person (the movement model of the 3D demos, checked against real tracking data). Set pieces get a
 * moment for players to take their places. Nothing here feeds back into the engine.
 *
 * Coordinates: the engine's 0-100 pitch (home attacks towards x = 100) becomes metres with the
 * centre spot at the origin: X = (x - 50) × 1.05 along the pitch, Z = (y - 50) × 0.68 across it.
 */
import * as THREE from "three";
import type { ActionInfo, MatchState, Restart, Side } from "../../engine/match/types";
import type { MatchEvent } from "../../engine/types";
import { figure, nameTag, pose, type Kit, type PoseState } from "./figure";
import { BALL_R, type Stage } from "./stage";

type V3 = THREE.Vector3;
const V = THREE.Vector3;

/** Running speeds (m/s): routine movement walks or jogs by how far the spot is; jobs that matter run. */
const SPEED = { jog: 6.4, run: 8.4, press: 7.6, dribble: 6.2, keeper: 11 };
/** Getting going and pulling up (m/s²), as in the demos. */
const MOVE = { acc: 6, fade: 0.036, brake: 8, ease: 3 };
/** How the ball travels: along the grass up to 34 m, then in an arc; shots at goal. */
const BALL = { ground: 14, groundPerM: 0.18, loftBase: 0.9, loftPerM: 1 / 22, shot: 26, header: 15 };
/** After a pass the ball rolls on in the same line, slowing (m/s²), until the man it went to gets to it. */
const ROLL = { decel: 3.5, reach: 1.1, giveUp: 1.6 };
/** How quickly a receiver reacts to a pass (s), and how much softer than usual it may be played to let him get there. */
const MEET = { react: 0.2, slack: 1.25 };
/** Closing down the man on the ball: how far goal-side the presser stands, and how far he comes from. */
const PRESS = { gap: 2.1, screen: 6, reach: 22 };
/** Real seconds for each kind of pause. */
const PAUSE = { setup: { kickoff: 0.8, goal_kick: 1.6, corner: 2.4, free_kick: 2, penalty: 2.6 }, goal: 3.2, foul: 1.1, gatherMax: 3, hold: 1.1 };

export const toX = (x: number) => (x - 50) * 1.05;
export const toZ = (y: number) => (y - 50) * 0.68;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Actor {
  id: string;
  side: Side;
  keeper: boolean;
  mesh: THREE.Group;
  tag: THREE.Sprite;
  pos: V3;
  tgt: V3;
  vel: V3;
  sp: number;
  face: number;
  pace: number;
  st: PoseState;
  /** Walking off (substituted or sent off): drawn until he reaches the touchline. */
  leaving: boolean;
  /** Seconds until the ball arrives where it is going: off the ball he moves to be on his spot by then. */
  due: number;
  /** A keeper: match seconds until he dives at a shot (0 when none is coming). */
  diveIn: number;
}

/**
 * One stretch of the ball's travel, from a point to a point over a time, with a height arc. Along
 * the grass it slows as it rolls (it leaves the boot at 1.5 times its average speed and arrives at
 * half of it); in the air it keeps its pace. It always goes in a straight line: it changes direction
 * only when someone touches it.
 */
interface Flight { from: V3; to: V3; t: number; dur: number; loft: number; ground?: boolean; then?: Flight; endY?: number }

type Phase = "idle" | "setup" | "gather" | "flight" | "roll" | "carry" | "pause";

export interface CastMember { id: string; side: Side; name: string; short: string; num: string; keeper: boolean; pace: number }

export class Director {
  private actors = new Map<string, Actor>();
  private phase: Phase = "idle";
  private timer = 0;
  private flight: Flight | null = null;
  private kicker: Actor | null = null;
  private carrier: Actor | null = null;
  private receiver: Actor | null = null;
  /** Whoever has the ball at his feet, between steps as well as during them: the ball goes where he goes. */
  private holder: Actor | null = null;
  /** The ball rolling on after a pass: its direction and speed. */
  private roll = { dir: new V(), speed: 0 };
  /** The man closing the holder down, kept until the ball changes hands so nobody swaps mid-run. */
  private presser: Actor | null = null;
  private pending: (() => void) | null = null;
  private looks = new Map<string, number>();
  /** The side on the ball, for the cameras. */
  attacking: Side = "home";
  namesOn = true;

  constructor(private stage: Stage, private kits: Record<Side, Kit & { keeper: string }>, private cast: (id: string) => CastMember | null) {}

  /** True when the last step has been acted out and the next can be played. */
  get idle(): boolean { return this.phase === "idle"; }
  get ball(): V3 { return this.stage.ball.position; }

  // ------------------------------------------------------------ the cast

  private actorFor(id: string, side: Side, at?: V3): Actor | null {
    let a = this.actors.get(id);
    if (a) return a;
    const c = this.cast(id);
    if (!c) return null;
    const kit = this.kits[side];
    const look = this.looks.get(id) ?? this.looks.size;
    this.looks.set(id, look);
    const mesh = figure(c.keeper ? { shirt: kit.keeper, shorts: "#1b1b1b", ink: "#111111" } : kit, look, c.num, c.short);
    const tag = nameTag(c.name);
    mesh.add(tag);
    this.stage.scene.add(mesh);
    const pos = at ? at.clone() : new V(0, 0, side === "home" ? 34.5 : -34.5);
    a = {
      id, side, keeper: c.keeper, mesh, tag, pos, tgt: pos.clone(), vel: new V(), sp: SPEED.jog, face: side === "home" ? Math.PI / 2 : -Math.PI / 2,
      pace: c.keeper ? 1 : clamp(0.88 + (0.24 * (c.pace - 50)) / 50, 0.85, 1.15), leaving: false, due: 0, diveIn: 0,
      st: { v: 0, moving: false, ph: Math.random() * 6, kick: 0, jump: 0, down: 0, downKind: "", dive: 0, diveSide: 0, keeper: c.keeper, holding: false, lean: 0 },
    };
    this.actors.set(id, a);
    return a;
  }

  /** Bring the cast in line with who is on the pitch: new men come on from the touchline, men who left walk off. */
  private syncCast(s: MatchState, place: boolean): void {
    const on = new Set<string>();
    for (const t of [s.home, s.away]) for (const p of t.pitch) {
      on.add(p.id);
      const w = new V(toX(p.x), 0, toZ(p.y));
      const existed = this.actors.has(p.id);
      const a = this.actorFor(p.id, t.side, place ? w : undefined);
      if (a && !existed && !place) a.pos.set(clamp(w.x, -10, 10), 0, 34.5);
      if (a) a.leaving = false;
    }
    for (const a of this.actors.values()) if (!on.has(a.id) && !a.leaving) {
      a.leaving = true;
      a.tgt.set(a.pos.x, 0, a.pos.z >= 0 ? 36 : -36);
      a.sp = 3;
      a.tag.visible = false;
    }
  }

  /** Everyone at the engine's spots at once (the first kick-off, and after skipping). */
  begin(s: MatchState): void {
    this.syncCast(s, true);
    for (const t of [s.home, s.away]) for (const p of t.pitch) {
      const a = this.actors.get(p.id)!;
      a.pos.set(toX(p.x), 0, toZ(p.y));
      a.tgt.copy(a.pos);
      a.vel.set(0, 0, 0);
    }
    this.kickoffShape(s, s.possession);
    this.ball.set(0, BALL_R, 0);
    this.phase = "idle";
    this.attacking = s.possession;
    this.hand(null);
  }

  /** The ball changes hands (or is kicked, with no one): the old presser stands down. */
  private hand(a: Actor | null): void {
    if (a !== this.holder) this.presser = null;
    this.holder = a;
  }

  // ------------------------------------------------------------ one engine step

  /**
   * Act out the step just played. `restart` is the set piece the engine had waiting before it (if any):
   * players take their places for it first.
   */
  play(s: MatchState, action: ActionInfo | null, events: MatchEvent[], restart: Restart | null): void {
    this.syncCast(s, false);
    this.attacking = s.possession;
    // The second half: everyone back to his own half and the ball on the spot.
    if (!action) {
      this.kickoffShape(s, s.possession, true);
      this.ball.set(0, BALL_R, 0);
      this.phase = "idle";
      this.hand(null);
      return;
    }
    const kicker = this.actors.get(action.playerId) ?? null;
    const now = s.carrierId ? this.actors.get(s.carrierId) ?? null : null;
    const meant = action.targetId ? this.actors.get(action.targetId) ?? null : null;
    // Where a set piece is taken from. In open play the ball is kicked from wherever it is when he gets
    // to it (see plan), not from the engine's rounded spot, so it never jumps.
    const spot = new V(toX(action.from.x), BALL_R, toZ(action.from.y));
    // Someone else plays it (the engine had it change hands): it stays where it is until he gets there.
    if (kicker !== this.holder) this.hand(null);
    const to = new V(toX(action.to.x), BALL_R, toZ(action.to.y));
    this.kicker = kicker;
    this.receiver = now;
    this.carrier = null;

    // Off the ball: everyone heads for the engine's spot.
    for (const t of [s.home, s.away]) for (const p of t.pitch) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      a.tgt.set(toX(p.x), 0, toZ(p.y));
      a.sp = SPEED.jog;
    }

    const goal = events.find((e) => e.type === "goal" || e.type === "penalty_goal" || e.type === "own_goal");
    // The engine has no foul event: a dribble that ends in a free kick or penalty for the dribbler's side was a foul.
    const fouled = action.type === "dribble" && !!s.restart && (s.restart.kind === "free_kick" || s.restart.kind === "penalty") && s.restart.side === action.side;

    // The ball's journey for this kind of action.
    const plan = (): void => {
      const from = new V(this.ball.x, BALL_R, this.ball.z);
      this.name(kicker);
      if (kicker) kicker.st.holding = false; // a keeper lets go of it to kick or throw it
      const shotLike = action.type === "shot" || action.type === "header" || action.type === "penalty" || (action.type === "free_kick" && events.some((e) => /shot|goal|woodwork|penalty/.test(e.type)));
      if (shotLike) { this.shoot(s, action, events, kicker, from, goal != null); this.keepUp(this.flight?.dur ?? 1); return; }
      if (action.type === "dribble") { this.dribble(action, kicker, now, from, to, fouled); this.keepUp(this.timer); return; }
      if (action.type === "hold") {
        this.carrier = kicker;
        this.hand(kicker);
        if (kicker) { kicker.tgt.copy(to).setY(0); kicker.sp = SPEED.dribble * 0.5; }
        this.timer = PAUSE.hold;
        this.phase = "carry";
        this.keepUp(PAUSE.hold);
        return;
      }
      // A pass, cross, clearance, goal kick, corner or kick-off.
      const target = now ?? meant;
      const kind = (dd: number) => action.type === "long_pass" || action.type === "cross" || action.type === "corner" || action.type === "clearance" || (action.type === "goal_kick" && dd > 30) || dd > 34;
      const natural = (dd: number, air: boolean) => (air ? BALL.loftBase + dd * BALL.loftPerM : Math.max(0.35, dd / (BALL.ground + BALL.groundPerM * dd)));
      // How long the man it goes to needs to get to a spot, and how far he gets in a time: he gets going
      // as people do (see MOVE), from a standing start to his top speed.
      const acc = (a: Actor) => MOVE.acc * a.pace, top = (a: Actor) => SPEED.run * a.pace;
      const reach = (a: Actor, at: V3) => {
        const L = Math.max(0, a.pos.distanceTo(new V(at.x, 0, at.z)) - ROLL.reach), A = acc(a), v = top(a), Lr = (v * v) / (2 * A);
        return MEET.react + (L < Lr ? Math.sqrt((2 * L) / A) : v / A + (L - Lr) / v);
      };
      const covers = (a: Actor, t: number) => {
        const tt = Math.max(0, t - MEET.react), A = acc(a), v = top(a);
        return ROLL.reach + (tt < v / A ? (A * tt * tt) / 2 : (v * v) / (2 * A) + v * (tt - v / A));
      };
      // It is played into his path: to the engine's spot if he can get there about when it does,
      // otherwise to the point on his way there that he can reach, as a real pass is. (The players
      // drift to the engine's spots between steps, and the next kick starts from wherever the ball
      // is, so nothing jumps.)
      let dest = to.clone();
      if (target && target !== kicker) {
        for (let i = 0; i < 2; i++) {
          const dd = from.distanceTo(dest), t = natural(dd, kind(dd)) * MEET.slack;
          const can = covers(target, t);
          const flat = new V(target.pos.x, BALL_R, target.pos.z), gap = flat.distanceTo(to);
          if (gap <= can) break;
          dest = flat.clone().lerp(to, can / gap);
        }
      }
      const d = from.distanceTo(dest);
      const lofted = kind(d);
      let dur = natural(d, lofted);
      if (target && target !== kicker) dur = clamp(reach(target, dest), dur, dur * MEET.slack);
      this.flight = { from: from.clone(), to: dest, t: 0, dur, loft: lofted ? clamp(d * 0.13, 2, 9) : 0, ground: !lofted };
      if (kicker) kicker.st.kick = 0.35;
      this.hand(null);
      if (target && target !== kicker) {
        target.tgt.copy(dest).setY(0);
        target.sp = SPEED.run;
        this.name(target);
        if (lofted && (action.type === "cross" || action.type === "corner") && target.pos.distanceTo(dest) < 6) target.st.jump = Math.min(0.6, dur);
      }
      this.phase = "flight";
      this.keepUp(dur);
    };

    // A set piece: the players take their places, the ball goes on its spot, then the kick.
    if (restart && restart.kind !== "kickoff") {
      this.hand(null);
      this.ball.copy(spot);
      this.setPieceShape(restart, action, kicker, spot);
      this.timer = PAUSE.setup[restart.kind];
      this.phase = "setup";
      this.pending = plan;
      return;
    }
    if (restart && restart.kind === "kickoff") {
      this.kickoffShape(s, restart.side, true);
      this.ball.set(0, BALL_R, 0);
      if (kicker) kicker.pos.set(restart.side === "home" ? -0.6 : 0.6, 0, 0);
    }
    // In open play the man to play it first gets to it, unless he already has it at his feet.
    if (kicker && kicker !== this.holder && kicker.pos.distanceTo(new V(this.ball.x, 0, this.ball.z)) > 1.3 && action.type !== "kickoff") {
      kicker.tgt.set(this.ball.x, 0, this.ball.z);
      kicker.sp = SPEED.run;
      this.timer = PAUSE.gatherMax;
      this.phase = "gather";
      this.pending = plan;
      return;
    }
    plan();
  }

  private dribble(action: ActionInfo, kicker: Actor | null, now: Actor | null, from: V3, to: V3, fouled: boolean): void {
    this.carrier = kicker;
    this.hand(kicker);
    const d = from.distanceTo(to);
    this.timer = clamp(d / SPEED.dribble, 0.6, 2.2);
    if (kicker) { kicker.tgt.copy(to).setY(0); kicker.sp = SPEED.dribble; }
    // The man he takes on is the one closing him down.
    const def = action.targetId ? this.actors.get(action.targetId) ?? null : null;
    if (def && def !== kicker && def.side !== kicker?.side) { def.tgt.copy(to).setY(0); def.sp = SPEED.press; this.presser = def; }
    if (!action.success && now && now !== kicker) {
      // He loses it: the defender gets a foot in (or brings him down) where the ball ends up.
      now.tgt.copy(to).setY(0);
      now.sp = SPEED.press;
      this.timer = Math.min(this.timer, 0.9);
      this.pending = () => {
        if (kicker && fouled) { kicker.st.down = 0.9; kicker.st.downKind = "fall"; }
        else if (now && Math.random() < 0.35) { now.st.down = 0.6; now.st.downKind = "slide"; }
      };
    }
    if (fouled) this.pending = () => { if (kicker) { kicker.st.down = 1; kicker.st.downKind = "fall"; } this.phase = "pause"; this.timer = PAUSE.foul; };
    this.phase = "carry";
  }

  private shoot(s: MatchState, action: ActionInfo, events: MatchEvent[], kicker: Actor | null, from: V3, scored: boolean): void {
    const dir = action.side === "home" ? 1 : -1, gx = 52.5 * dir;
    const keeper = [...this.actors.values()].find((a) => a.keeper && a.side !== action.side && !a.leaving) ?? null;
    const keeperHasIt = keeper != null && s.carrierId === keeper.id;
    const saved = events.some((e) => e.type === "shot_saved") || (events.some((e) => e.type === "penalty_miss") && keeperHasIt);
    const blocked = events.some((e) => e.type === "shot_blocked");
    const wood = events.some((e) => e.type === "woodwork");
    const header = action.type === "header";
    if (kicker) { if (header) kicker.st.jump = 0.6; else kicker.st.kick = 0.35; }
    this.hand(null);
    const speed = header ? BALL.header : BALL.shot;
    const end = new V(toX(action.to.x), BALL_R, toZ(action.to.y));
    let aim: V3;
    if (scored) aim = new V(gx + dir * 0.8, rnd(0.3, 2.1), rnd(-3.1, 3.1));
    else if (wood) aim = new V(gx, Math.random() < 0.4 ? 2.44 : rnd(0.4, 2.2), Math.random() < 0.4 ? 0 : 3.66 * (Math.random() < 0.5 ? -1 : 1));
    else if (blocked) {
      const b = action.targetId ? this.actors.get(action.targetId) : null;
      aim = b ? new V(b.pos.x, 0.6, b.pos.z) : from.clone().add(new V(dir * 2, 0.5, 0));
    } else if (saved) aim = new V(gx, rnd(0.3, 1.9), rnd(-2.8, 2.8));
    else aim = new V(gx + dir * 2, Math.random() < 0.45 ? rnd(2.7, 5) : rnd(0.3, 2), (Math.random() < 0.5 ? -1 : 1) * rnd(3.9, 8));
    if (s.restart?.kind === "goal_kick" || s.restart?.kind === "corner") end.copy(aim); // it ends out of play
    const d = from.distanceTo(aim);
    const first: Flight = { from: from.clone(), to: aim, t: 0, dur: Math.max(0.25, d / speed), loft: header ? 0.3 : clamp(d * 0.02, 0, 0.8), endY: aim.y };
    // After the save, block or woodwork the ball goes on to where the engine left it.
    if ((saved || blocked || wood) && end.distanceTo(aim) > 0.5) first.then = { from: aim.clone(), to: end, t: 0, dur: clamp(end.distanceTo(aim) / 14, 0.3, 1.4), loft: clamp(end.distanceTo(aim) * 0.08, 0.3, 3) };
    if (keeper) {
      if (saved || scored) {
        // The keeper sets himself, then dives at the ball as it arrives (beaten when it goes in).
        const side = Math.sign((aim.z - keeper.pos.z) * dir) || 1;
        keeper.st.diveSide = -side * dir;
        keeper.tgt.set(gx - dir * 0.6, 0, clamp(aim.z * (scored ? 0.5 : 0.85), -3.3, 3.3));
        keeper.sp = SPEED.keeper;
        // In match time, so it stays in step with the ball at any speed and while paused.
        keeper.diveIn = Math.max(0.001, first.dur - 0.28);
      }
      if (saved) keeper.st.holding = keeperHasIt;
    }
    this.flight = first;
    this.receiver = s.carrierId ? this.actors.get(s.carrierId) ?? null : null;
    if (this.receiver && this.receiver !== keeper) { this.receiver.tgt.copy(end).setY(0); this.receiver.sp = SPEED.run; }
    this.phase = "flight";
    if (scored) this.pending = () => {
      // A goal: the scorer wheels away, his team-mates run to him, and play stops.
      if (kicker) { kicker.tgt.set(clamp(kicker.pos.x + dir * 4, -50, 50), 0, clamp(kicker.pos.z * 1.6 + (kicker.pos.z >= 0 ? 8 : -8), -32, 32)); kicker.sp = SPEED.run; kicker.st.jump = 0.6; }
      for (const a of this.actors.values()) if (a.side === action.side && a !== kicker && !a.keeper && kicker) { a.tgt.copy(kicker.tgt).add(new V(rnd(-2, 2), 0, rnd(-2, 2))); a.sp = SPEED.run - 1; }
      this.phase = "pause";
      this.timer = PAUSE.goal;
    };
  }

  /**
   * The team moves with the ball: everyone off the ball (on a routine jog) paces himself to be on
   * his new spot about when the ball gets where it is going, instead of strolling there after it.
   */
  private keepUp(seconds: number): void {
    for (const a of this.actors.values()) if (a.sp <= SPEED.jog && !a.leaving) a.due = Math.max(0.5, seconds + 0.3);
  }

  /** Name this man alone: whoever has the ball, then, once it is played, the man it goes to. */
  private name(a: Actor | null): void {
    for (const x of this.actors.values()) x.tag.visible = this.namesOn && x === a && !x.leaving;
  }

  // ------------------------------------------------------------ set pieces

  /** Kick-off: each side in its own half, the side not kicking off outside the circle. */
  private kickoffShape(s: MatchState, kicking: Side, teleport = false): void {
    for (const t of [s.home, s.away]) for (const p of t.pitch) {
      const a = this.actors.get(p.id);
      if (!a) continue;
      const own = t.side === "home" ? -1 : 1;
      let x = toX(p.x), z = toZ(p.y);
      x = own < 0 ? Math.min(x, -1) : Math.max(x, 1);
      if (t.side !== kicking && Math.hypot(x, z) < 9.6) { const k = 9.6 / Math.max(0.1, Math.hypot(x, z)); x *= k; z *= k; }
      a.tgt.set(x, 0, z);
      if (teleport) { a.pos.copy(a.tgt); a.vel.set(0, 0, 0); a.st.down = 0; a.st.dive = 0; a.st.holding = false; a.mesh.rotation.set(0, a.mesh.rotation.y, 0); }
    }
  }

  private setPieceShape(r: Restart, action: ActionInfo, kicker: Actor | null, spot: V3): void {
    const att = r.side, dir = att === "home" ? 1 : -1, gx = 52.5 * dir;
    const mine = (side: Side) => [...this.actors.values()].filter((a) => a.side === side && !a.leaving);
    if (kicker) { kicker.tgt.set(spot.x - dir * 0.8, 0, spot.z * 0.98); kicker.sp = SPEED.run; }
    if (r.kind === "corner") {
      // The big men into the box, each with a marker goal-side; two defenders on the near and far post.
      const atk = mine(att).filter((a) => !a.keeper && a !== kicker).sort((a, b) => b.pos.x * dir - a.pos.x * dir).slice(0, 5);
      const def = mine(att === "home" ? "away" : "home").filter((a) => !a.keeper);
      atk.forEach((a, i) => { a.tgt.set(gx - dir * rnd(6, 11), 0, (i - 2) * 2.6); a.sp = SPEED.run; });
      atk.forEach((a, i) => { const m = def[i]; if (m) { m.tgt.set(a.tgt.x + dir * 1, 0, a.tgt.z + 0.6); m.sp = SPEED.run; } });
      def.slice(atk.length, atk.length + 2).forEach((m, i) => { m.tgt.set(gx - dir * 0.8, 0, i ? 3.2 : -3.2); m.sp = SPEED.run; });
    } else if (r.kind === "penalty") {
      // Everyone outside the box and the arc; the keeper on his line.
      for (const a of this.actors.values()) {
        if (a.leaving || a === kicker) continue;
        if (a.keeper && a.side !== att) { a.tgt.set(gx, 0, 0); continue; }
        if (a.keeper) continue;
        a.tgt.set(gx - dir * rnd(19, 24), 0, rnd(-18, 18));
        a.sp = SPEED.run;
      }
      if (kicker) kicker.tgt.set(spot.x - dir * 1.6, 0, 0.5);
    } else if (r.kind === "free_kick") {
      // The other side stand 9 m off; near goal the nearest few make a wall between ball and goal.
      const toG = new V(gx - spot.x, 0, -spot.z).normalize(), side = new V(-toG.z, 0, toG.x), wall = spot.clone().setY(0).addScaledVector(toG, 9.15);
      const near = Math.hypot(gx - spot.x, spot.z) < 30;
      const def = mine(att === "home" ? "away" : "home").filter((a) => !a.keeper).sort((a, b) => a.pos.distanceTo(spot) - b.pos.distanceTo(spot));
      def.forEach((a, i) => {
        if (near && i < 4) { a.tgt.copy(wall).addScaledVector(side, (i - 1.5) * 0.7); a.sp = SPEED.run; }
        else if (a.tgt.distanceTo(spot) < 9.15) a.tgt.copy(spot).setY(0).addScaledVector(a.tgt.clone().sub(spot).setY(0).normalize(), 9.5);
      });
    } else if (r.kind === "goal_kick") {
      // The other side out of the box.
      for (const a of mine(att === "home" ? "away" : "home")) if (!a.keeper && Math.abs(a.tgt.x - (-gx)) < 16.5 && Math.abs(a.tgt.z) < 20.2) a.tgt.x = -gx + dir * 17;
    }
    void action;
  }

  // ------------------------------------------------------------ every frame

  update(dt: number): void {
    this.advance(dt);
    this.move(dt);
    // The ball at the feet of whoever has it, a stride ahead when he runs with it. A keeper with it in
    // his hands carries it at his chest.
    // Running with it, the ball goes a step or two ahead in the direction he runs (further the faster
    // he goes) and follows his line smoothly, so it never swings round him as he turns. Standing, it
    // stays where it is unless it has got away from him.
    const h = this.holder;
    if (h && this.phase !== "flight" && this.phase !== "setup" && this.phase !== "roll") {
      if (h.keeper && h.st.holding) this.ball.lerp(new V(h.pos.x, 1.15, h.pos.z), Math.min(1, dt * 14));
      else {
        const sp = Math.hypot(h.vel.x, h.vel.z);
        this.ball.y = BALL_R;
        // Never faster than he runs plus a firm touch, so it can't slide or jump.
        const cap = (sp + 5) * dt;
        const nudge = (x: number, z: number, rate: number) => {
          const nx = this.ball.x + (x - this.ball.x) * Math.min(1, dt * rate), nz = this.ball.z + (z - this.ball.z) * Math.min(1, dt * rate);
          const mx = nx - this.ball.x, mz = nz - this.ball.z, m = Math.hypot(mx, mz);
          const k = m > cap ? cap / m : 1;
          this.ball.x += mx * k; this.ball.z += mz * k;
        };
        if (sp > 1) {
          const ahead = 0.5 + 0.12 * Math.min(sp, 8);
          nudge(h.pos.x + (h.vel.x / sp) * ahead, h.pos.z + (h.vel.z / sp) * ahead, 7);
        } else {
          const gx = this.ball.x - h.pos.x, gz = this.ball.z - h.pos.z, g = Math.hypot(gx, gz);
          if (g > 0.9) nudge(h.pos.x + (gx / g) * 0.6, h.pos.z + (gz / g) * 0.6, 5);
        }
      }
    }
  }

  private advance(dt: number): void {
    if (this.phase === "idle") return;
    if (this.phase === "flight" && this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.dur);
      const t = f.t;
      // Along the grass it slows as it goes; in the air it keeps its pace.
      const k = f.ground ? t * 0.5 + 0.5 * (1 - (1 - t) * (1 - t)) : t;
      this.ball.lerpVectors(f.from, f.to, k);
      const base = f.from.y + (f.to.y - f.from.y) * k;
      this.ball.y = Math.max(BALL_R, base + f.loft * 4 * k * (1 - k));
      if (f.t >= 1) {
        if (f.then) { this.flight = f.then; return; }
        this.flight = null;
        const next = this.pending; this.pending = null;
        if (next) { next(); if (this.phase !== "flight") return; }
        else if (this.receiver && !this.receiver.leaving) {
          const r = this.receiver;
          const gap = Math.hypot(r.pos.x - this.ball.x, r.pos.z - this.ball.z);
          if ((r.keeper && r.st.holding) || gap < ROLL.reach + 0.4) { this.hand(r); this.phase = "idle"; }
          else {
            // Not there yet: the ball rolls on in the same line, slowing, and he runs onto it. It
            // never turns towards him; he goes to it.
            const dir = f.to.clone().sub(f.from).setY(0);
            const len = dir.length();
            const avg = len / f.dur;
            this.roll.dir.copy(len > 0.01 ? dir.divideScalar(len) : new V(1, 0, 0));
            this.roll.speed = f.ground ? avg * 0.5 : Math.min(6, avg * 0.35); // a dropping ball bounces on slower
            this.ball.y = BALL_R;
            this.phase = "roll";
            this.timer = ROLL.giveUp;
            this.name(r);
          }
        } else this.phase = "idle";
      }
      return;
    }
    this.timer -= dt;
    if (this.phase === "roll") {
      const r = this.receiver;
      if (!r) { this.phase = "idle"; return; }
      const rl = this.roll;
      rl.speed = Math.max(0, rl.speed - ROLL.decel * dt);
      this.ball.x += rl.dir.x * rl.speed * dt;
      this.ball.z += rl.dir.z * rl.speed * dt;
      // He runs to where the ball is going, a stride ahead of it, not to where it was.
      r.tgt.set(this.ball.x + rl.dir.x * rl.speed * 0.4, 0, this.ball.z + rl.dir.z * rl.speed * 0.4);
      r.sp = SPEED.run;
      const gap = Math.hypot(r.pos.x - this.ball.x, r.pos.z - this.ball.z);
      // He has it when he gets to it. If he still hasn't when it stops, it is left where it is and
      // whoever plays it next goes to fetch it: it never slides over to anyone by itself.
      if (gap < ROLL.reach) { this.hand(r); this.phase = "idle"; }
      else if (this.timer <= 0) this.phase = "idle";
      return;
    }
    if (this.phase === "gather") {
      const k = this.kicker;
      if (!k || this.timer <= 0 || k.pos.distanceTo(new V(this.ball.x, 0, this.ball.z)) < 1.2) {
        // He has it (the ball slides the last bit to his feet rather than jumping there).
        if (k) this.hand(k);
        const next = this.pending; this.pending = null; this.phase = "idle"; next?.();
      }
      return;
    }
    if (this.timer > 0) return;
    if (this.phase === "setup") { const next = this.pending; this.pending = null; this.phase = "idle"; next?.(); return; }
    if (this.phase === "carry") {
      // Whoever came out of it with the ball has it at his feet (the defender, if he won it).
      if (this.receiver && this.receiver !== this.holder) this.hand(this.receiver);
      const next = this.pending; this.pending = null; this.carrier = null; this.phase = "idle"; next?.();
      return;
    }
    if (this.phase === "pause") this.phase = "idle";
  }

  /** People, not counters: they get up to speed and pull up, quicker off the mark the quicker they are. */
  private move(dt: number): void {
    const b = this.ball;
    const press = this.pressPoint();
    for (const a of [...this.actors.values()]) {
      if (a.leaving && Math.abs(a.pos.z) > 35.5) { this.stage.scene.remove(a.mesh); this.actors.delete(a.id); continue; }
      const st = a.st;
      if (a.diveIn > 0) { a.diveIn -= dt; if (a.diveIn <= 0) { a.diveIn = 0; st.dive = 0.8; } }
      let moving = false;
      if (st.down > 0) { a.vel.set(0, 0, 0); st.v = 0; }
      else {
        const pressing = press && a === this.presser;
        const goal = pressing ? press.at : a.tgt;
        const d = goal.clone().sub(a.pos).setY(0), len = d.length();
        // Going about his job in the shape he walks or jogs, and only runs when his spot is far.
        // A routine move: as fast as needed to be there when the ball arrives (a walk for a short
        // shuffle, a jog or a run when the play has moved on), never slower than a stroll.
        // (A brisk walk for a few metres, a jog beyond; the figures read as strolling any slower.)
        const needed = a.due > 0 ? len / a.due : 0;
        const toBall = Math.hypot(b.x - a.pos.x, b.z - a.pos.z) || 1;
        // Shuffling away from the ball while facing it (backpedalling) is a little slower.
        const back = len > 0.3 && (d.x * (b.x - a.pos.x) + d.z * (b.z - a.pos.z)) < -0.3 * len * toBall;
        const sp = pressing ? press.sp : a.sp;
        const top = (sp <= SPEED.jog && !pressing ? Math.min(sp, Math.max(1.5 + 0.3 * len, needed)) : sp) * a.pace * (back && a !== this.holder ? 0.75 : 1);
        a.due = Math.max(0, a.due - dt);
        const arr = len > 0.05 ? (a === this.carrier ? top : Math.min(top, Math.sqrt(2 * MOVE.ease * Math.max(0, len - 0.1)))) : 0;
        let wx = len > 0.05 ? (d.x / len) * arr : 0, wz = len > 0.05 ? (d.z / len) * arr : 0;
        // Closing a man down he runs with him as well as at him, so he stays goal-side instead of trailing.
        if (pressing && this.holder) { wx += this.holder.vel.x; wz += this.holder.vel.z; }
        const wl = Math.hypot(wx, wz);
        if (wl > top) { wx *= top / wl; wz *= top / wl; }
        const cur = Math.hypot(a.vel.x, a.vel.z);
        let ax = wx - a.vel.x, az = wz - a.vel.z;
        const al = Math.hypot(ax, az), lim = (wl > cur ? MOVE.acc * a.pace * (1 - MOVE.fade * cur) : MOVE.brake) * dt * (a.keeper && st.dive > 0 ? 3 : 1);
        if (al > lim) { ax *= lim / al; az *= lim / al; }
        a.vel.x += ax; a.vel.z += az;
        a.pos.x += a.vel.x * dt; a.pos.z += a.vel.z * dt;
        st.v = Math.hypot(a.vel.x, a.vel.z);
        moving = st.v > 0.6;
        // He faces the ball while he shuffles into place or jockeys the man on it; running a long way,
        // or with the ball, he faces where he runs.
        const run = a === this.carrier || a === this.holder || (st.v > 4.5 && len > 4);
        if (moving && run) a.face = Math.atan2(a.vel.x, a.vel.z);
        else a.face = Math.atan2(b.x - a.pos.x, b.z - a.pos.z);
      }
      st.moving = moving;
      const r = a.mesh.rotation;
      let turn = a.face - r.y;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const dy = turn * Math.min(1, dt * 12);
      r.y += dy;
      // Running round a bend he leans into it, more the faster he goes.
      st.lean = clamp((-dy / Math.max(dt, 1e-3)) * 0.035 * (st.v / 8), -0.22, 0.22);
      pose(a.mesh, st, a.pos.x, a.pos.z, b.x, b.z, dt);
    }
  }

  /**
   * Where the man closing down the ball stands: goal-side of the holder, between him and the goal he
   * attacks, tight when he is near enough to engage and standing off to screen when not. The nearest
   * outfield player of the other side is picked once per holder. None at set pieces, stoppages, or
   * when a keeper has it.
   */
  private pressPoint(): { at: V3; sp: number } | null {
    const h = this.holder;
    if (!h || h.keeper || h.leaving || this.phase === "setup" || this.phase === "pause" || this.phase === "flight") return null;
    if (!this.presser || this.presser.leaving || this.presser.side === h.side || this.presser.st.down > 0) {
      let best: Actor | null = null, bd = Infinity;
      for (const a of this.actors.values()) {
        if (a.side === h.side || a.keeper || a.leaving || a.st.down > 0) continue;
        const dd = a.pos.distanceTo(h.pos);
        if (dd < bd) { bd = dd; best = a; }
      }
      this.presser = best;
    }
    const p = this.presser;
    if (!p) return null;
    const gx = (h.side === "home" ? 1 : -1) * 52.5;
    const toGoal = new V(gx - h.pos.x, 0, -h.pos.z * 0.5).normalize();
    const near = p.pos.distanceTo(h.pos) < PRESS.reach;
    return { at: h.pos.clone().setY(0).addScaledVector(toGoal, near ? PRESS.gap : PRESS.screen), sp: near ? SPEED.press : SPEED.jog };
  }

  dispose(): void {
    for (const a of this.actors.values()) this.stage.scene.remove(a.mesh);
    this.actors.clear();
  }
}
