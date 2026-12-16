/**
 * The 3D match view: the stage, the director acting out each engine step, and the camera. It is
 * loaded only when someone watches in 3D, so three.js stays out of the rest of the game.
 *
 * The match page still owns the engine. Whenever the director has finished acting out a step (and
 * the match isn't paused) it asks the page for the next one, so in 3D the match runs at the pace
 * of the movement on screen, at real speed at 1×.
 */
import { useEffect, useRef } from "react";
import type { ActionInfo, MatchState, Restart, Side } from "../../engine/match/types";
import type { MatchEvent } from "../../engine/types";
import { CameraRig, type CameraMode } from "./camera";
import { Director, type CastMember } from "./director";
import type { Kit } from "./figure";
import { createStage } from "./stage";
import { smallDevice } from "../lib/matchView";

/** Match time is moved on in slices of at most this many seconds, at most this many a frame. */
const STEP = { slice: 1 / 30, slices: 40 };

export interface Match3DProps {
  state: MatchState;
  paused: boolean;
  speed: number;
  camera: CameraMode;
  kits: Record<Side, Kit & { keeper: string }>;
  crowd: string[];
  cast: (id: string) => CastMember | null;
  /** Play the next engine step; null when there is nothing to play now. */
  next: () => { action: ActionInfo | null; events: MatchEvent[]; restart: Restart | null } | null;
  /** Changed when the match jumps (skipped to the end): everyone is put straight on his spot. */
  resetKey: number;
}

export default function Match3D(props: Match3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef(props);
  live.current = props;
  const director = useRef<Director | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { kits, crowd, cast, state } = live.current;
    const stage = createStage(canvas, { lowPower: smallDevice(), crowd });
    const dir = new Director(stage, kits, cast);
    const rig = new CameraRig(stage.camera);
    director.current = dir;
    dir.begin(state);
    rig.mode = live.current.camera;
    rig.update(0, stage.ball.position, dir.attacking, true);
    let raf = 0, last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const p = live.current;
      stage.resize();
      // Match time runs in short slices, so the movement stays smooth and fast speeds keep up
      // even on a slow device; a new step starts the moment the last one has been acted out.
      let sim = p.paused ? 0 : dt * p.speed;
      for (let i = 0; sim > 1e-6 && i < STEP.slices; i++) {
        const h = Math.min(sim, STEP.slice);
        dir.update(h);
        sim -= h;
        if (dir.idle && !live.current.paused) {
          const res = live.current.next();
          if (res) dir.play(p.state, res.action, res.events, res.restart);
          else break;
        }
      }
      rig.mode = p.camera;
      rig.update(dt, stage.ball.position, dir.attacking);
      stage.renderer.render(stage.scene, stage.camera);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      stage.dispose();
      dir.dispose();
      director.current = null;
    };
  }, []);

  // A jump in the match: everyone straight onto his spot.
  useEffect(() => {
    if (props.resetKey) director.current?.begin(live.current.state);
  }, [props.resetKey]);

  return <canvas ref={canvasRef} className="block h-full w-full" aria-label="3D view of the match" />;
}
