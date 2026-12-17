/**
 * Match-day sounds, made in the browser with the Web Audio API: no audio files. A referee's
 * whistle is a high tone (about 2.9 kHz) fluttered by the pea inside it, with a little breath;
 * applause is many short bursts of filtered noise, one per clap; a crowd's roar is a swell of
 * low filtered noise. Browsers play sound only after a click on the page, which every caller
 * follows. Off with the speaker button in the top bar (kept in localStorage).
 */

const KEY = "pgm-sound";
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: stays on for this visit */
  }
}

/** The shared audio context, or null when sound is off (the commentary plays through it too). */
export function audio(): AudioContext | null {
  if (typeof window === "undefined" || !soundOn()) return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Two seconds of white noise, shared by every sound. */
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

/** One blast of the whistle from `at` for `length` seconds. */
function blast(c: AudioContext, at: number, length: number, volume = 0.16): void {
  const end = at + length;
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(volume, at + 0.025);
  env.gain.setValueAtTime(volume, end - 0.06);
  env.gain.linearRampToValueAtTime(0, end);
  env.connect(c.destination);

  // The tone, rising a touch as the breath builds.
  const tone = c.createOscillator();
  tone.type = "triangle";
  tone.frequency.setValueAtTime(2650, at);
  tone.frequency.linearRampToValueAtTime(2900, at + 0.06);
  // The pea: a fast wobble in pitch and loudness.
  const pea = c.createOscillator();
  pea.frequency.value = 34;
  const peaPitch = c.createGain();
  peaPitch.gain.value = 160;
  pea.connect(peaPitch).connect(tone.frequency);
  const flutter = c.createGain();
  flutter.gain.value = 0.75;
  const peaLoud = c.createGain();
  peaLoud.gain.value = 0.25;
  pea.connect(peaLoud).connect(flutter.gain);
  tone.connect(flutter).connect(env);

  // Breath through the slot.
  const breath = c.createBufferSource();
  breath.buffer = noiseBuffer(c);
  const band = c.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 2900;
  band.Q.value = 3;
  const breathGain = c.createGain();
  breathGain.gain.value = 0.35;
  breath.connect(band).connect(breathGain).connect(env);

  for (const n of [tone, pea, breath]) {
    n.start(at);
    n.stop(end + 0.02);
  }
}

/** Kick-off one blast, half time two, full time three with the last one long. */
export function whistle(kind: "kickoff" | "halftime" | "fulltime"): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.03;
  const blasts: [number, number][] =
    kind === "kickoff" ? [[0, 0.5]] : kind === "halftime" ? [[0, 0.28], [0.4, 0.75]] : [[0, 0.28], [0.4, 0.28], [0.8, 1.1]];
  for (const [start, length] of blasts) blast(c, t + start, length);
}

/** Applause for `seconds`: claps building, holding and dying away. `size` 1 is a press room, 3 a stand. */
export function applause(seconds = 3.5, size = 1): void {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + 0.03;
  const buf = noiseBuffer(c);
  const out = c.createGain();
  out.gain.value = 0.5;
  out.connect(c.destination);
  const peak = 28 * size; // claps a second at the height of it
  let t = 0;
  while (t < seconds) {
    const rise = Math.min(1, t / 0.35);
    const fall = Math.min(1, (seconds - t) / 1.4);
    const rate = Math.max(2, peak * rise * fall);
    t += (-Math.log(1 - Math.random()) / rate);
    if (t >= seconds) break;
    const at = t0 + t;
    const clap = c.createBufferSource();
    clap.buffer = buf;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 900 + Math.random() * 1600;
    band.Q.value = 1.1;
    const g = c.createGain();
    const loud = (0.25 + Math.random() * 0.35) * Math.min(1, rise * fall + 0.2);
    g.gain.setValueAtTime(loud, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.04 + Math.random() * 0.05);
    clap.connect(band).connect(g).connect(out);
    clap.start(at, Math.random() * 1.8, 0.12);
  }
}

