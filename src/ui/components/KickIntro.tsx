/**
 * Before a watched match: under one floodlight, a backlit player rimmed in your club's colour
 * runs in and strikes the ball, which flies at the screen; two bands in your colours sweep
 * across and the crest shows, then the match. About 2.3 seconds; a click or Skip ends it.
 * Not shown with reduced motion.
 */
import { useEffect, useMemo, useRef } from "react";
import type { Club } from "../../engine/types";
import { kick, roar, whoosh } from "../lib/sound";
import { clubAccent, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

const KICK_AT = 680; // ms: boot meets ball
const INK = "#060709";
const HIT_AT = 1330; // ms: ball meets the screen
const END_AT = 2300;

export function KickIntro({ club, shirt, onDone }: { club: Club; shirt: string; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  const still = useMemo(() => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  useEffect(() => {
    if (still) {
      done.current();
      return;
    }
    roar(2.4);
    const timers = [
      window.setTimeout(kick, KICK_AT),
      window.setTimeout(() => whoosh((HIT_AT - KICK_AT - 30) / 1000), KICK_AT + 20),
      window.setTimeout(() => done.current(), END_AT),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [still]);
  const crowd = useMemo(() => Array.from({ length: 140 }, (_, i) => ({
    x: (i * 53) % 800 + ((i * 7) % 11),
    y: 120 + ((i * 29) % 150),
    r: 2 + ((i * 13) % 3),
    c: i % 3 === 0 ? club.colors.primary : i % 3 === 1 ? "#3a3f47" : "#23262c",
  })), [club.colors.primary]);
  if (still) return null;

  // The player is a silhouette: the kit only just catches the light; the rim is the club's colour.
  const skin = INK;
  const shorts = INK;
  const rim = clubAccent(club.colors);

  return (
    <div className="kick fixed inset-0 z-[60] overflow-hidden bg-[#050608] cursor-pointer" onClick={() => done.current()} role="presentation">
      <svg className="kick-stage absolute inset-0 h-full w-full" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <radialGradient id="kick-haze" cx="0.5" cy="0" r="0.5">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.14" />
            <stop offset="0.6" stopColor="#ffffff" stopOpacity="0.03" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="kick-pitch" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#10261a" />
            <stop offset="1" stopColor="#050a07" />
          </linearGradient>
          <radialGradient id="kick-ballfill" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#8e949b" />
          </radialGradient>
          <filter id="kick-bokeh"><feGaussianBlur stdDeviation="2.2" /></filter>
        </defs>
        <rect width="800" height="450" fill="#050608" />
        {/* the stand, out of focus */}
        <g filter="url(#kick-bokeh)" opacity="0.55">
          {crowd.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r + 1} fill={d.c} />)}
        </g>
        {/* the pitch in the dark, one floodlight on the ball */}
        <rect y="300" width="800" height="150" fill="url(#kick-pitch)" />
        {Array.from({ length: 8 }, (_, i) => <rect key={i} x={i * 100} y="300" width="50" height="150" fill="rgba(255,255,255,0.025)" />)}
        <ellipse cx="370" cy="0" rx="300" ry="420" fill="url(#kick-haze)" />
        <ellipse cx="370" cy="372" rx="150" ry="22" fill="rgba(255,255,255,0.05)" />

        {/* the player, side on, facing the ball */}
        <g className="kick-runner" style={{ filter: `drop-shadow(0 0 1px ${rgba(rim, 0.95)}) drop-shadow(0 0 8px ${rgba(rim, 0.45)})` }}>
          <ellipse cx="345" cy="380" rx="48" ry="6" fill="rgba(0,0,0,0.6)" />
          {/* back arm */}
          <g className="kick-arm-back" style={{ transformOrigin: "338px 204px" }}>
            <path d="M338 204 L322 238 L318 266" stroke={skin} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M338 204 L328 224" stroke={shirt} strokeOpacity="0.16" strokeWidth="14" strokeLinecap="round" />
          </g>
          {/* standing leg */}
          <path d="M334 272 L338 322 L342 370" stroke={skin} strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M339 340 L342 370" stroke={shirt} strokeOpacity="0.16" strokeWidth="15" strokeLinecap="round" />
          <ellipse cx="350" cy="375" rx="14" ry="6" fill={INK} />
          {/* kicking leg: thigh swings about the hip, the shin about the knee */}
          <g className="kick-leg" style={{ transformOrigin: "330px 272px" }}>
            <path d="M330 272 L330 322" stroke={skin} strokeWidth="16" strokeLinecap="round" />
            <g className="kick-shin" style={{ transformOrigin: "330px 322px" }}>
              <path d="M330 322 L330 368" stroke={skin} strokeWidth="13" strokeLinecap="round" />
              <path d="M330 340 L330 368" stroke={shirt} strokeOpacity="0.16" strokeWidth="14" strokeLinecap="round" />
              <ellipse cx="338" cy="372" rx="14" ry="6" fill={INK} />
            </g>
          </g>
          {/* shorts, shirt, head */}
          <path d="M314 262 L350 262 L352 292 L334 292 L330 282 L322 294 L310 290 Z" fill={shorts} />
          <path d="M314 266 L348 266 L358 206 Q342 192 324 202 Z" fill={INK} />
          <path d="M314 266 L348 266 L358 206 Q342 192 324 202 Z" fill={shirt} opacity="0.16" />
          <circle cx="345" cy="180" r="17" fill={skin} />
          <path d="M329 176 Q330 158 347 160 Q362 162 361 176 Q352 168 340 170 Q333 171 329 176 Z" fill={INK} />
          {/* front arm */}
          <g className="kick-arm-front" style={{ transformOrigin: "346px 206px" }}>
            <path d="M346 206 L372 226 L392 222" stroke={skin} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M346 206 L360 217" stroke={shirt} strokeOpacity="0.16" strokeWidth="14" strokeLinecap="round" />
          </g>
        </g>

        {/* the ball: struck, it flies at the screen */}
        <g className="kick-ball" style={{ transformOrigin: "392px 362px" }}>
          <g className="kick-spin" style={{ transformOrigin: "392px 362px" }}>
            <circle cx="392" cy="362" r="11" fill="url(#kick-ballfill)" />
            <path d="M392 357 L396.8 360.5 L395 366 L389 366 L387.2 360.5 Z" fill="rgba(20,22,26,0.55)" />
            <path d="M392 351 L392 357 M396.8 360.5 L402.4 358.6 M395 366 L398.5 371 M389 366 L385.5 371 M387.2 360.5 L381.6 358.6" stroke="rgba(20,22,26,0.35)" strokeWidth="0.5" />
          </g>
        </g>
      </svg>
      <div className="kick-flash absolute inset-0" style={{ background: `radial-gradient(circle at 50% 45%, ${rgba(rim, 0.7)}, transparent 70%)` }} aria-hidden="true" />
      <div className="kick-band absolute inset-0" style={{ background: club.colors.secondary }} aria-hidden="true" />
      <div className="kick-band kick-band-2 absolute inset-0 grid place-items-center" style={{ background: club.colors.primary }} aria-hidden="true">
        <span className="kick-crest"><ClubBadge club={club} size={96} /></span>
      </div>
      <button className="absolute top-4 right-4 rounded-full border border-white/20 bg-black/30 px-4 py-1.5 text-sm text-white/80 backdrop-blur hover:text-white" onClick={(e) => { e.stopPropagation(); done.current(); }}>Skip</button>
    </div>
  );
}
