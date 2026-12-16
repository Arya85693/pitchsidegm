/**
 * The footballers: figures built from shapes (no models to download), about 1.8 m tall, in the club's
 * kit with name and number, and the poses the match turns them through: run, kick, header, slide,
 * fall, a keeper setting himself and diving. Ported from the 3D demos (demo/page.html, demo/sim.js).
 */
import * as THREE from "three";

export interface Joints {
  blob: THREE.Mesh;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: { hip: THREE.Group; knee: THREE.Group };
  legR: { hip: THREE.Group; knee: THREE.Group };
}

const SKIN = [0xf1c9a5, 0xc68863, 0x8d5a3b, 0xe0ac69];
const HAIR = [0x2a1a10, 0x0f0b08, 0x5a3a1c, 0x8a6a3a, 0x1a1a1a];
const srgb = <T extends THREE.Texture>(t: T): T => { t.colorSpace = THREE.SRGBColorSpace; return t; };

let contactM: THREE.MeshBasicMaterial | null = null;
/** A soft dark patch on the grass under each player, where the light can't reach. */
function contact(): THREE.MeshBasicMaterial {
  if (contactM) return contactM;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const x = c.getContext("2d")!, gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(0,0,0,.42)"); gr.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  contactM = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  return contactM;
}

/** The shirt carries his name and number on the back and the number on the front. */
function shirtTexture(shirt: string, ink: string, num: string, name: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 256;
  const x = c.getContext("2d")!;
  const t = srgb(new THREE.CanvasTexture(c));
  t.anisotropy = 8;
  const draw = () => {
    x.fillStyle = shirt; x.fillRect(0, 0, 512, 256);
    x.fillStyle = ink; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = "700 210px 'Barlow Condensed',sans-serif"; x.fillText(num, 128, 150);
    if (name) { x.font = "700 46px 'Barlow Condensed',sans-serif"; x.fillText(name.toUpperCase(), 128, 44, 230); }
    x.font = "700 120px 'Barlow Condensed',sans-serif"; x.fillText(num, 384, 110);
    t.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  return t;
}

/** A name tag over the man on the ball (and, once it's passed, the man it's meant for). */
export function nameTag(name: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 64;
  const x = c.getContext("2d")!;
  const t = srgb(new THREE.CanvasTexture(c));
  const draw = () => {
    x.clearRect(0, 0, 256, 64);
    x.font = "600 32px 'Barlow Condensed',sans-serif";
    const w = Math.min(244, x.measureText(name).width + 28);
    x.fillStyle = "rgba(5,12,9,.75)";
    x.beginPath(); x.roundRect((256 - w) / 2, 8, w, 48, 12); x.fill();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(name, 128, 33, 232);
    t.needsUpdate = true;
  };
  draw();
  void document.fonts?.ready.then(draw);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, depthTest: false, sizeAttenuation: false }));
  sp.scale.set(0.12, 0.03, 1);
  sp.center.set(0.5, 0);
  sp.position.y = 2.1;
  sp.renderOrder = 10;
  sp.visible = false;
  return sp;
}

export interface Kit { shirt: string; shorts: string; ink: string }

