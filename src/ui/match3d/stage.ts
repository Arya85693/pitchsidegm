/**
 * The 3D ground for a watched match: pitch, stands, boards, floodlights, goals, lights and the ball.
 * Ported from the 3D demos (demo/page.html). Metres, with the centre spot at the origin: x along the
 * pitch (the home side attacks towards +x), z across it, y up.
 */
import * as THREE from "three";

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ball: THREE.Mesh;
  /** Match the drawing buffer to the canvas's size on screen. */
  resize: () => void;
  dispose: () => void;
}

/** The ball is drawn 0.29 m across, a little over a real one's 0.22, so it reads from the wide cameras. */
export const BALL_R = 0.145;


/**
 * The demo's colours. It ran on an older three.js that used colours, textures and output as they
 * came, with no conversion to and from linear light; through ACES that gives the pale, sunlit grass
 * and soft kits of the demo. The newer three.js converts all three, which made the same grass darker
 * and more saturated, so the conversions are turned off here (only the match view uses three.js).
 */
THREE.ColorManagement.enabled = false;
/** Light levels: three.js now measures light physically, so the demo's values are scaled by π. */
const LIGHT = Math.PI;

export function createStage(canvas: HTMLCanvasElement, opts: { lowPower: boolean; crowd: string[] }): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !opts.lowPower, powerPreference: opts.lowPower ? "low-power" : "high-performance" });
  renderer.setPixelRatio(Math.min(opts.lowPower ? 1.25 : 2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = !opts.lowPower;
  renderer.shadowMap.type = THREE.PCFShadowMap; // soft through the light's shadow radius (PCFSoftShadowMap is gone)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  // Filmic tone mapping: bright kits and grass roll off softly instead of clipping, as on TV.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050b08);
  scene.fog = new THREE.Fog(0x050b08, 140, 260);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 500);

  // Sky above and grass bounce below, a warm key light and a cool fill from the far side, like floodlights.
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2c5a2e, 0.75 * LIGHT));
  const sun = new THREE.DirectionalLight(0xfff1dc, 1.15 * LIGHT);
  sun.position.set(-30, 70, 40);
  sun.castShadow = !opts.lowPower;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -65, right: 65, top: 45, bottom: -45, near: 10, far: 200 });
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfd4ff, 0.35 * LIGHT);
  fill.position.set(40, 35, -50);
  scene.add(fill);

  // Pitch: stripes and lines on a canvas, 16 px a metre.
  const pc = document.createElement("canvas");
  pc.width = opts.lowPower ? 1000 : 2000;
  pc.height = opts.lowPower ? 704 : 1408;
  const g = pc.getContext("2d")!;
  g.scale(pc.width / 1250, pc.height / 880);
  for (let i = 0; i < 24; i++) {
    const x = (i * 1250) / 24, gr = g.createLinearGradient(x, 0, x + 1250 / 24, 0);
    gr.addColorStop(0, i % 2 ? "#2d7639" : "#358740");
    gr.addColorStop(0.5, i % 2 ? "#2f7a3c" : "#378a42");
    gr.addColorStop(1, i % 2 ? "#2d7639" : "#358740");
    g.fillStyle = gr;
    g.fillRect(x, 0, 1250 / 24 + 1, 880);
  }
  // Blades and patches: tiny light and dark flecks, then softer clumps.
  for (let i = 0; i < (opts.lowPower ? 15000 : 60000); i++) {
    g.fillStyle = Math.random() < 0.5 ? "rgba(20,60,25,.18)" : "rgba(140,200,120,.12)";
    g.fillRect(Math.random() * 1250, Math.random() * 880, 0.7, 0.7);
  }
  for (let i = 0; i < 500; i++) {
    const x = Math.random() * 1250, y = Math.random() * 880, r = 8 + Math.random() * 30, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, Math.random() < 0.5 ? "rgba(25,70,30,.10)" : "rgba(120,180,100,.08)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Worn goalmouths and penalty spots, where keepers and strikers stand.
  for (const [x, y, rx, ry, a] of [[105, 440, 60, 95, 0.32], [1145, 440, 60, 95, 0.32], [210, 440, 28, 28, 0.22], [1040, 440, 28, 28, 0.22], [625, 440, 40, 40, 0.12]]) {
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    gr.addColorStop(0, `rgba(122,104,62,${a})`);
    gr.addColorStop(0.6, `rgba(110,110,60,${a * 0.5})`);
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(-rx, -rx, 2 * rx, 2 * rx);
    g.restore();
  }
  g.translate(100, 100);
  g.strokeStyle = "rgba(255,255,255,.92)";
  g.lineWidth = 2.4;
  const rect = (x: number, y: number, w: number, h: number) => g.strokeRect(x * 10, y * 10, w * 10, h * 10);
  rect(0, 0, 105, 68);
  g.beginPath(); g.moveTo(525, 0); g.lineTo(525, 680); g.stroke();
  g.beginPath(); g.arc(525, 340, 91.5, 0, 7); g.stroke();
  for (const s of [0, 1]) {
    rect(s ? 105 - 16.5 : 0, 13.84, 16.5, 40.32);
    rect(s ? 105 - 5.5 : 0, 24.84, 5.5, 18.32);
    g.beginPath();
    g.arc((s ? 94 : 11) * 10, 340, 91.5, s ? Math.PI - 0.93 : -0.93, s ? Math.PI + 0.93 : 0.93);
    g.stroke();
    g.fillStyle = "#fff";
    g.beginPath(); g.arc((s ? 94 : 11) * 10, 340, 3, 0, 7); g.fill();
  }
  g.beginPath(); g.arc(525, 340, 3, 0, 7); g.fill();
  const tex = new THREE.CanvasTexture(pc);
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(125, 88), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }));
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  scene.add(pitch);

  // Stands with a crowd in both clubs' colours.
  const cc = document.createElement("canvas");
  cc.width = 512; cc.height = 128;
  const cg = cc.getContext("2d")!;
  cg.fillStyle = "#141c24";
  cg.fillRect(0, 0, 512, 128);
  const crowd = [...opts.crowd, "#f1f1f1", "#2a3440", ...opts.crowd];
  for (let i = 0; i < 2600; i++) {
    cg.fillStyle = crowd[i % crowd.length];
    cg.globalAlpha = 0.35 + Math.random() * 0.5;
    cg.fillRect(Math.random() * 512, Math.random() * 128, 2, 2);
  }
  const ctex = new THREE.CanvasTexture(cc);
  ctex.wrapS = THREE.RepeatWrapping;
  const dark = new THREE.MeshLambertMaterial({ color: 0x0c1218 });
  const stand = (w: number, x: number, z: number, ry: number) => {
    const t = ctex.clone(); t.needsUpdate = true; t.repeat.set(w / 40, 1);
    const front = new THREE.MeshLambertMaterial({ map: t });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 14, 10), [dark, dark, dark, dark, front, dark]);
    m.position.set(x, 4, z);
    m.rotation.set(-0.45, ry, 0, "YXZ");
    scene.add(m);
  };
  stand(130, 0, -52, 0); stand(130, 0, 52, Math.PI); stand(92, -70, 0, Math.PI / 2); stand(92, 70, 0, -Math.PI / 2);

  // Advertising boards round the pitch (lit panels) and a floodlight tower at each corner.
  const bc = document.createElement("canvas");
  bc.width = 1024; bc.height = 64;
  const bg = bc.getContext("2d")!;
  ([["#0b2545", "#ffffff", "PITCHSIDEGM"], ["#d4141c", "#ffffff", "MATCHDAY"], ["#111", "#e8c547", "PITCHSIDEGM"], ["#1f6f43", "#ffffff", "FOOTBALL"]] as const).forEach(([b, f, t], k) => {
    bg.fillStyle = b; bg.fillRect(k * 256, 0, 256, 64);
    bg.fillStyle = f; bg.font = "700 40px 'Barlow Condensed',sans-serif"; bg.textAlign = "center"; bg.textBaseline = "middle";
    bg.fillText(t, k * 256 + 128, 34);
  });
  const btex = new THREE.CanvasTexture(bc);
  btex.wrapS = THREE.RepeatWrapping;
  const boardBack = new THREE.MeshStandardMaterial({ color: 0x10161c, roughness: 0.6 });
  const boards = (w: number, x: number, z: number, ry: number) => {
    const t = btex.clone(); t.needsUpdate = true; t.repeat.set(w / 40, 1);
    const face = new THREE.MeshBasicMaterial({ map: t });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.15), [boardBack, boardBack, boardBack, boardBack, face, boardBack]);
    m.position.set(x, 0.45, z);
    m.rotation.y = ry;
    scene.add(m);
  };
  boards(110, 0, -37.5, 0); boards(110, 0, 37.5, Math.PI); boards(60, -57.5, 0, Math.PI / 2); boards(60, 57.5, 0, -Math.PI / 2);
  const pylonM = new THREE.MeshStandardMaterial({ color: 0x3a4450, roughness: 0.5, metalness: 0.4 });
  const lampM = new THREE.MeshBasicMaterial({ color: 0xfdf6e3 });
  const glowC = document.createElement("canvas");
  glowC.width = glowC.height = 64;
  const gx = glowC.getContext("2d")!, ggr = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
  ggr.addColorStop(0, "rgba(255,250,235,.9)"); ggr.addColorStop(0.3, "rgba(255,245,220,.35)"); ggr.addColorStop(1, "rgba(255,240,210,0)");
  gx.fillStyle = ggr; gx.fillRect(0, 0, 64, 64);
  const glow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowC), transparent: true, depthWrite: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = 74 * sx, pz = 56 * sz;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 42, 8), pylonM);
    pole.position.set(px, 21, pz); scene.add(pole);
    const bank = new THREE.Mesh(new THREE.BoxGeometry(7, 4, 0.6), lampM);
    bank.position.set(px, 43, pz); bank.lookAt(0, 0, 0); scene.add(bank);
    const sp = new THREE.Sprite(glow);
    sp.position.set(px * 0.97, 43, pz * 0.97); sp.scale.set(22, 22, 1); scene.add(sp);
  }

  // Goals.
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const net = new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.25 });
  for (const s of [-1, 1]) {
    const x = 52.5 * s;
    for (const z of [-3.66, 3.66]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.44, 8), white);
      p.position.set(x, 1.22, z); p.castShadow = true; scene.add(p);
    }
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7.32, 8), white);
    bar.rotation.x = Math.PI / 2; bar.position.set(x, 2.44, 0); scene.add(bar);
    const n = new THREE.Mesh(new THREE.BoxGeometry(2, 2.44, 7.32, 3, 3, 8), net);
    n.position.set(x + s, 1.22, 0); scene.add(n);
  }

  // The ball: white with dark panels, so you can see it spin.
  const bcv = document.createElement("canvas");
  bcv.width = 256; bcv.height = 128;
  const bx = bcv.getContext("2d")!;
  bx.fillStyle = "#f4f4f4"; bx.fillRect(0, 0, 256, 128);
  bx.fillStyle = "#1d2330";
  for (const [px, py] of [[32, 30], [96, 64], [160, 30], [224, 64], [32, 98], [160, 98], [96, 4], [224, 124]]) {
    bx.beginPath();
    for (let k = 0; k < 5; k++) { const a = k * 1.2566 - 1.57; bx.lineTo(px + 13 * Math.cos(a), py + 13 * Math.sin(a)); }
    bx.fill();
  }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 16), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(bcv), roughness: 0.45 }));
  ball.castShadow = !opts.lowPower;
  ball.position.set(0, BALL_R, 0);
  scene.add(ball);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const pr = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
  };
  const dispose = () => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        const map = (mat as THREE.MeshStandardMaterial).map;
        if (map) map.dispose();
        mat.dispose();
      }
    });
    renderer.dispose();
  };
  return { renderer, scene, camera, ball, resize, dispose };
}
