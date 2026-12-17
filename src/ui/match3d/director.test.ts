/**
 * The ball in the 3D view moves like a real one: in a straight line from a kick until someone touches
 * it, never swerving towards a receiver mid-pass, never jumping or sliding across the pitch in open
 * play, and following a dribbler's run without swinging round him; and acting it out takes about as
 * long as it always has. Plays the first half hour of two matches through the director (figures
 * replaced by plain groups, nothing drawn) and checks the ball every frame.
 */
import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";

vi.mock("./figure", () => ({
  figure: () => new THREE.Group(),
  nameTag: () => new THREE.Sprite(),
  // The real pose also runs down the kick, jump, fall and dive timers; the director relies on that.
  pose: (mesh: THREE.Group, st: { kick: number; jump: number; down: number; dive: number }, x: number, z: number, _bx: number, _bz: number, dt: number) => {
    st.kick -= dt; st.jump -= dt; st.down -= dt; st.dive -= dt;
    mesh.position.set(x, 0, z);
  },
}));

import { Director, type CastMember } from "./director";
import { createMatch, step } from "../../engine/match/engine";
import { makeSheet } from "../../engine/match/testkit";
import type { Stage } from "./stage";

const DT = 1 / 60;
const deg = (a: number) => (a * 180) / Math.PI;

function run(seed: number, minutes: number) {
  const s = createMatch({ home: makeSheet("h", 78, seed), away: makeSheet("a", 76, seed + 99), seed });
  const ball = new THREE.Mesh();
  const stage = { scene: new THREE.Scene(), ball } as unknown as Stage;
  const players = [...s.home.players, ...s.away.players];
  const cast = (id: string): CastMember | null => {
    const p = players.find((x) => x.id === id);
    return p ? { id, side: p.side, name: p.name, short: p.name, num: "1", keeper: p.role === "GK", pace: p.attrs.pace } : null;
  };
  const kit = { shirt: "#fff", shorts: "#000", ink: "#000", keeper: "#0f0" };
  const dir = new Director(stage, { home: kit, away: kit }, cast);
  const d = dir as unknown as { phase: string; flight: object | null };
  dir.begin(s);

  let straightWorst = 0, flightFrames = 0, jumps = 0, swings = 0, carryFrames = 0, steps = 0, frames = 0, placing = 0;
  let prev = ball.position.clone(), prevDir: THREE.Vector3 | null = null, prevPhase = d.phase, prevFlight = d.flight;
  while (s.phase !== "full_time" && s.clock < minutes * 60) {
    if (dir.idle) {
      const restart = s.restart;
      const res = step(s);
      dir.play(s, res.action, res.events, restart);
      steps++;
      // A set piece or kick-off puts the ball on its spot: that move is a placement, not play.
      if (restart || !res.action) placing = 2;
      prevDir = null;
    }
    dir.update(DT);
    frames++;
    const now = ball.position;
    const mv = new THREE.Vector3(now.x - prev.x, 0, now.z - prev.z);
    const speed = mv.length() / DT;
    // Someone touched it this frame: a kick, a deflection off a keeper, a block or the post.
    const touched = d.phase !== prevPhase || d.flight !== prevFlight;
    if (placing > 0) placing--;
    else if (!touched && mv.length() > 1.5) jumps++;
    if (speed > 0.5 && !touched) {
      const u = mv.clone().normalize();
      if (prevDir) {
        const turn = deg(Math.acos(Math.max(-1, Math.min(1, u.dot(prevDir)))));
        if (d.phase === "flight" || d.phase === "roll") { flightFrames++; straightWorst = Math.max(straightWorst, turn); }
        else if (speed > 1.5) { carryFrames++; if (turn > 30) swings++; }
      }
      prevDir = u;
    } else if (touched) prevDir = null;
    prev = now.clone();
    prevPhase = d.phase;
    prevFlight = d.flight;
  }
  return { straightWorst, flightFrames, jumps, swings, carryFrames, steps, minutes: (frames * DT) / 60 };
}

describe("the ball in the 3D view", () => {
  it("travels straight between touches, never jumps, and follows a dribbler without swinging round him", () => {
    for (const seed of [1, 2]) {
      const r = run(seed, 30);
      console.log(`seed ${seed}: ${r.steps} steps; worst turn between touches ${r.straightWorst.toFixed(1)}° over ${r.flightFrames} frames; jumps ${r.jumps}; sharp swings ${r.swings} of ${r.carryFrames} dribbling frames; ${r.minutes.toFixed(1)} min to act out 30`);
      expect(r.steps).toBeGreaterThan(100);
      expect(r.straightWorst).toBeLessThan(2);
      expect(r.jumps).toBe(0);
      expect(r.swings / Math.max(1, r.carryFrames)).toBeLessThan(0.01);
      // Half an hour of play took about 8 minutes to act out before: it shouldn't get much slower.
      expect(r.minutes).toBeLessThan(10);
    }
  }, 120_000);
});
