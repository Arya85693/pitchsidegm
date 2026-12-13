/**
 * The unveiling: the contract with its real terms (who, the club, the fee or loan, the wage, how
 * long, the board's target), signed by both sides and sealed; then the presentation, two
 * backlit figures in front of the club's crest wall, a handshake for a manager, the shirt held
 * up for a player, cameras flashing, applause, and the name in a broadcast lower third.
 * About 9 seconds; Skip ends it. While a new save is still being made, "Agreeing terms" waits
 * first. With reduced motion everything shows still.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRng, hashSeed, next } from "../../engine/rng";
import { addDays, formatDay } from "../../engine/calendar";
import { userManager } from "../../engine/managers";
import type { Club, Position } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { money } from "../lib/format";
import { applause } from "../lib/sound";
import { clubAccent, clubBand, inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

export interface Unveil {
  kind: "manager" | "player";
  name: string;
  /** The line under the name: "Head coach · until June 2029", "Signed from Leverkusen · €40M". */
  role: string;
  shirt?: number | null;
  /** The contract: its heading, the opening sentence, and its terms (label, value). */
  title: string;
  intro: string;
  terms: [string, string][];
  date: string;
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

const POSITION_NAME: Record<Position, string> = {
  GK: "Goalkeeper", RB: "Right-back", CB: "Centre-back", LB: "Left-back", RWB: "Right wing-back", LWB: "Left wing-back",
  DM: "Defensive midfielder", CM: "Central midfielder", AM: "Attacking midfielder", RM: "Right midfielder", LM: "Left midfielder",
  RW: "Right winger", LW: "Left winger", ST: "Striker",
};

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
const monthYear = (iso: string) => formatDay(iso).replace(/^\d+ /, "");

/** The user's own unveiling at his club, with his contract. */
export function managerUnveil(world: GameWorld): Unveil {
  const club = world.clubs[world.meta.userClubId];
  const m = userManager(world);
  const name = m?.name ?? "You";
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const until = m?.contract?.until;
  const terms: [string, string][] = [["Position", "Head coach"]];
  if (until) terms.push(["Term", `${formatDay(world.meta.date)} to ${formatDay(until)}`]);
  if (m?.contract?.wage) terms.push(["Salary", `${money(m.contract.wage)} a year`]);
  if (club.board?.expected) terms.push(["Board objective", `${ordinal(club.board.expected)} place${league ? ` · ${league.name}` : ""}`]);
  return {
    kind: "manager",
    name,
    role: `Head coach${until ? ` · until ${monthYear(until)}` : ""}`,
    title: "Contract of employment",
    intro: `${club.name} appoints ${name} as head coach of the first team.`,
    terms,
    date: world.meta.date,
  };
}

