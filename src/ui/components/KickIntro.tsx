/**
 * Before a watched match: under one floodlight, a player in your kit volleys the ball, which
 * flies at the screen; two bands in your colours sweep across and the crest shows, then the
 * match. About 2.6 seconds; a click or Skip ends it. Not shown with reduced motion.
 *
 * The player is "Soccer player flying kick the ball" by Abdul Latif on LottieFiles (Lottie
 * Simple License: free to use, no attribution needed), recoloured to the kit as it plays; the
 * light-blue shape behind him is left out (src/ui/assets/kick-volley.json). The player library
 * and the animation load only when the intro opens.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Club } from "../../engine/types";
import { kick, roar, whoosh } from "../lib/sound";
import { clubAccent, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

const KICK_AT = 250; // ms: the volley starts (boot on ball)
const SPEED = 1.6; // the animation's playback speed
const HANDOFF_AT = KICK_AT + Math.round((40 / 30 / SPEED) * 1000); // ms: our ball takes over from the animation's
const HIT_AT = HANDOFF_AT + 370; // ms: ball meets the screen
const END_AT = 2600;

// The animation's kit colours, and what they become.
const SHIRT = "#d9022e";
const SLEEVE = "#c60533";
const SHORTS = "#241e20";
const BOOTS = "#047dc6";

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c: number[]) => `#${c.slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
const shade = (hex: string, f: number): string => `#${toRgb(hex).map((x) => Math.round(x * (1 - f)).toString(16).padStart(2, "0")).join("")}`;
const near = (a: string, b: string) => toRgb(a).reduce((s, x, i) => s + Math.abs(x - toRgb(b)[i]), 0) < 60;

/** A copy of the animation with its kit colours swapped. */
export function recolour(data: unknown, map: Record<string, string>): unknown {
  const copy = structuredClone(data);
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (!o || typeof o !== "object") return;
    const r = o as Record<string, unknown>;
    const c = (r.c as { k?: unknown } | undefined)?.k;
    if ((r.ty === "fl" || r.ty === "st") && Array.isArray(c) && typeof c[0] === "number") {
      const to = map[toHex(c as number[])];
      if (to) (r.c as { k: number[] }).k = [...toRgb(to).map((x) => x / 255), (c as number[])[3] ?? 1];
    }
    Object.values(r).forEach(walk);
  };
  walk(copy);
  return copy;
}