/** A crowd's roar swelling and fading over `seconds`. */
export function roar(seconds = 3.5): void {
  const c = audio();
  if (!c) return;
  const t0 = c.currentTime + 0.03;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const low = c.createBiquadFilter();
  low.type = "bandpass";
  low.frequency.value = 650;
  low.Q.value = 0.6;
  const g = c.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.32, t0 + 0.7);
  g.gain.setValueAtTime(0.32, t0 + seconds * 0.4);
  g.gain.linearRampToValueAtTime(0, t0 + seconds);
  src.connect(low).connect(g).connect(c.destination);
  src.start(t0);
  src.stop(t0 + seconds + 0.05);
}

/** A boot striking the ball: a low thump with a sharp click. */
export function kick(): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  const thump = c.createOscillator();
  thump.frequency.setValueAtTime(150, t);
  thump.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = c.createGain();
  g.gain.setValueAtTime(0.7, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
  thump.connect(g).connect(c.destination);
  thump.start(t);
  thump.stop(t + 0.2);
  const click = c.createBufferSource();
  click.buffer = noiseBuffer(c);
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 2500;
  const cg = c.createGain();
  cg.gain.setValueAtTime(0.35, t);
  cg.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  click.connect(hp).connect(cg).connect(c.destination);
  click.start(t, 0, 0.05);
}

/** The ball rushing past: a noise sweep rising over `seconds`, ending in a thud. */
export function whoosh(seconds = 0.55): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime + 0.01;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const band = c.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 1.4;
  band.frequency.setValueAtTime(300, t);
  band.frequency.exponentialRampToValueAtTime(2400, t + seconds);
  const g = c.createGain();
  g.gain.setValueAtTime(0.001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + seconds);
  g.gain.exponentialRampToValueAtTime(0.001, t + seconds + 0.08);
  src.connect(band).connect(g).connect(c.destination);
  src.start(t, 0, seconds + 0.1);
  const hit = c.createOscillator();
  hit.frequency.setValueAtTime(90, t + seconds);
  hit.frequency.exponentialRampToValueAtTime(35, t + seconds + 0.25);
  const hg = c.createGain();
  hg.gain.setValueAtTime(0.001, t);
  hg.gain.setValueAtTime(0.9, t + seconds);
  hg.gain.exponentialRampToValueAtTime(0.001, t + seconds + 0.3);
  hit.connect(hg).connect(c.destination);
  hit.start(t + seconds);
  hit.stop(t + seconds + 0.32);
}

/**
 * The crowd under a match: a low murmur of filtered noise, with a slow swell so it never sits still.
 * `level` from 0 (quiet) to 1 (a chance on); the murmur follows it over a second or so.
 */
let bed: { src: AudioBufferSourceNode; gain: GainNode; swell: OscillatorNode } | null = null;

export function crowd(level: number | null): void {
  const c = audio();
  if (level === null || !c) {
    if (bed) {
      const t = bed.gain.context.currentTime;
      bed.gain.gain.cancelScheduledValues(t);
      bed.gain.gain.setTargetAtTime(0, t, 0.3);
      bed.src.stop(t + 1.5);
      bed.swell.stop(t + 1.5);
      bed = null;
    }
    return;
  }
  if (!bed) {
    const src = c.createBufferSource();
    src.buffer = noiseBuffer(c);
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 520;
    band.Q.value = 0.5;
    const gain = c.createGain();
    gain.gain.value = 0;
    const wobble = c.createGain();
    wobble.gain.value = 1;
    const swell = c.createOscillator();
    swell.frequency.value = 0.13;
    const depth = c.createGain();
    depth.gain.value = 0.25;
    swell.connect(depth).connect(wobble.gain);
    src.connect(band).connect(wobble).connect(gain).connect(c.destination);
    src.start();
    swell.start();
    bed = { src, gain, swell };
  }
  bed.gain.gain.setTargetAtTime(0.03 + 0.09 * Math.max(0, Math.min(1, level)), c.currentTime, 0.6);
}