/** Players who joined the user's club in the last week, to unveil, each with his contract. */
export function recentSignings(world: GameWorld): { key: string; who: Unveil }[] {
  const clubId = world.meta.userClubId;
  const club = world.clubs[clubId];
  const since = addDays(world.meta.date, -7);
  return (world.transfers ?? [])
    .filter((t) => t.toClubId === clubId && t.kind !== "release" && t.date >= since)
    .map((t) => {
      const p = world.players[t.playerId];
      const name = p?.name ?? "New signing";
      const from = t.fromClubId ? world.clubs[t.fromClubId]?.name : null;
      const fromShort = t.fromClubId ? world.clubs[t.fromClubId]?.shortName : null;
      const pos = p?.positions?.[0];
      const terms: [string, string][] = [];
      if (pos) terms.push(["Position", POSITION_NAME[pos]]);
      let title = "Transfer agreement";
      let intro = `${name} joins ${club.name} from ${from ?? "abroad"}.`;
      let role = `Signed from ${fromShort ?? "abroad"}${t.fee > 0 ? ` · ${money(t.fee)}` : ""}`;
      if (t.kind === "loan") {
        title = "Loan agreement";
        intro = `${from ?? "His club"} loans ${name} to ${club.name}.`;
        role = `On loan from ${fromShort ?? "abroad"}`;
        if (p?.loan?.until) terms.push(["Loan until", formatDay(p.loan.until)]);
        if (t.fee > 0) terms.push(["Loan fee", money(t.fee)]);
        terms.push(["Wages", `${money(t.wage)} a week${p?.loan ? ` (${Math.round(p.loan.wageShare * 100)}% of his wage)` : ""}`]);
        const buy = p?.loan?.buy;
        if (buy) terms.push([buy.obligation ? "Obligation to buy" : "Option to buy", money(buy.fee)]);
      } else {
        if (t.kind === "free") {
          title = "Player contract";
          intro = `${name} joins ${club.name} on a free transfer.`;
          role = fromShort ? `Signed on a free from ${fromShort}` : "Signed on a free";
          terms.push(["Transfer fee", "None (free transfer)"]);
        } else {
          const extra = t.terms ? [t.terms.addOn > 0 ? `+ ${money(t.terms.addOn)} in add-ons` : "", t.terms.instalments > 1 ? `in ${t.terms.instalments} instalments` : ""].filter(Boolean).join(", ") : "";
          terms.push(["Transfer fee", t.fee > 0 ? `${money(t.fee)}${extra ? ` ${extra}` : ""}` : "Undisclosed"]);
          if (t.terms?.sellOn) terms.push(["Sell-on clause", `${Math.round(t.terms.sellOn * 100)}% to ${fromShort ?? "his old club"}`]);
        }
        terms.push(["Wages", `${money(p?.contract.wage ?? t.wage)} a week`]);
        if (p?.contract.expires) terms.push(["Contract", `Until 30 June ${p.contract.expires}`]);
        if (p?.contract.releaseClause) terms.push(["Release clause", money(p.contract.releaseClause)]);
      }
      const who: Unveil = { kind: "player", name, role, shirt: p?.shirtNumber ?? null, title, intro, terms, date: t.date };
      return { key: `${world.meta.id}|${t.playerId}|${t.date}`, who };
    });
}

/** A new save, or one from before unveilings: its club and the signings so far count as seen. */
export function primeUnveilings(world: GameWorld): void {
  setUnveiledClub(world.meta.id, world.meta.userClubId);
  markSigningUnveiled(recentSignings(world).map((s) => s.key));
}

/** The contract, then the presentation, then done (ms). */
const PRESS_AT = 4900;
const END_AT = 9600;
/** When each part of the contract appears (ms). */
const LINE_AT = 450;
const LINE_GAP = 130;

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

