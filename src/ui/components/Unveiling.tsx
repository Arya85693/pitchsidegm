/**
 * The unveiling: a contract signed (the signature inks itself in, the club's stamp lands), then
 * the press conference in front of a wall of the club's crest, cameras flashing, applause. A
 * new manager shakes hands with a club executive; a new player and the executive hold up his
 * shirt. The figures are backlit silhouettes against the wall, no one's likeness.
 * About 7.5 seconds; Skip ends it. With reduced motion, the press conference shows still.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRng, hashSeed, next } from "../../engine/rng";
import { addDays } from "../../engine/calendar";
import type { Club } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { money } from "../lib/format";
import { applause } from "../lib/sound";
import { clubBand, inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

export interface Unveil {
  kind: "manager" | "player";
  name: string;
  /** The line under the name: "Head coach", "Signed from Leverkusen · €40M", "On loan from Chelsea". */
  role: string;
  shirt?: number | null;
}

const CLUB_KEY = "pgm-unveiled-club";
const SIGNED_KEY = "pgm-unveiled";

function readJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
}

/** The club the user was last unveiled at, per save. */
export function unveiledClub(saveId: string): string | null {
  return readJson<Record<string, string>>(CLUB_KEY, {})[saveId] ?? null;
}

export function setUnveiledClub(saveId: string, clubId: string): void {
  try {
    localStorage.setItem(CLUB_KEY, JSON.stringify({ ...readJson<Record<string, string>>(CLUB_KEY, {}), [saveId]: clubId }));
  } catch {
    /* private mode */
  }
}

/** Signings already unveiled, as "save|player|date". */
export function signingUnveiled(key: string): boolean {
  return readJson<string[]>(SIGNED_KEY, []).includes(key);
}

export function markSigningUnveiled(keys: string[]): void {
  try {
    localStorage.setItem(SIGNED_KEY, JSON.stringify([...readJson<string[]>(SIGNED_KEY, []), ...keys].slice(-300)));
  } catch {
    /* private mode */
  }
}

/** Players who joined the user's club in the last week, to unveil. */
export function recentSignings(world: GameWorld): { key: string; who: Unveil }[] {
  const clubId = world.meta.userClubId;
  const since = addDays(world.meta.date, -7);
  return (world.transfers ?? [])
    .filter((t) => t.toClubId === clubId && t.kind !== "release" && t.date >= since)
    .map((t) => {
      const p = world.players[t.playerId];
      const from = t.fromClubId ? world.clubs[t.fromClubId]?.shortName : null;
      const role = t.kind === "loan" ? `On loan from ${from ?? "abroad"}`
        : t.kind === "free" ? (from ? `Signed on a free from ${from}` : "Signed on a free")
        : `Signed from ${from ?? "abroad"}${t.fee > 0 ? ` · ${money(t.fee)}` : ""}`;
      return { key: `${world.meta.id}|${t.playerId}|${t.date}`, who: { kind: "player" as const, name: p?.name ?? "New signing", role, shirt: p?.shirtNumber ?? null } };
    });
}

/** A new save, or one from before unveilings: its club and the signings so far count as seen. */
export function primeUnveilings(world: GameWorld): void {
  setUnveiledClub(world.meta.id, world.meta.userClubId);
  markSigningUnveiled(recentSignings(world).map((s) => s.key));
}

/** Contract scene, then the press conference, then done (ms). */
const PRESS_AT = 2700;
const END_AT = 7800;

/** A signature: a capital loop, letters as loops and waves, an underline. Same name, same signature. */
export function signaturePath(name: string): string {
  const rng = createRng(hashSeed("signature", name));
  const r = () => next(rng);
  const letters = Math.max(6, Math.min(13, name.replace(/[^\p{L}]/gu, "").length));
  let d = "M24 62 c 4 -34 26 -40 22 -8 s -20 26 -8 14";
  let width = 30;
  for (let i = 0; i < letters; i++) {
    const w = 9 + r() * 9;
    const h = 10 + r() * 20;
    d += r() < 0.4
      ? ` c ${(w * 0.2).toFixed(1)} ${(-h).toFixed(1)} ${(w * 0.9).toFixed(1)} ${(-h).toFixed(1)} ${(w * 0.55).toFixed(1)} 0 s ${(w * 0.2).toFixed(1)} 6 ${(w * 0.45).toFixed(1)} 0`
      : ` q ${(w / 2).toFixed(1)} ${(-h * 0.7).toFixed(1)} ${w.toFixed(1)} 0`;
    width += w;
  }
  d += ` m ${(-width * 0.9).toFixed(1)} 16 q ${(width * 0.45).toFixed(1)} 10 ${(width * 0.95).toFixed(1)} -8`;
  return d;
}