export function KickIntro({ club, shirt, onDone }: { club: Club; shirt: string; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  const still = useMemo(() => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const holder = useRef<HTMLDivElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  // Shorts in the club's other colour (or white against a dark one); boots that show in the dark.
  const shorts = near(shirt, club.colors.primary) ? club.colors.secondary : club.colors.primary;
  const kit = useMemo(() => ({
    [SHIRT]: shirt,
    [SLEEVE]: shade(shirt, 0.12),
    [SHORTS]: near(shorts, shirt) ? (near(shirt, "#ffffff") ? "#1d2230" : "#f4f4f4") : shorts,
    [BOOTS]: "#f4f4f4",
  }), [shirt, shorts]);

  // Load the player and the animation, then run.
  useEffect(() => {
    if (still) {
      done.current();
      return;
    }
    let cancelled = false;
    let anim: { play: () => void; goToAndStop: (f: number, isFrame: boolean) => void; setSpeed: (s: number) => void; destroy: () => void } | null = null;
    const timers: number[] = [];
    Promise.all([import("lottie-web/build/player/lottie_light"), import("../assets/kick-volley.json")])
      .then(([lottie, data]) => {
        if (cancelled || !holder.current) return;
        anim = lottie.default.loadAnimation({
          container: holder.current, renderer: "svg", loop: false, autoplay: false,
          animationData: recolour(data.default, kit),
        });
        anim.setSpeed(SPEED);
        anim.goToAndStop(0, true);
        setReady(true);
        roar(2.6);
        timers.push(
          window.setTimeout(() => { kick(); anim?.play(); }, KICK_AT),
          window.setTimeout(() => { whoosh((HIT_AT - HANDOFF_AT) / 1000); handoff(); }, HANDOFF_AT),
          window.setTimeout(() => done.current(), END_AT),
        );
      })
      .catch(() => done.current());
    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
      anim?.destroy();
    };
  }, [still, kit]);

  /** Our ball takes over where the animation's is, and flies into the screen. */
  function handoff() {
    const from = holder.current?.querySelector<SVGGElement>(".kick-lottie-ball");
    const el = ball.current;
    if (!from || !el) return;
    const r = from.getBoundingClientRect();
    from.style.visibility = "hidden";
    const size = Math.max(8, Math.min(r.width, r.height));
    el.style.width = el.style.height = `${size}px`;
    el.style.left = `${r.left + r.width / 2 - size / 2}px`;
    el.style.top = `${r.top + r.height / 2 - size / 2}px`;
    el.style.opacity = "1";
    const dx = window.innerWidth / 2 - (r.left + r.width / 2);
    const dy = window.innerHeight * 0.45 - (r.top + r.height / 2);
    const scale = (Math.hypot(window.innerWidth, window.innerHeight) / size) * 1.3;
    el.animate(
      [{ transform: "translate(0, 0) scale(1) rotate(0deg)" }, { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(-320deg)` }],
      { duration: HIT_AT - HANDOFF_AT, easing: "cubic-bezier(0.6, 0, 1, 1)", fill: "forwards" },
    );
  }

  const crowd = useMemo(() => Array.from({ length: 140 }, (_, i) => ({
    x: (i * 53) % 800 + ((i * 7) % 11),
    y: 120 + ((i * 29) % 150),
    r: 2 + ((i * 13) % 3),
    c: i % 3 === 0 ? club.colors.primary : i % 3 === 1 ? "#3a3f47" : "#23262c",
  })), [club.colors.primary]);
  if (still) return null;
  const rim = clubAccent(club.colors);

  return (
    <div className={`kick fixed inset-0 z-[60] overflow-hidden bg-[#050608] cursor-pointer ${ready ? "kick-go" : ""}`} onClick={() => done.current()} role="presentation">
      <div className="kick-stage absolute inset-0">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <radialGradient id="kick-haze" cx="0.5" cy="0" r="0.5">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="0.6" stopColor="#ffffff" stopOpacity="0.04" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="kick-pitch" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10261a" />
              <stop offset="1" stopColor="#050a07" />
            </linearGradient>
            <filter id="kick-bokeh"><feGaussianBlur stdDeviation="2.2" /></filter>
          </defs>
          <rect width="800" height="450" fill="#050608" />
          {/* the stand, out of focus */}
          <g filter="url(#kick-bokeh)" opacity="0.55">
            {crowd.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r + 1} fill={d.c} />)}
          </g>
          {/* the pitch in the dark, one floodlight on the player */}
          <rect y="300" width="800" height="150" fill="url(#kick-pitch)" />
          {Array.from({ length: 8 }, (_, i) => <rect key={i} x={i * 100} y="300" width="50" height="150" fill="rgba(255,255,255,0.025)" />)}
          <ellipse cx="470" cy="0" rx="320" ry="440" fill="url(#kick-haze)" />
          <ellipse cx="500" cy="392" rx="170" ry="20" fill="rgba(0,0,0,0.45)" />
        </svg>
        {/* the player, lit by the floodlight with a touch of the club's colour */}
        <div
          ref={holder}
          className="kick-player absolute"
          style={{
            right: "6vw", bottom: "6vh", width: "min(72vw, 920px)", aspectRatio: "1080 / 800",
            filter: `drop-shadow(0 0 1px ${rgba(rim, 0.6)}) drop-shadow(0 18px 30px rgba(0,0,0,0.55))`,
          }}
          aria-hidden="true"
        />
      </div>
      {/* the ball that flies into the screen */}
      <div ref={ball} className="fixed left-0 top-0 opacity-0 pointer-events-none" style={{ willChange: "transform" }} aria-hidden="true">
        <svg viewBox="0 0 100 100" className="h-full w-full">
          <circle cx="50" cy="50" r="48" fill="#ffffff" stroke="#323254" strokeWidth="3" />
          <path d="M50 34 L65 45 L59 63 L41 63 L35 45 Z" fill="#323254" />
          <path d="M50 2 L50 34 M65 45 L95 37 M59 63 L77 88 M41 63 L23 88 M35 45 L5 37" stroke="#323254" strokeWidth="3" />
          <path d="M42 4 L50 12 L58 4 M88 26 L86 38 L96 44 M83 82 L74 82 L70 94 M17 82 L26 82 L30 94 M12 26 L14 38 L4 44" fill="#323254" stroke="#323254" strokeWidth="2" />
        </svg>
      </div>
      <div className="kick-flash absolute inset-0" style={{ background: `radial-gradient(circle at 50% 45%, ${rgba(rim, 0.7)}, transparent 70%)` }} aria-hidden="true" />
      <div className="kick-band absolute inset-0" style={{ background: club.colors.secondary }} aria-hidden="true" />
      <div className="kick-band kick-band-2 absolute inset-0 grid place-items-center" style={{ background: club.colors.primary }} aria-hidden="true">
        <span className="kick-crest"><ClubBadge club={club} size={96} /></span>
      </div>
      <button className="absolute top-4 right-4 rounded-full border border-white/20 bg-black/30 px-4 py-1.5 text-sm text-white/80 backdrop-blur hover:text-white" onClick={(e) => { e.stopPropagation(); done.current(); }}>Skip</button>
    </div>
  );
}