/** `who` null: terms are still being agreed (a new save being made); the scene waits. */
export function Unveiling({ club, who, onDone }: { club: Club; who: Unveil | null; onDone: () => void }) {
  const still = useMemo(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const [scene, setScene] = useState<"contract" | "press">(still ? "press" : "contract");
  const [finished, setFinished] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const ready = !!who;

  useEffect(() => {
    if (!ready) return;
    const timers = [
      window.setTimeout(() => { setScene("press"); applause(4.5, 2); }, still ? 0 : PRESS_AT),
      window.setTimeout(() => setFinished(true), still ? 3000 : END_AT),
    ];
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [ready, still]);
  useEffect(() => {
    if (finished) done.current();
  }, [finished]);

  const accent = clubAccent(club.colors);
  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-[#050608] text-white" role="dialog" aria-label={who ? `${who.name} unveiled at ${club.name}` : `Agreeing terms with ${club.name}`}>
      {!who ? <Agreeing club={club} accent={accent} />
        : scene === "contract" ? <Contract club={club} who={who} accent={accent} />
        : <Presentation club={club} who={who} accent={accent} still={still} />}
      {who && <button className="absolute top-4 right-4 rounded-full border border-white/20 bg-black/30 px-4 py-1.5 text-sm text-white/80 backdrop-blur hover:text-white" onClick={() => setFinished(true)}>Skip</button>}
    </div>
  );
}

/** The club's colour in the dark, the crest breathing, a thin bar running. */
function Agreeing({ club, accent }: { club: Club; accent: string }) {
  return (
    <div className="unveil-press absolute inset-0 grid place-items-center" style={{ background: `radial-gradient(ellipse at 50% 45%, ${rgba(club.colors.primary, 0.32)}, transparent 65%)` }}>
      <div className="flex flex-col items-center text-center">
        <div className="relative grid place-items-center">
          <span className="unveil-glow absolute h-40 w-40 rounded-full" style={{ background: `radial-gradient(circle, ${rgba(accent, 0.35)}, transparent 70%)` }} aria-hidden="true" />
          <ClubBadge club={club} size={84} />
        </div>
        <p className="mt-8 font-display text-xs uppercase tracking-[0.4em] text-white/50">Agreeing terms</p>
        <p className="mt-2 font-display text-3xl font-bold uppercase tracking-wide">{club.name}</p>
        <div className="mt-6 h-px w-48 overflow-hidden bg-white/10" aria-hidden="true">
          <div className="unveil-bar h-full w-1/3" style={{ background: accent }} />
        </div>
      </div>
    </div>
  );
}

function Contract({ club, who, accent }: { club: Club; who: Unveil; accent: string }) {
  const theirs = useMemo(() => signaturePath(who.name), [who.name]);
  const ours = useMemo(() => signaturePath(`${club.name} director`), [club.name]);
  const signAt = LINE_AT + (who.terms.length + 2) * LINE_GAP + 250;
  const line = (i: number) => ({ animationDelay: `${LINE_AT + i * LINE_GAP}ms` });
  const ring = isLight(club.colors.primary) ? accent : club.colors.primary;
  return (
    <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse at 50% 35%, ${rgba(club.colors.primary, 0.3)}, transparent 70%)` }}>
      <div className="unveil-out absolute inset-0 grid place-items-center p-4" style={{ animationDelay: `${PRESS_AT - 450}ms` }}>
        <article className="unveil-rise relative w-[min(94vw,580px)] overflow-hidden rounded-lg bg-[#fbfaf7] text-[#1c1d21] shadow-[0_30px_80px_rgba(0,0,0,0.6)]">
          <div className="h-1" style={{ background: clubBand(club.colors) }} />
          <div className="px-7 pb-7 pt-5 sm:px-9">
            <header className="flex items-center gap-3 border-b border-black/10 pb-4">
              <ClubBadge club={club} size={40} />
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg font-bold uppercase leading-tight truncate">{club.name}</p>
                <p className="text-[11px] uppercase tracking-[0.18em] text-black/45">{who.title}</p>
              </div>
              <p className="text-xs text-black/45 whitespace-nowrap">{formatDay(who.date)}</p>
            </header>
            <p className="unveil-line mt-4 text-[15px] leading-snug" style={line(0)}>{who.intro}</p>
            <dl className="mt-4 divide-y divide-black/[0.07] text-sm">
              <div className="unveil-line flex justify-between gap-6 py-1.5" style={line(1)}>
                <dt className="text-black/50">{who.kind === "manager" ? "Manager" : "Player"}</dt>
                <dd className="font-semibold text-right">{who.name}</dd>
              </div>
              {who.terms.map(([k, v], i) => (
                <div key={k} className="unveil-line flex justify-between gap-6 py-1.5" style={line(i + 2)}>
                  <dt className="text-black/50 whitespace-nowrap">{k}</dt>
                  <dd className="font-semibold text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="relative mt-5 grid grid-cols-2 gap-10">
              <Signature path={ours} at={signAt + 950} who={`For ${club.name}`} />
              <Signature path={theirs} at={signAt} who={who.name} />
              <div className="unveil-seal absolute left-1/2 top-1 -ml-7 grid h-14 w-14 place-items-center rounded-full border-2 bg-white"
                style={{ borderColor: rgba(ring, 0.75), animationDelay: `${signAt + 1900}ms` }} aria-hidden="true">
                <ClubBadge club={club} size={30} />
              </div>
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

const isLight = (c: string) => inkOn(c) === "#111111";

function Signature({ path, at, who }: { path: string; at: number; who: string }) {
  return (
    <div className="min-w-0">
      <svg className="h-14 w-full" viewBox="0 0 300 90" preserveAspectRatio="xMinYMid meet" aria-hidden="true">
        <path className="unveil-sign" d={path} pathLength={1} fill="none" stroke="#1b2a5c" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: `${at}ms` }} />
      </svg>
      <div className="border-t border-black/25 pt-1 text-[11px] uppercase tracking-wider text-black/45 truncate">{who}</div>
    </div>
  );
}

function Presentation({ club, who, accent, still }: { club: Club; who: Unveil; accent: string; still: boolean }) {
  const wall = useMemo(() => Array.from({ length: 80 }, (_, i) => i), []);
  return (
    <div className="unveil-press absolute inset-0">
      {/* The crest wall, out of focus behind them, the camera easing in. */}
      <div className="unveil-kb absolute -inset-8">
        <div className="absolute inset-0 grid grid-cols-7 sm:grid-cols-10 auto-rows-[96px] place-items-center"
          style={{ background: `linear-gradient(180deg, ${rgba(club.colors.primary, 0.55)}, ${rgba(club.colors.primary, 0.25)})`, filter: "blur(3px) brightness(0.6)" }} aria-hidden="true">
          {wall.map((i) => ((i + Math.floor(i / 10)) % 2 === 0
            ? <span key={i} className="opacity-80"><ClubBadge club={club} size={46} /></span>
            : <span key={i} className="font-display font-bold uppercase tracking-widest text-xs opacity-60 truncate max-w-full px-1" style={{ color: inkOn(club.colors.primary) }}>{club.shortName}</span>))}
        </div>
        <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse 60% 55% at 50% 38%, ${rgba(accent, 0.22)}, transparent 70%), radial-gradient(ellipse at 50% 50%, transparent 35%, rgba(0,0,0,0.75) 100%)` }} aria-hidden="true" />
      </div>
      {!still && Array.from({ length: 9 }, (_, i) => (
        <span key={i} className="unveil-flash" style={{ left: `${6 + ((i * 41) % 88)}%`, top: `${10 + ((i * 57) % 55)}%`, animationDelay: `${250 + i * 520}ms` }} aria-hidden="true" />
      ))}
      <div className="absolute left-1/2 bottom-0 h-[78%] max-h-[660px] aspect-[4/3] -translate-x-1/2">
        <svg className="unveil-figures h-full w-full" viewBox="0 0 400 300" aria-hidden="true"
          style={{ filter: `drop-shadow(0 0 1.2px ${rgba(accent, 0.95)}) drop-shadow(0 0 14px ${rgba(accent, 0.4)})` }}>
          {who.kind === "manager" ? <Handshake accent={accent} /> : <ShirtHeld club={club} name={who.name} shirt={who.shirt ?? null} />}
        </svg>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[30%] bg-gradient-to-t from-black via-black/70 to-transparent" aria-hidden="true" />
      {/* The lower third. */}
      <div className="absolute left-[6%] right-[6%] bottom-[8%] max-w-[720px]">
        <div className="unveil-line flex items-center gap-3" style={{ animationDelay: "350ms" }}>
          <ClubBadge club={club} size={30} />
          <span className="font-display text-xs font-semibold uppercase tracking-[0.35em]" style={{ color: accent }}>Official · {club.name}</span>
        </div>
        <p className="unveil-wipe mt-2 font-display text-5xl sm:text-7xl font-bold uppercase leading-[0.9] tracking-tight" style={{ animationDelay: "550ms" }}>{who.name}</p>
        <div className="unveil-rule mt-3 h-[3px] w-full max-w-[420px]" style={{ background: `linear-gradient(90deg, ${accent}, ${rgba(accent, 0)})`, animationDelay: "800ms" }} />
        <p className="unveil-line mt-3 text-base sm:text-lg text-white/75" style={{ animationDelay: "1100ms" }}>
          {who.shirt != null && <span className="font-display font-bold text-white mr-2">#{who.shirt}</span>}{who.role}
        </p>
      </div>
    </div>
  );
}