/** A footballer from shapes. Hips, knees and shoulders are joints (userData) that the poses turn. */
export function figure(kit: Kit, look: number, num: string, name: string): THREE.Group {
  const o = new THREE.Group();
  const M = (c: THREE.ColorRepresentation, r: number) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const shirtM = M(kit.shirt, 0.75), shortsM = M(kit.shorts, 0.7), skinM = M(SKIN[look % 4], 0.55), bootM = M(0x111111, 0.35), trimM = M(kit.ink, 0.6);
  const sockM = M(kit.shorts.toLowerCase() === "#ffffff" && kit.shirt.toLowerCase() !== "#ffffff" ? kit.shirt : kit.shorts, 0.8);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), contact());
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.012; o.add(blob);
  // Shaped parts: each a profile turned round its axis, so chest, thighs and calves swell and taper.
  const lathe = (pts: [number, number][], mat: THREE.Material, seg = 14, ph = 0) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, ph), mat);
    m.castShadow = true; return m;
  };
  const sphere = (r: number, mat: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
    m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; return m;
  };
  const ring = (r: number, t: number, mat: THREE.Material, y: number) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 16), mat);
    m.rotation.x = Math.PI / 2; m.position.y = y; return m;
  };
  const body = new THREE.Group(); body.position.y = 0.94; o.add(body);
  const torso = lathe([[0.15, 0.02], [0.152, 0.1], [0.158, 0.18], [0.168, 0.26], [0.18, 0.34], [0.188, 0.42], [0.19, 0.49], [0.165, 0.55], [0.1, 0.59], [0.06, 0.61]],
    new THREE.MeshStandardMaterial({ map: shirtTexture(kit.shirt, kit.ink, num, name), roughness: 0.75 }), 20, Math.PI / 2);
  torso.scale.z = 0.64; body.add(torso);
  const collar = ring(0.062, 0.014, trimM, 0.6); collar.scale.set(1, 0.8, 1); body.add(collar);
  const shorts = lathe([[0.2, -0.17], [0.198, -0.1], [0.19, -0.03], [0.178, 0.03], [0.165, 0.07], [0.15, 0.08]], shortsM, 16);
  shorts.scale.z = 0.78; body.add(shorts);
  // The head turns on the neck to follow the ball.
  const head = new THREE.Group(); head.position.y = 0.6; body.add(head);
  head.add(lathe([[0.058, 0], [0.055, 0.05], [0.05, 0.09]], skinM, 8));
  head.add(sphere(0.112, skinM, 0, 0.15, 0.01, 0.92, 1.08, 1));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), M(HAIR[look % 5], 0.9));
  cap.position.set(0, 0.165, -0.004); cap.rotation.x = -0.35; cap.scale.set(0.95, 1, 1.02); head.add(cap);
  head.add(sphere(0.022, skinM, 0.105, 0.15, 0), sphere(0.022, skinM, -0.105, 0.15, 0));
  // Arms from the shoulders: shoulder, sleeve with a cuff, elbow, forearm and hand.
  const arms = [-1, 1].map((sd) => {
    const j = new THREE.Group(); j.position.set(0.205 * sd, 0.52, 0); body.add(j);
    j.add(sphere(0.075, shirtM, 0, -0.01, 0));
    j.add(lathe([[0.07, 0], [0.068, -0.08], [0.062, -0.17], [0.058, -0.24], [0, -0.241]], shirtM, 12)); j.add(ring(0.058, 0.01, trimM, -0.235));
    j.add(sphere(0.048, skinM, 0, -0.25, 0));
    j.add(lathe([[0, -0.24], [0.048, -0.25], [0.053, -0.32], [0.046, -0.44], [0.038, -0.56], [0, -0.565]], skinM, 10));
    j.add(sphere(0.045, skinM, 0, -0.6, 0.005, 0.8, 1.3, 1));
    j.rotation.z = 0.12 * sd;
    return j;
  });
  // Legs from the hips: thigh, knee, a sock with a band and a calf, and a boot.
  const legs = [-1, 1].map((sd) => {
    const hip = new THREE.Group(); hip.position.set(0.1 * sd, 0.9, 0); o.add(hip);
    hip.add(sphere(0.098, shortsM, 0, -0.01, 0));
    hip.add(lathe([[0, 0], [0.1, -0.02], [0.103, -0.1], [0.092, -0.25], [0.074, -0.42], [0.066, -0.46], [0, -0.461]], skinM, 12));
    const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
    knee.add(sphere(0.066, skinM, 0, 0, 0));
    knee.add(lathe([[0, 0], [0.066, -0.01], [0.073, -0.1], [0.058, -0.24], [0.047, -0.37], [0.044, -0.42], [0, -0.421]], sockM, 12));
    knee.add(ring(0.067, 0.012, shirtM, -0.04));
    knee.add(sphere(0.062, bootM, 0, -0.445, 0.05, 1, 0.62, 2.1));
    return { hip, knee };
  });
  const joints: Joints = { blob, body, head, armL: arms[0], armR: arms[1], legL: legs[0], legR: legs[1] };
  Object.assign(o.userData, joints);
  o.rotation.order = "YXZ";
  o.scale.setScalar(1.25);
  return o;
}

