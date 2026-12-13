/**
 * The unveiling: the contract with its real terms (who, the club, the fee or loan, the wage, how
 * long, the board's target), signed by both sides and sealed. About 5 seconds; Skip ends it.
 * While a new save is still being made, "Agreeing terms" waits first. With reduced motion the
 * contract shows still.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createRng, hashSeed, next } from "../../engine/rng";
import { addDays, formatDay } from "../../engine/calendar";
import { userManager } from "../../engine/managers";
import type { Club, Position } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { money } from "../lib/format";
import { clubAccent, clubBand, inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

export interface Unveil {
  kind: "manager" | "player";
  name: string;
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
      if (t.kind === "loan") {
        title = "Loan agreement";
        intro = `${from ?? "His club"} loans ${name} to ${club.name}.`;
        if (p?.loan?.until) terms.push(["Loan until", formatDay(p.loan.until)]);
        if (t.fee > 0) terms.push(["Loan fee", money(t.fee)]);
        terms.push(["Wages", `${money(t.wage)} a week${p?.loan ? ` (${Math.round(p.loan.wageShare * 100)}% of his wage)` : ""}`]);
        const buy = p?.loan?.buy;
        if (buy) terms.push([buy.obligation ? "Obligation to buy" : "Option to buy", money(buy.fee)]);
      } else {
        if (t.kind === "free") {
          title = "Player contract";
          intro = `${name} joins ${club.name} on a free transfer.`;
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
      const who: Unveil = { kind: "player", name, title, intro, terms, date: t.date };
      return { key: `${world.meta.id}|${t.playerId}|${t.date}`, who };
    });
}

/** A new save, or one from before unveilings: its club and the signings so far count as seen. */
export function primeUnveilings(world: GameWorld): void {
  setUnveiledClub(world.meta.id, world.meta.userClubId);
  markSigningUnveiled(recentSignings(world).map((s) => s.key));
}

/** The contract fades out, then it's done (ms). */
const OUT_AT = 4900;
const END_AT = 5350;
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
  const [finished, setFinished] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const ready = !!who;

  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setFinished(true), still ? 4000 : END_AT);
    return () => window.clearTimeout(timer);
  }, [ready, still]);
  useEffect(() => {
    if (finished) done.current();
  }, [finished]);

  const accent = clubAccent(club.colors);
  return (
    <div className="fixed inset-0 z-[60] overflow-hidden bg-[#050608] text-white" role="dialog" aria-label={who ? `${who.name} unveiled at ${club.name}` : `Agreeing terms with ${club.name}`}>
      {!who ? <Agreeing club={club} accent={accent} /> : <Contract club={club} who={who} accent={accent} />}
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
      <div className="unveil-out absolute inset-0 grid place-items-center p-4" style={{ animationDelay: `${OUT_AT}ms` }}>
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