const INK = "#060709";

/** A figure from the waist up against the light: shoulders, neck, head and hair; shirt and tie just catching it. */
function Figure({ x, tie, hair = true }: { x: number; tie?: string; hair?: boolean }) {
  return (
    <g transform={`translate(${x} 0)`} fill={INK}>
      <path d="M-70 300 L-68 220 C-68 196 -62 182 -46 174 L-20 162 C-15 159 -13 154 -13 148 L13 148 C13 154 15 159 20 162 L46 174 C62 182 68 196 68 220 L70 300 Z" />
      <path d="M-13 152 L-13 120 L13 120 L13 152 Z" />
      <ellipse cx="0" cy="102" rx="21" ry="25" />
      <path d="M-19 110 Q-16 130 0 134 Q16 130 19 110 Z" />
      <ellipse cx="-21" cy="105" rx="3.5" ry="6.5" />
      <ellipse cx="21" cy="105" rx="3.5" ry="6.5" />
      {hair && <path d="M-23 102 C-25 79 -12 71 2 72 C16 72 26 81 23 102 C21 90 14 85 0 86 C-12 86 -20 90 -23 102 Z" />}
      {tie && <>
        <path d="M-13 156 L0 190 L13 156 Z" fill="rgba(255,255,255,0.09)" />
        <path d="M-3 160 L3 160 L5 192 L0 199 L-5 192 Z" fill={tie} opacity="0.4" />
        <path d="M-18 161 L-3 204 M18 161 L3 204" stroke="rgba(255,255,255,0.06)" strokeWidth="2" />
      </>}
    </g>
  );
}

