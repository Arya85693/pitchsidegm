/**
 * Plays the commentary: the recorded clips (public/audio/commentary, made by
 * pipeline/commentary/generate.py) stitched together, a name or club slotted between the two
 * halves of a line. Decides whether there is room for each line the director offers: goals cut
 * in, the run of play only fills silence, and a line that waited too long is dropped.
 * On with the sound and its own switch (kept in localStorage, per device).
 */
import { audio, soundOn } from "../lib/sound";
import { Bag, type Line } from "./director";
import { callName, fileId, nameKey } from "./names";

const BASE = "/audio/commentary/";
const KEY = "pgm-commentary";

export function commentaryOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setCommentaryOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* private mode: stays as it is for this visit */
  }
}

export const PLAYER_TUNING = {
  /** Seconds between the parts of one line. */
  partGap: 0.03,
  /** Between two lines by the same voice, and when the other voice comes in. */
  lineGap: 0.25,
  roleGap: 0.45,
  /** Lines of the run of play (priority 1) that may wait at once. */
  queue: 3,
  /** Quiet seconds before filler (priority 0) may be said. */
  fillerRest: 1.2,
};

interface Entry { slot?: "name" | "club" | "n"; pre?: string; post?: string }
interface Manifest {
  version: number; lead: Record<string, Entry[]>; co: Record<string, Entry[]>; numbers: string[];
  /** Every phrase and number clip in one file: where each one starts and how long it is, in bytes. */
  pack?: { file: string; parts: Record<string, [number, number]> };
}

export interface Speaker { name: string; nationality?: string }

let manifestLoad: Promise<Manifest | null> | null = null;
function manifest(): Promise<Manifest | null> {
  manifestLoad ??= fetch(BASE + "manifest.json")
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
    .catch(() => null);
  return manifestLoad;
}

/** The recording of a player's name as TV says it. */
export function nameUrl(p: Speaker): string {
  return `${BASE}names/${fileId(nameKey(callName(p.name, p.nationality)))}.mp3`;
}
export function clubUrl(shortName: string): string {
  return `${BASE}clubs/${fileId(nameKey(shortName))}.mp3`;
}

type Queued = { line: Line; until: number; batch: number };

export class Commentary {
  private man: Manifest | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private ready = new Map<string, AudioBuffer | null>();
  private queue: Queued[] = [];
  private playing: AudioBufferSourceNode[] = [];
  private busyUntil = 0; // audio-clock time the current line ends
  private lastRole: "lead" | "co" | null = null;
  private timer = 0;
  private bag = new Bag();
  private out: GainNode | null = null;
  private closing = false; // takes no new lines
  private batch = 0;

  constructor(
    private player: (id: string) => Speaker | null,
    private club: (id: string) => string | null,
  ) {}

  /** Loads the manifest and both squads' names and clubs, then every line in the background. */
  async prepare(playerIds: string[], clubIds: string[]): Promise<void> {
    this.man = await manifest();
    if (!this.man || this.closing) return;
    const urls: string[] = [];
    for (const id of playerIds) { const p = this.player(id); if (p) urls.push(nameUrl(p)); }
    for (const id of clubIds) { const c = this.club(id); if (c) urls.push(clubUrl(c)); }
    await Promise.all([this.loadPack(), ...urls.map((u) => this.load(u))]);
  }

  /** The phrases and numbers: one download, cut into clips. */
  private packLoad: Promise<void> | null = null;
  private loadPack(): Promise<void> {
    const pack = this.man?.pack, c = audio();
    if (!pack || !c) return Promise.resolve();
    this.packLoad ??= fetch(BASE + pack.file)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then(async (all) => {
        if (!all) return;
        await Promise.all(Object.entries(pack.parts).map(async ([rel, [at, length]]) => {
          // decodeAudioData takes its buffer over, so each clip gets a copy of its bytes.
          const b = await c.decodeAudioData(all.slice(at, at + length)).catch(() => null);
          this.ready.set(BASE + rel, b);
        }));
      })
      .catch(() => { this.packLoad = null; });
    return this.packLoad;
  }

  /** Offers the director's lines; each is said, queued or dropped. */
  say(lines: Line[]): void {
    if (this.closing || !this.man || !commentaryOn() || !soundOn()) return;
    const c = audio();
    if (!c) return;
    const now = performance.now() / 1000;
    const batch = ++this.batch;
    for (const line of lines) {
      if (line.cut) this.hush();
      const speaking = this.busyUntil > c.currentTime || this.queue.length > 0;
      if (line.pri === 0) {
        if (speaking || c.currentTime - this.busyUntil < PLAYER_TUNING.fillerRest) continue;
      } else if (line.pri === 1) {
        if (this.queue.length >= PLAYER_TUNING.queue) continue;
      } else {
        // A chance or bigger: the run of play still waiting from before makes way.
        this.queue = this.queue.filter((q) => q.line.pri >= 2 || q.batch === batch);
      }
      this.queue.push({ line, until: now + line.ttl, batch });
    }
    this.pump();
  }

