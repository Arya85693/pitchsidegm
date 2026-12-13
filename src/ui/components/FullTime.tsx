/**
 * Full time: the referee's whistle over the pitch, the final score, then the match report on
 * its own (LiveMatch saves the match while this plays).
 */
import type { Club } from "../../engine/types";
import { ClubBadge } from "./bits";

export function FullTime({ home, away, homeGoals, awayGoals }: { home: Club; away: Club; homeGoals: number; awayGoals: number }) {
  return (
    <div className="fulltime fixed inset-0 z-50 flex flex-col items-center justify-center bg-bg/85 backdrop-blur-sm" role="status" aria-live="polite">
      <svg className="fulltime-whistle w-56 h-40" viewBox="0 0 200 140" aria-hidden="true">
        <defs>
          <linearGradient id="ft-chrome" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f6f8fa" />
            <stop offset="0.55" stopColor="#c3cad1" />
            <stop offset="1" stopColor="#838c96" />
          </linearGradient>
        </defs>
        {/* sound rings rising from the slot */}
        <g className="fulltime-rings" fill="none" stroke="var(--color-accent)" strokeWidth="4" strokeLinecap="round">
          <path d="M96 40 q11 -11 22 0" />
          <path d="M89 30 q18 -18 36 0" />
          <path d="M82 20 q25 -25 50 0" />
        </g>
        <g className="fulltime-body" stroke="#0b0d10" strokeWidth="3" strokeLinejoin="round">
          {/* lanyard ring */}
          <circle cx="20" cy="76" r="11" fill="none" stroke="var(--color-muted)" strokeWidth="4" />
          {/* the chamber and the mouthpiece, one piece */}
          <circle cx="138" cy="86" r="42" fill="url(#ft-chrome)" />
          <rect x="28" y="56" width="112" height="36" rx="12" fill="url(#ft-chrome)" />
          <circle cx="138" cy="86" r="40.5" fill="url(#ft-chrome)" stroke="none" />
          {/* the slot the air leaves by */}
          <rect x="96" y="52" width="24" height="9" rx="3" fill="#0b0d10" />
          {/* shine */}
          <path d="M40 64 H88" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.8" />
          <path d="M150 58 a30 30 0 0 1 18 20" fill="none" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
        </g>
      </svg>
      <p className="fulltime-word font-display text-5xl sm:text-7xl font-bold uppercase tracking-wider mt-2">Full time</p>
      <div className="fulltime-score mt-4 flex items-center gap-4 font-display text-2xl sm:text-3xl font-bold">
        <ClubBadge club={home} size={40} />
        <span className="hidden sm:inline">{home.shortName}</span>
        <span className="num text-4xl sm:text-5xl">{homeGoals}<span className="text-dim mx-2">-</span>{awayGoals}</span>
        <span className="hidden sm:inline">{away.shortName}</span>
        <ClubBadge club={away} size={40} />
      </div>
      <p className="label mt-6">Match report next</p>
    </div>
  );
}