export function Unveiling({ club, who, onDone, holdText }: { club: Club; who: Unveil; onDone: () => void; holdText?: string }) {
  const still = useMemo(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const [scene, setScene] = useState<"contract" | "press">(still ? "press" : "contract");
  const [finished, setFinished] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const timers = [
      window.setTimeout(() => { setScene("press"); applause(4.5, 2); }, still ? 0 : PRESS_AT),
      window.setTimeout(() => setFinished(true), still ? 2500 : END_AT),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [still]);
  useEffect(() => {
    if (finished) done.current();
  }, [finished]);

  const wall = rgba(club.colors.primary, 0.9);
  return (
    <div className="unveil fixed inset-0 z-[60] overflow-hidden bg-[#07100b]" role="dialog" aria-label={`${who.name} unveiled at ${club.name}`}>
      {scene === "contract" ? <Contract club={club} who={who} /> : (
        <div className="unveil-press absolute inset-0">
          {/* The press wall: the crest and the club's name, over and over. */}
          <div className="absolute inset-0 grid grid-cols-6 sm:grid-cols-8 auto-rows-[90px] place-items-center opacity-90"
            style={{ background: `radial-gradient(ellipse at 50% 40%, ${wall}, #050a07 85%)` }} aria-hidden="true">
            {Array.from({ length: 64 }, (_, i) => ((i + Math.floor(i / 8)) % 2 === 0
              ? <span key={i} className="opacity-70"><ClubBadge club={club} size={44} /></span>
              : <span key={i} className="font-display font-bold uppercase tracking-widest text-xs opacity-60 truncate max-w-full px-1" style={{ color: inkOn(club.colors.primary) }}>{club.shortName}</span>))}
          </div>
          {/* camera flashes */}
          {!still && Array.from({ length: 10 }, (_, i) => (
            <span key={i} className="unveil-flash" style={{ left: `${8 + ((i * 37) % 84)}%`, top: `${12 + ((i * 53) % 50)}%`, animationDelay: `${300 + i * 430}ms` }} aria-hidden="true" />
          ))}
          {/* the stage, and the two of them */}
          <div className="absolute inset-x-0 bottom-0 h-[38%] bg-gradient-to-t from-black via-black/80 to-transparent" aria-hidden="true" />
          <svg className="absolute left-1/2 bottom-0 h-[72%] max-h-[620px] -translate-x-1/2" viewBox="0 0 400 300" aria-hidden="true">
            {who.kind === "manager" ? <Handshake club={club} /> : <ShirtHeld club={club} name={who.name} shirt={who.shirt ?? null} />}
          </svg>
          {/* lower third */}
          <div className="absolute left-1/2 bottom-[7%] w-[min(92vw,640px)] -translate-x-1/2">
          <div className="unveil-caption card overflow-hidden">
            <div className="h-1.5" style={{ background: clubBand(club.colors) }} />
            <div className="flex items-center gap-4 px-5 py-3">
              <ClubBadge club={club} size={48} />
              <div className="min-w-0">
                <p className="font-display text-3xl font-bold leading-none truncate">{who.name}</p>
                <p className="text-muted mt-1 truncate">{who.role} · {club.name}</p>
              </div>
            </div>
          </div>
          </div>
        </div>
      )}
      {holdText && finished && <p className="absolute top-6 left-1/2 -translate-x-1/2 label">{holdText}</p>}
      <button className="btn absolute top-4 right-4 text-sm" onClick={() => setFinished(true)}>Skip</button>
    </div>
  );
}

function Contract({ club, who }: { club: Club; who: Unveil }) {
  const sig = useMemo(() => signaturePath(who.name), [who.name]);
  return (
    <div className="absolute inset-0 flex items-center justify-center" style={{ background: "radial-gradient(ellipse at 50% 60%, #3a2a1c, #120c07 75%)" }}>
      <div className="unveil-paper relative w-[min(88vw,520px)] rounded-sm bg-[#f6f1e6] px-8 pb-8 pt-6 text-[#2b2620] shadow-2xl">
        <div className="flex items-center justify-between">
          <ClubBadge club={club} size={46} />
          <span className="font-display text-xs uppercase tracking-[0.2em] text-[#6d6457]">{who.kind === "manager" ? "Contract of employment" : "Player registration"}</span>
        </div>
        <h2 className="font-display text-2xl font-bold uppercase mt-3">{club.name}</h2>
        <div className="mt-3 space-y-2" aria-hidden="true">
          {[92, 84, 96, 70, 88].map((w, i) => <div key={i} className="h-1.5 rounded bg-[#d8cfbf]" style={{ width: `${w}%` }} />)}
        </div>
        <p className="mt-4 text-sm"><span className="text-[#6d6457]">Name</span> <span className="font-semibold">{who.name}</span></p>
        <p className="text-sm"><span className="text-[#6d6457]">Role</span> <span className="font-semibold">{who.kind === "manager" ? "Head coach" : who.role}</span></p>
        <svg className="mt-3 h-20 w-full" viewBox="0 0 300 90" aria-hidden="true">
          <path className="unveil-sign" d={sig} pathLength={1} fill="none" stroke="#1d2f6b" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="10" y1="82" x2="290" y2="82" stroke="#8d8375" strokeWidth="1" />
        </svg>
        <p className="text-xs text-[#6d6457]">Signed</p>
        <div className="unveil-stamp absolute right-8 bottom-10 grid h-24 w-24 place-items-center rounded-full border-4"
          style={{ borderColor: club.colors.primary, color: club.colors.primary }} aria-hidden="true">
          <span className="font-display text-sm font-bold uppercase text-center leading-tight">{club.abbrev}<br />Official</span>
        </div>
      </div>
    </div>
  );
}

/** A figure from the waist up: head, suit or kit, collar and tie, seen against the light. */
function Figure({ x, flip, body, tie, bald }: { x: number; flip?: boolean; body: string; tie?: string; bald?: boolean }) {
  return (
    <g transform={`translate(${x} 0) scale(${flip ? -1 : 1} 1)`}>
      <path d="M-58 300 L-54 176 Q-50 144 0 136 Q50 144 54 176 L58 300 Z" fill={body} stroke="rgba(255,255,255,0.18)" strokeWidth="2" />
      <path d="M-14 138 L0 182 L14 138 Z" fill="#e9ecef" />
      {tie && <path d="M-4 142 L4 142 L7 186 L0 196 L-7 186 Z" fill={tie} />}
      <path d="M-14 138 L-6 170 M14 138 L6 170" stroke="rgba(0,0,0,0.5)" strokeWidth="3" />
      <rect x="-9" y="112" width="18" height="26" rx="6" fill="#141c18" />
      <ellipse cx="0" cy="88" rx="29" ry="34" fill="#141c18" stroke="rgba(255,255,255,0.22)" strokeWidth="2" />
      {!bald && <path d="M-29 84 Q-30 50 0 52 Q30 50 29 84 Q22 62 0 64 Q-22 62 -29 84 Z" fill="#0a0f0c" />}
    </g>
  );
}

function Handshake({ club }: { club: Club }) {
  const arm = "#151d19";
  return (
    <g>
      <Figure x={110} body="#1a2330" tie={club.colors.primary} />
      <Figure x={290} flip body="#3a3f45" tie="#7a1f2b" bald />
      {/* their arms meeting in the middle, shaking */}
      <g className="unveil-shake">
        <path d="M150 172 Q176 214 196 204" stroke="#1a2330" strokeWidth="26" strokeLinecap="round" fill="none" />
        <path d="M250 172 Q224 214 204 204" stroke="#3a3f45" strokeWidth="26" strokeLinecap="round" fill="none" />
        <ellipse cx="200" cy="203" rx="16" ry="12" fill={arm} stroke="rgba(255,255,255,0.25)" strokeWidth="2" />
      </g>
    </g>
  );
}

function ShirtHeld({ club, name, shirt }: { club: Club; name: string; shirt: number | null }) {
  const ink = inkOn(club.colors.primary);
  const surname = name.split(" ").slice(-1)[0]?.toUpperCase() ?? "";
  return (
    <g>
      <Figure x={95} body={club.colors.primary} />
      <Figure x={305} flip body="#3a3f45" tie="#7a1f2b" bald />
      <g className="unveil-shirt">
        {/* arms up to the shirt's shoulders */}
        <path d="M135 180 Q140 150 150 132" stroke={club.colors.primary} strokeWidth="22" strokeLinecap="round" fill="none" />
        <path d="M265 180 Q260 150 250 132" stroke="#3a3f45" strokeWidth="22" strokeLinecap="round" fill="none" />
        <path d="M150 128 L172 118 Q200 128 228 118 L250 128 L262 160 L242 166 L240 236 L160 236 L158 166 L138 160 Z"
          fill={club.colors.primary} stroke={club.colors.secondary} strokeWidth="3" />
        <text x="200" y="160" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="16" fill={ink}>{surname.slice(0, 12)}</text>
        {shirt != null && <text x="200" y="214" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="50" fill={ink}>{shirt}</text>}
      </g>
    </g>
  );
}