  /** Stops talking and forgets what was waiting (pause, skip, leaving the match). */
  hush(): void {
    this.queue = [];
    for (const s of this.playing) { try { s.stop(); } catch { /* already ended */ } }
    this.playing = [];
    this.busyUntil = 0;
    window.clearTimeout(this.timer);
  }

  /** Leaving the match: stop at once, or, at full time, let the last words finish over the report. */
  dispose(finish = false): void {
    if (!finish) this.hush();
    this.closing = true;
  }

  private pump(): void {
    window.clearTimeout(this.timer);
    const c = audio();
    if (!c) return;
    const wait = this.busyUntil - c.currentTime;
    if (wait > 0.02) {
      this.timer = window.setTimeout(() => this.pump(), wait * 1000);
      return;
    }
    const now = performance.now() / 1000;
    while (this.queue.length) {
      const { line, until } = this.queue.shift()!;
      if (until < now) continue;
      const parts = this.parts(line);
      if (!parts) continue;
      this.play(c, line, parts);
      break;
    }
  }

  private play(c: AudioContext, line: Line, parts: AudioBuffer[]): void {
    if (!this.out) {
      this.out = c.createGain();
      this.out.gain.value = 1;
      this.out.connect(c.destination);
    }
    const gap = this.lastRole && this.lastRole !== line.role ? PLAYER_TUNING.roleGap : PLAYER_TUNING.lineGap;
    let t = Math.max(c.currentTime + 0.02, this.busyUntil + gap);
    this.playing = [];
    for (const b of parts) {
      const src = c.createBufferSource();
      src.buffer = b;
      src.connect(this.out);
      src.start(t);
      this.playing.push(src);
      t += b.duration + PLAYER_TUNING.partGap;
    }
    this.busyUntil = t;
    this.lastRole = line.role;
    this.timer = window.setTimeout(() => this.pump(), (t - c.currentTime) * 1000);
  }

  /** The decoded clips for a line, or null when it can't be said with what has loaded. */
  private parts(line: Line): AudioBuffer[] | null {
    const man = this.man!;
    if (line.score) {
      const { home, away, h, a } = line.score;
      const hc = this.clubClip(home), ac = this.clubClip(away);
      const hn = this.got(`${BASE}numbers/${h}.mp3`), an = this.got(`${BASE}numbers/${a}.mp3`);
      if (hc && ac && hn && an) return [hc, hn, ac, an];
      return this.parts(h === a ? { ...line, score: undefined, key: "score.level" } : { ...line, score: undefined, key: "score.lead", club: h > a ? home : away });
    }
    if (!line.key) return null;
    const entries = man[line.role][line.key];
    if (!entries) return null;
    const slotClip = (e: Entry): AudioBuffer | null | undefined => {
      if (!e.slot) return undefined;
      if (e.slot === "name") return line.name ? this.nameClip(line.name) : null;
      if (e.slot === "club") return line.club ? this.clubClip(line.club) : null;
      return line.n != null ? this.got(`${BASE}numbers/${line.n}.mp3`) : null;
    };
    const usable = entries.map((e, i) => (slotClip(e) !== null && (!e.pre || this.got(BASE + e.pre)) && (!e.post || this.got(BASE + e.post)) ? i : -1)).filter((i) => i >= 0);
    const i = this.bag.pick(`${line.role}:${line.key}`, usable);
    if (i == null) return null;
    const e = entries[i];
    const out: AudioBuffer[] = [];
    if (e.pre) out.push(this.got(BASE + e.pre)!);
    const slot = slotClip(e);
    if (slot) out.push(slot);
    if (e.post) out.push(this.got(BASE + e.post)!);
    return out.length ? out : null;
  }

  private nameClip(id: string): AudioBuffer | null {
    const p = this.player(id);
    return p ? this.got(nameUrl(p)) : null;
  }

  private clubClip(id: string): AudioBuffer | null {
    const c = this.club(id);
    return c ? this.got(clubUrl(c)) : null;
  }

  /** A clip if it has loaded; asks for it otherwise, for next time. */
  private got(url: string): AudioBuffer | null {
    if (this.ready.has(url)) return this.ready.get(url)!;
    void this.load(url);
    return null;
  }

  private load(url: string): Promise<AudioBuffer | null> {
    if (this.man?.pack?.parts[url.slice(BASE.length)]) {
      void this.loadPack();
      return Promise.resolve(this.ready.get(url) ?? null);
    }
    let p = this.buffers.get(url);
    if (!p) {
      const c = audio();
      if (!c) return Promise.resolve(null); // sound off: try again once it is on
      p = fetch(url)
        .then((r) => (r.ok && !(r.headers.get("content-type") ?? "").includes("text/html") ? r.arrayBuffer() : null))
        .then((b) => (b ? c.decodeAudioData(b) : null))
        .catch(() => null)
        .then((b) => { this.ready.set(url, b); return b; });
      this.buffers.set(url, p);
    }
    return p;
  }
}
