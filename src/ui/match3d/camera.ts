/**
 * The camera angles for the 3D match view, as in the demos. Each gives where the camera should be
 * and what it looks at for the ball's position; the camera eases towards that every frame, so it
 * follows play without jerking.
 */
import * as THREE from "three";
import type { Side } from "../../engine/match/types";
import type { CameraMode } from "../lib/matchView";

export type { CameraMode };

/** How quickly the camera catches up with the play (per second). */
const FOLLOW = 3.2;
/** Near goal the broadcast camera eases in towards the play, as the demos did for big moments: up to this share of the way. */
const CLOSE = { most: 0.3, from: 30, rate: 1.2 };

export class CameraRig {
  private pos = new THREE.Vector3(0, 30, 70);
  private look = new THREE.Vector3();
  mode: CameraMode = "broadcast";
  /** 0 in midfield, 1 when the ball is near the goal being attacked; eased so the camera doesn't pump. */
  private close = 0;

  constructor(private camera: THREE.PerspectiveCamera) {}

  /** Where the camera wants to be: the broadcast gantry on the side, the tactical view high behind the attacking side, behind the goal being attacked, or straight down. */
  private target(ball: THREE.Vector3, attacking: Side): [THREE.Vector3, THREE.Vector3] {
    const b = ball, d = attacking === "home" ? 1 : -1;
    switch (this.mode) {
      case "broadcast": return [new THREE.Vector3(b.x * 0.85, 24, 58), new THREE.Vector3(b.x, 0, b.z * 0.35)];
      case "tactical": return [new THREE.Vector3(-80 * d, 52, 0), new THREE.Vector3(b.x * 0.45 + 8 * d, 0, b.z * 0.2)];
      case "goal": {
        // Swinging from one end to the other it goes over the top, not through the players.
        const over = this.pos.x * d < 55;
        return [new THREE.Vector3(68 * d, over ? 34 : 7, b.z * 0.3), new THREE.Vector3(b.x, 1, b.z)];
      }
      default: return [new THREE.Vector3(b.x * 0.6, 74, b.z * 0.25 + 0.01), new THREE.Vector3(b.x * 0.6, 0, b.z * 0.25)];
    }
  }

  update(dt: number, ball: THREE.Vector3, attacking: Side, snap = false): void {
    const [p, l] = this.target(ball, attacking);
    const d = attacking === "home" ? 1 : -1;
    const want = ball.x * d > CLOSE.from && Math.abs(ball.z) < 26 ? 1 : 0;
    this.close = snap ? want : this.close + (want - this.close) * Math.min(1, dt * CLOSE.rate);
    if (this.mode === "broadcast") p.lerp(l, CLOSE.most * this.close);
    const k = snap ? 1 : 1 - Math.exp(-dt * FOLLOW);
    this.pos.lerp(p, k);
    this.look.lerp(l, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