function Handshake({ accent }: { accent: string }) {
  return (
    <g>
      <Figure x={118} tie={accent} />
      <Figure x={282} tie="#6b7280" hair={false} />
      <g className="unveil-shake">
        <path d="M178 192 C186 216 189 236 197 242" stroke={INK} strokeWidth="20" strokeLinecap="round" fill="none" />
        <path d="M222 192 C214 216 211 236 203 242" stroke={INK} strokeWidth="20" strokeLinecap="round" fill="none" />
        <ellipse cx="200" cy="242" rx="13" ry="9" fill={INK} />
      </g>
    </g>
  );
}

function ShirtHeld({ club, name, shirt }: { club: Club; name: string; shirt: number | null }) {
  const ink = inkOn(club.colors.primary);
  const surname = name.split(" ").slice(-1)[0]?.toUpperCase() ?? "";
  return (
    <g>
      <Figure x={100} />
      <Figure x={300} tie="#6b7280" />
      <path d="M146 196 C148 168 150 150 156 134" stroke={INK} strokeWidth="22" strokeLinecap="round" fill="none" />
      <path d="M254 196 C252 168 250 150 244 134" stroke={INK} strokeWidth="22" strokeLinecap="round" fill="none" />
      <defs>
        <linearGradient id="unveil-shirt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={club.colors.primary} />
          <stop offset="1" stopColor={club.colors.primary} stopOpacity="0.75" />
        </linearGradient>
      </defs>
      <path d="M154 130 L175 120 Q200 129 225 120 L246 130 L258 160 L240 166 L238 238 L162 238 L160 166 L142 160 Z"
        fill="url(#unveil-shirt)" stroke={club.colors.secondary} strokeWidth="2" />
      <text x="200" y="160" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="15" letterSpacing="1" fill={ink}>{surname.slice(0, 12)}</text>
      {shirt != null && <text x="200" y="214" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="48" fill={ink}>{shirt}</text>}
    </g>
  );
}