/** What a pose needs to know about the man it is drawn for. */
export interface PoseState {
  /** Ground speed, m/s. */
  v: number;
  moving: boolean;
  /** Stride phase, advanced by the pose. */
  ph: number;
  /** Seconds left of a kick, a header, a slide or fall, a keeper's dive. */
  kick: number;
  jump: number;
  down: number;
  downKind: "slide" | "fall" | "";
  dive: number;
  diveSide: number;
  keeper: boolean;
  /** A keeper with the ball in his hands. */
  holding: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Turn the joints towards this moment's pose: a run cycle that quickens with speed, or a kick, header, slide, fall or dive. */
export function pose(mesh: THREE.Group, st: PoseState, x: number, z: number, ballX: number, ballZ: number, dt: number): void {
  const u = mesh.userData as Joints;
  st.kick -= dt; st.jump -= dt; st.down -= dt; st.dive -= dt;
  const v = st.v, run = st.moving && st.down <= 0 ? clamp(v / 8, 0.2, 1) : 0;
  // Each step covers ground in proportion to his speed (longer strides when he sprints), so feet don't slide.
  st.ph += st.moving ? (v * dt) / (0.55 + 0.17 * v) * Math.PI : dt * 1.2;
  let hy = Math.atan2(ballX - x, ballZ - z) - mesh.rotation.y;
  hy = clamp(Math.atan2(Math.sin(hy), Math.cos(hy)), -1, 1);
  u.head.rotation.y += (hy - u.head.rotation.y) * Math.min(1, dt * 8);
  const sw = Math.sin(st.ph), A = 0.12 + 0.8 * run, kb = 0.15 + 1.1 * run;
  let hl = -sw * A, hr = sw * A, kl = kb * Math.max(0, Math.cos(st.ph)), kr = kb * Math.max(0, -Math.cos(st.ph)), al = sw * A * 0.85, ar = -sw * A * 0.85, az = 0, lean = 0.18 * run;
  let y = st.moving && st.down <= 0 ? Math.abs(sw) * 0.06 * run : 0;
  if (st.kick > 0) { const t = 1 - st.kick / 0.35; hr = t < 0.4 ? (0.9 * t) / 0.4 : 0.9 - (2.3 * (t - 0.4)) / 0.6; kr = t < 0.4 ? (1.3 * t) / 0.4 : 1.3 * (1 - (t - 0.4) / 0.6); hl = 0.1; kl = 0.25; az = 0.5; lean = 0.1; }
  if (st.jump > 0) { const t = 1 - st.jump / 0.6; y = Math.sin(Math.PI * t) * 0.55; kl = kr = 0.7; hl = hr = -0.3; az = 1.1; al = ar = -0.3; lean = -0.1; }
  if (st.down > 0) {
    if (st.downKind === "slide") { hl = -1.25; hr = -0.9; kl = 0; kr = 0.4; al = ar = 0.7; az = 0.4; lean = 0; }
    else { al = ar = -1.5; az = 0.2; hl = hr = 0.2; kl = kr = 0.3; }
  }
  if (st.keeper) {
    if (st.dive > 0) { al = ar = -3.05; az = 0.05; hl = hr = -0.1; kl = kr = 0.2; lean = 0; y = 0.35 * Math.sin(Math.PI * clamp(1 - st.dive / 0.8, 0, 1)); }
    else if (st.holding) { al = ar = -1.25; az = 0.1; }
  }
  const e = Math.min(1, dt * 16), to = (o: THREE.Euler, k: "x" | "z", val: number) => { o[k] += (val - o[k]) * e; };
  to(u.legL.hip.rotation, "x", hl); to(u.legR.hip.rotation, "x", hr); to(u.legL.knee.rotation, "x", kl); to(u.legR.knee.rotation, "x", kr);
  to(u.armL.rotation, "x", al); to(u.armR.rotation, "x", ar); to(u.armL.rotation, "z", -(0.12 + az)); to(u.armR.rotation, "z", 0.12 + az);
  to(u.body.rotation, "x", lean);
  // A fall or a slide lays him on the grass; a dive tips him to one side.
  const rx = st.down > 0 ? (st.downKind === "slide" ? -1.25 : 1) : 0, rz = st.keeper && st.dive > 0 ? st.diveSide * 1.25 : 0;
  mesh.rotation.x += (rx - mesh.rotation.x) * Math.min(1, dt * 10);
  mesh.rotation.z += (rz - mesh.rotation.z) * Math.min(1, dt * 10);
  mesh.position.set(x, y, z);
  u.blob.position.y = 0.012 - y / 1.25;
}
