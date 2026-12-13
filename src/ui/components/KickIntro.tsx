/**
 * Before a watched match: under the floodlights a player in your kit runs in and strikes the
 * ball, which flies at the screen and hits it; a wipe in your club's colour opens the match.
 * About 2 seconds; a click or Skip ends it. Not shown with reduced motion.
 */
import { useEffect, useMemo, useRef } from "react";
import type { Club } from "../../engine/types";
import { kick, roar, whoosh } from "../lib/sound";
import { colourDistance, inkOn } from "../lib/theme";

const KICK_AT = 680; // ms: boot meets ball
const HIT_AT = 1330; // ms: ball meets the screen
const END_AT = 2050;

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
    c: i % 3 === 0 ? club.colors.primary : i % 3 === 1 ? "#2a3a31" : "#1c2922",
  })), [club.colors.primary]);
  if (still) return null;

  // Shorts in the second colour unless it is too close to the shirt; socks in the shirt colour.
  const shorts = colourDistance(club.colors.secondary, shirt) > 90 ? club.colors.secondary : inkOn(shirt);
  const skin = "#141c18";

  return (
    <div className="kick fixed inset-0 z-[60] overflow-hidden bg-[#050a07] cursor-pointer" onClick={() => done.current()} role="presentation">
      <svg className="kick-stage absolute inset-0 h-full w-full" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <radialGradient id="kick-flood" cx="0.5" cy="0" r="0.7">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.28" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="kick-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#03070a" />
            <stop offset="1" stopColor="#0e1a14" />
          </linearGradient>
        </defs>
        <rect width="800" height="450" fill="url(#kick-sky)" />
        {/* the stand and its crowd */}
        <path d="M0 110 L800 110 L800 300 L0 300 Z" fill="#0a120e" />
        {crowd.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={d.c} opacity="0.8" />)}
        <ellipse cx="120" cy="40" rx="260" ry="150" fill="url(#kick-flood)" />
        <ellipse cx="680" cy="40" rx="260" ry="150" fill="url(#kick-flood)" />
        {/* the pitch, mown in stripes */}
        <rect y="300" width="800" height="150" fill="#1f6b3f" />
        {Array.from({ length: 8 }, (_, i) => <rect key={i} x={i * 100} y="300" width="50" height="150" fill="#23774a" />)}
        <rect y="300" width="800" height="3" fill="rgba(238,243,236,0.5)" />

        {/* the player, side on, facing the ball */}
        <g className="kick-runner">
          <ellipse cx="345" cy="380" rx="48" ry="7" fill="rgba(0,0,0,0.35)" />
          {/* back arm */}
          <g className="kick-arm-back" style={{ transformOrigin: "338px 204px" }}>
            <path d="M338 204 L322 238 L318 266" stroke={skin} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M338 204 L328 224" stroke={shirt} strokeWidth="14" strokeLinecap="round" />
          </g>
          {/* standing leg */}
          <path d="M334 272 L338 322 L342 370" stroke={skin} strokeWidth="15" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M339 340 L342 370" stroke={shirt} strokeWidth="15" strokeLinecap="round" />
          <ellipse cx="350" cy="375" rx="14" ry="6" fill="#0b0f0d" />
          {/* kicking leg: thigh swings about the hip, the shin about the knee */}
          <g className="kick-leg" style={{ transformOrigin: "330px 272px" }}>
            <path d="M330 272 L330 322" stroke={skin} strokeWidth="16" strokeLinecap="round" />
            <g className="kick-shin" style={{ transformOrigin: "330px 322px" }}>
              <path d="M330 322 L330 368" stroke={skin} strokeWidth="13" strokeLinecap="round" />
              <path d="M330 340 L330 368" stroke={shirt} strokeWidth="14" strokeLinecap="round" />
              <ellipse cx="338" cy="372" rx="14" ry="6" fill="#0b0f0d" />
            </g>
          </g>
          {/* shorts, shirt, head */}
          <path d="M314 262 L350 262 L352 292 L334 292 L330 282 L322 294 L310 290 Z" fill={shorts} />
          <path d="M314 266 L348 266 L358 206 Q342 192 324 202 Z" fill={shirt} />
          <circle cx="345" cy="180" r="17" fill={skin} />
          <path d="M329 176 Q330 158 347 160 Q362 162 361 176 Q352 168 340 170 Q333 171 329 176 Z" fill="#0a0f0c" />
          {/* front arm */}
          <g className="kick-arm-front" style={{ transformOrigin: "346px 206px" }}>
            <path d="M346 206 L372 226 L392 222" stroke={skin} strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M346 206 L360 217" stroke={shirt} strokeWidth="14" strokeLinecap="round" />
          </g>
        </g>

        {/* the ball: struck, it flies at the screen */}
        <g className="kick-ball" style={{ transformOrigin: "392px 362px" }}>
          <g className="kick-spin" style={{ transformOrigin: "392px 362px" }}>
            <circle cx="392" cy="362" r="11" fill="#f4f4f2" stroke="#1b1b1b" strokeWidth="1.2" />
            <path d="M392 357 L396.8 360.5 L395 366 L389 366 L387.2 360.5 Z" fill="#1b1b1b" />
            <path d="M392 351 L392 357 M396.8 360.5 L402.4 358.6 M395 366 L398.5 371 M389 366 L385.5 371 M387.2 360.5 L381.6 358.6" stroke="#1b1b1b" strokeWidth="1" />
          </g>
        </g>
      </svg>
      <div className="kick-flash absolute inset-0 bg-white" aria-hidden="true" />
      <div className="kick-wipe absolute inset-0" style={{ background: club.colors.primary }} aria-hidden="true" />
      <button className="btn absolute top-4 right-4 text-sm" onClick={(e) => { e.stopPropagation(); done.current(); }}>Skip</button>
    </div>
  );
}
