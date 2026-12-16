/**
 * How this device shows a watched match: the 2D tactical board or the 3D view, and the 3D camera.
 * Kept in localStorage like the sound setting, so a phone and a laptop can differ. Phones start on
 * 2D (the 3D view is heavy for them); a browser without WebGL always gets 2D.
 */
export type MatchView = "2d" | "3d";
export type CameraMode = "broadcast" | "tactical" | "goal" | "top";

/** The 3D camera angles, in the order the menus show them. */
export const CAMERAS: { id: CameraMode; label: string }[] = [
  { id: "broadcast", label: "Broadcast" },
  { id: "tactical", label: "Tactical" },
  { id: "goal", label: "Behind the goal" },
  { id: "top", label: "Top down" },
];

const VIEW = "pgm-match-view";
const CAM = "pgm-match-camera";

let gl: boolean | null = null;
/** Can this browser draw 3D at all? */
export function webglOk(): boolean {
  if (gl != null) return gl;
  try {
    const c = document.createElement("canvas");
    gl = !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    gl = false;
  }
  return gl;
}

/** A phone or small tablet: the 3D view starts off there and runs in its lighter mode. */
export function smallDevice(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(pointer: coarse)").matches === true && Math.min(window.screen.width, window.screen.height) < 820;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: kept for this visit only */
  }
}

export function matchView(): MatchView {
  if (!webglOk()) return "2d";
  const v = read(VIEW);
  if (v === "2d" || v === "3d") return v;
  return smallDevice() ? "2d" : "3d";
}

export function setMatchView(v: MatchView): void {
  write(VIEW, v);
}

export function matchCamera(): CameraMode {
  const c = read(CAM) as CameraMode | null;
  return c && CAMERAS.some((x) => x.id === c) ? c : "broadcast";
}

export function setMatchCamera(c: CameraMode): void {
  write(CAM, c);
}
