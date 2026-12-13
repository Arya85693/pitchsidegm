/**
 * A trophy won: confetti in the club's colours fired from both bottom corners, the crowd's roar
 * and applause, and the trophy with its name. Shown once per trophy and save (the keys seen are
 * kept in localStorage). Without motion (the system's reduce-motion setting) only the card shows.
 */
import { useEffect, useRef } from "react";
import type { Trophy } from "../../engine/celebrations";
import type { Club } from "../../engine/types";
import { applause, roar } from "../lib/sound";
import { isNeutral } from "../lib/theme";
import { ClubBadge } from "./bits";

const SEEN_KEY = "pgm-celebrated";
const GOLD = "#E8C547";

function seen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function celebrated(saveId: string, key: string): boolean {
  return seen().includes(`${saveId}|${key}`);
}

export function markCelebrated(saveId: string, key: string): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen(), `${saveId}|${key}`].slice(-200)));
  } catch {
    /* private mode: it may show again next visit */
  }
}

/** The confetti's colours: the club's two, with gold when the second is white or black. */
export function confettiColours(club: Pick<Club, "colors">): string[] {
  const { primary, secondary } = club.colors;
  const plain = isNeutral(secondary);
  return plain ? [primary, primary, secondary, GOLD] : [primary, primary, secondary, secondary];
}

type Piece = { x: number; y: number; vx: number; vy: number; w: number; h: number; color: string; rot: number; vr: number; tilt: number; vt: number; sway: number };

/** Fires confetti on the canvas; returns a function that stops it. */
function fire(canvas: HTMLCanvasElement, colours: string[]): () => void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  const pieces: Piece[] = [];
  const scale = Math.max(0.7, Math.min(1.4, H / 800));
  const burst = (n: number) => {
    for (const side of [0, 1]) {
      for (let i = 0; i < n; i++) {
        const angle = ((52 + Math.random() * 28) * Math.PI) / 180; // up and inwards
        const speed = (15 + Math.random() * 11) * scale;
        pieces.push({
          x: side ? W + 10 : -10,
          y: H + 10,
          vx: Math.cos(angle) * speed * (side ? -1 : 1),
          vy: -Math.sin(angle) * speed,
          w: 7 + Math.random() * 7,
          h: 10 + Math.random() * 10,
          color: colours[Math.floor(Math.random() * colours.length)],
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.3,
          tilt: Math.random() * Math.PI,
          vt: 0.08 + Math.random() * 0.12,
          sway: Math.random() * Math.PI * 2,
        });
      }
    }
  };
  const waves = [[0, 110], [450, 80], [1000, 60]] as const;
  const timers = waves.map(([at, n]) => window.setTimeout(() => burst(n), at));
  let raf = 0;
  const start = performance.now();
  const tick = (now: number) => {
    ctx.clearRect(0, 0, W, H);
    const t = (now - start) / 1000;
    for (const p of pieces) {
      p.vx *= 0.985;
      p.vy = Math.min(p.vy + 0.32 * scale, 3.2 * scale); // falls slowly once it turns over
      p.sway += 0.05;
      p.x += p.vx + (p.vy > 0 ? Math.sin(p.sway) * 1.1 : 0);
      p.y += p.vy;
      p.rot += p.vr;
      p.tilt += p.vt;
      if (p.y > H + 30) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      const w = p.w * Math.abs(Math.cos(p.tilt)); // turning over in the air
      ctx.fillRect(-w / 2, -p.h / 2, w, p.h);
      ctx.restore();
    }
    if (t < 9 && (t < 1.5 || pieces.some((p) => p.y < H + 30))) raf = requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, W, H);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    timers.forEach((x) => window.clearTimeout(x));
    cancelAnimationFrame(raf);
  };
}

export function Celebration({ trophy, club, season, onClose }: { trophy: Trophy; club: Club; season: string; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    roar(4.5);
    applause(5, 3);
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (still || !canvasRef.current) return;
    return fire(canvasRef.current, confettiColours(club));
  }, [club]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/70 backdrop-blur-[2px]" role="dialog" aria-label={`${trophy.name} won`}>
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 h-full w-full" aria-hidden="true" />
      <div className="celebrate-card card relative w-[min(92vw,460px)] overflow-hidden text-center">
        <div className="h-2" style={{ background: `linear-gradient(90deg, ${club.colors.primary} 0%, ${club.colors.primary} 40%, ${club.colors.secondary} 100%)` }} />
        <div className="px-6 pb-6 pt-5">
          <svg className="celebrate-cup mx-auto h-28 w-28" viewBox="0 0 120 124" aria-hidden="true">
            <defs>
              <linearGradient id="cup-gold" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FBE38A" />
                <stop offset="0.5" stopColor="#D9AE2C" />
                <stop offset="1" stopColor="#8C6A12" />
              </linearGradient>
            </defs>
            <g fill="none" stroke="url(#cup-gold)" strokeWidth="7" strokeLinecap="round">
              <path d="M30 30 Q10 30 12 48 Q14 62 34 64" />
              <path d="M90 30 Q110 30 108 48 Q106 62 86 64" />
            </g>
            <path d="M28 18 H92 V40 Q92 78 60 84 Q28 78 28 40 Z" fill="url(#cup-gold)" />
            <rect x="54" y="83" width="12" height="16" fill="url(#cup-gold)" />
            <rect x="38" y="98" width="44" height="10" rx="2" fill="url(#cup-gold)" />
            <rect x="32" y="108" width="56" height="12" rx="2" fill="#5b3f0a" />
            <path className="celebrate-shine" d="M40 24 V44 Q42 64 54 74" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.6" />
          </svg>
          <p className="label mt-2">{season}</p>
          <h2 className="font-display text-5xl font-bold uppercase leading-none mt-1">{trophy.kind === "league" ? "Champions" : "Winners"}</h2>
          <p className="mt-2 font-display text-2xl">{trophy.name}</p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <ClubBadge club={club} size={40} />
            <span className="font-display text-xl font-bold">{club.name}</span>
          </div>
          <button className="btn btn-primary mt-6" onClick={onClose} autoFocus>Continue</button>
        </div>
      </div>
    </div>
  );
}
