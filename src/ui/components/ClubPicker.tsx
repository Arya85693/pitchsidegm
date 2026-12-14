/**
 * New game: picking a club. The country on top, the country's leagues below the club card (each
 * bar with its own arrows: the countries, then its top flight and second tier); in between a card
 * for the club in its colours (its arrows or the keyboard's left and right step through its
 * clubs), and beside it the club's file: the board's expectations, money, squad,
 * best players, kits and ground. The page (NewGame) takes the club's colours as you browse.
 */
import { useEffect, type CSSProperties, type ReactNode } from "react";
import type { Club, League, StartMode, TableRow } from "../../engine/types";
import type { ClubSummary } from "../../engine/world-index";
import { targetLine, targetWords, type Tone } from "../lib/board";
import { money, wage } from "../lib/format";
import { inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";
import { Flag } from "./Flag";
import { LeagueLogo } from "./LeagueLogo";

const COUNTRY: Record<string, string> = {
  ENG: "England", ESP: "Spain", GER: "Germany", ITA: "Italy", FRA: "France",
  NED: "Netherlands", POR: "Portugal", TUR: "Türkiye", BEL: "Belgium",
  SCO: "Scotland", AUT: "Austria", SUI: "Switzerland", GRE: "Greece", NOR: "Norway", CZE: "Czech Republic", DEN: "Denmark",
};

/** Stars from the best eleven's average: 84 and up is five, each three points less half a star. */
export function clubStars(strength: number): number {
  return Math.max(1, Math.min(5, 1 + Math.floor((strength - 60) / 3) / 2));
}

function moneyWords(club: Club): [string, Tone] {
  const f = club.finances;
  if (f.balance < 0) return ["In debt", "low"];
  if (f.balance > f.revenueBase * 0.15) return ["Healthy", "high"];
  return ["Tight", "mid"];
}

function academyWords(rating: number): [string, Tone] {
  return rating >= 75 ? ["Elite", "high"] : rating >= 60 ? ["Strong", "high"] : rating >= 45 ? ["Average", "mid"] : ["Modest", "low"];
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

export function ClubPicker(props: {
  leagues: League[];
  league: League;
  clubs: Club[];
  club: Club;
  summary: Map<string, ClubSummary>;
  table?: TableRow[];
  mode: StartMode;
  manager: string | null;
  onLeague: (id: string) => void;
  onClub: (id: string) => void;
}) {
  const { leagues, league, clubs, club, summary, table, mode, manager, onLeague, onClub } = props;
  // Countries in the order their leagues come; a country's leagues top flight first.
  const countries = [...new Set(leagues.map((l) => l.country))];
  const ni = Math.max(0, countries.indexOf(league.country));
  const inCountry = leagues.filter((l) => l.country === league.country).sort((a, b) => a.tier - b.tier);
  const li = Math.max(0, inCountry.findIndex((l) => l.id === league.id));
  const ci = Math.max(0, clubs.findIndex((c) => c.id === club.id));
  const stepCountry = (d: number) => {
    const country = countries[(ni + d + countries.length) % countries.length];
    const top = leagues.filter((l) => l.country === country).sort((a, b) => a.tier - b.tier)[0];
    if (top) onLeague(top.id);
  };
  const stepLeague = (d: number) => onLeague(inCountry[(li + d + inCountry.length) % inCountry.length].id);
  const stepClub = (d: number) => onClub(clubs[(ci + d + clubs.length) % clubs.length].id);

  // Left and right step through the clubs, unless you are typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (e.key === "ArrowLeft") stepClub(-1);
      if (e.key === "ArrowRight") stepClub(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const info = summary.get(club.id);
  const ink = inkOn(club.colors.primary);
  const stars = clubStars(info?.strength ?? 60);
  const row = table?.findIndex((r) => r.clubId === club.id) ?? -1;
  // The board's target in the save you would start (a start-of-season save fills squads first).
  const place = mode === "season-start" ? info?.targetStart ?? info?.target : info?.target;
  const target = place ? targetWords(place, league) : null;
  const academy = club.academy ? academyWords(club.academy.rating) : null;

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
      <div className="flex flex-col gap-3">
        {/* The country */}
        <div className="card flex items-center justify-between gap-2 px-2 py-2">
            <Arrow label="Previous country" onClick={() => stepCountry(-1)} dir={-1} />
            <div className="flex min-w-0 items-center justify-center gap-2.5">
              <Flag code={league.country} name={COUNTRY[league.country]} height={20} />
              <p className="font-display text-xl font-bold uppercase leading-tight truncate">{COUNTRY[league.country] ?? league.country}</p>
            </div>
            <Arrow label="Next country" onClick={() => stepCountry(1)} dir={1} />
        </div>

        {/* The club card, in its colours */}
        <div key={club.id} data-club={club.name} className="picker-card relative flex flex-1 flex-col justify-center overflow-hidden rounded-xl px-4 pb-5 pt-4 text-center shadow-lg"
          style={{
            color: ink,
            background: `repeating-linear-gradient(135deg, ${rgba(club.colors.secondary, 0.07)} 0 16px, transparent 16px 32px), linear-gradient(160deg, ${club.colors.primary}, ${rgba(club.colors.primary, 0.82)} 55%, #050608 160%)`,
          }}>
          <p className="font-display text-2xl font-bold uppercase leading-tight truncate px-6">{club.name}</p>
          <div className="mt-3 flex items-center justify-between">
            <Arrow label="Previous club" onClick={() => stepClub(-1)} dir={-1} onColour={ink} />
            <div className="grid h-40 w-40 place-items-center rounded-full" style={{ background: rgba(ink === "#FFFFFF" ? "#FFFFFF" : "#000000", 0.08) }}>
              <ClubBadge club={club} size={124} />
            </div>
            <Arrow label="Next club" onClick={() => stepClub(1)} dir={1} onColour={ink} />
          </div>
          <Stars value={stars} colour={ink} />
          <p className="mt-1 text-xs opacity-70">{ci + 1} of {clubs.length} · Strength {info?.strength ?? "–"}</p>
        </div>

        {/* The country's leagues */}
        <div className="card flex items-center justify-between gap-2 px-2 py-2">
          <Arrow label="Previous league" onClick={() => stepLeague(-1)} dir={-1} disabled={inCountry.length < 2} />
          <div className="flex min-w-0 items-center justify-center gap-2.5">
            <LeagueLogo id={league.source?.fotmobId} name={league.name} className="h-7 w-7 shrink-0" />
            <p className="font-display text-xl font-bold uppercase leading-tight truncate">{league.name}</p>
          </div>
          <Arrow label="Next league" onClick={() => stepLeague(1)} dir={1} disabled={inCountry.length < 2} />
        </div>
      </div>

      {/* The club's file */}
      <div key={`file-${club.id}`} className="picker-file card overflow-hidden self-start">
        <div className="grid gap-px bg-line md:grid-cols-[1.1fr_1fr]">
          <section className="bg-card p-5">
            <h3 className="font-display text-2xl font-bold uppercase text-accent leading-none">Board expectations</h3>
            <dl className="mt-4 grid gap-4">
              {target && <Expect label="League" value={targetLine(place!, league)} words={target} />}
              <Expect label="Finances" value={`${money(club.finances.balance)} in the bank`} words={moneyWords(club)} />
              {academy && <Expect label="Youth development" value={`Academy rated ${club.academy!.rating}`} words={academy} />}
              {league.europe.ucl.length > 0 && target && (
                <Expect label="Europe" value={place! <= Math.max(...league.europe.ucl) ? "Champions League football" : "A run in Europe if you qualify"}
                  words={place! <= Math.max(...league.europe.ucl) ? ["Expected", "high"] : ["A bonus", "low"]} />
              )}
            </dl>
          </section>
          <section className="bg-card p-5">
            <p className="label">{club.name}</p>
            <p className="mt-1 text-lg font-semibold leading-snug">{club.stadium ?? "Home ground"}{club.capacity ? <span className="text-muted font-normal"> · {club.capacity.toLocaleString("en-GB")}</span> : null}</p>
            <p className="mt-2 text-sm text-muted">
              {manager ? <>Managed by <span className="text-text">{manager}</span>. </> : null}
              {mode === "live" && row >= 0 && table
                ? <>Today <span className="text-text">{ordinal(row + 1)}</span> in the {league.name} with <span className="text-text num">{table[row].points}</span> points from {table[row].played} games.</>
                : <>Reputation <span className="text-text num">{club.reputation}</span> of 100.</>}
            </p>
            <div className="mt-4">
              <p className="label">Best players</p>
              <ul className="mt-2 grid gap-1.5">
                {(info?.best ?? []).map((p) => (
                  <li key={p.name} className="flex items-center gap-2 text-sm">
                    <span className="num w-8 rounded bg-accent-soft py-0.5 text-center font-bold text-accent">{p.ovr}</span>
                    <span className="w-9 text-xs text-muted">{p.pos}</span>
                    <span className="truncate">{p.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>
          <section className="bg-card p-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:col-span-2 md:grid-cols-6">
            <Fact label="Transfer budget" value={money(club.finances.transferBudget)} />
            <Fact label="Wage budget" value={wage(club.finances.wageBudget)} />
            <Fact label="Squad value" value={money(info?.value ?? 0)} />
            <Fact label="Squad" value={`${info?.size ?? "–"} players`} />
            <Fact label="Formation" value={club.tactics.formation} />
            <div className="flex items-end gap-3 col-span-2 sm:col-span-1">
              <Kit colour={club.colors.primary} trim={club.colors.secondary} label="Home" />
              <Kit colour={club.colors.secondary} trim={club.colors.primary} label="Away" />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function Arrow({ label, onClick, dir, onColour, disabled }: { label: string; onClick: () => void; dir: 1 | -1; onColour?: string; disabled?: boolean }) {
  return (
    <button aria-label={label} onClick={onClick} disabled={disabled}
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-black/20 disabled:opacity-25 disabled:hover:bg-transparent`}
      style={onColour ? { color: onColour } : undefined}>
      <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden="true">
        <path d={dir < 0 ? "M13 4 L7 10 L13 16" : "M7 4 L13 10 L7 16"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

function Stars({ value, colour }: { value: number; colour: string }) {
  return (
    <div className="mt-3 flex justify-center gap-1" aria-label={`${value} stars`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.max(0, Math.min(1, value - i));
        return (
          <span key={i} className="relative text-2xl leading-none" style={{ color: rgba(colour, 0.25) }}>
            ★
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%`, color: colour }}>★</span>
          </span>
        );
      })}
    </div>
  );
}

const TONE: Record<Tone, CSSProperties> = {
  high: { background: "var(--color-accent)", color: "var(--color-on-accent)" },
  mid: { background: "var(--color-raised)", color: "var(--color-text)" },
  low: { background: "transparent", color: "var(--color-muted)", boxShadow: "inset 0 0 0 1px var(--color-line-strong)" },
};

function Expect({ label, value, words }: { label: string; value: string; words: [string, Tone] }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <dt className="font-display text-lg uppercase leading-tight">{label}</dt>
        <dd className="text-sm text-muted">{value}</dd>
      </div>
      <span className="mt-0.5 shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide" style={TONE[words[1]]}>{words[0]}</span>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="label">{label}</p>
      <p className="num mt-0.5 text-lg font-semibold">{value}</p>
    </div>
  );
}

/** A shirt in one colour with the other as trim. */
function Kit({ colour, trim, label }: { colour: string; trim: string; label: string }) {
  return (
    <figure className="text-center">
      <svg viewBox="0 0 60 64" className="h-12 w-12" aria-hidden="true">
        <path d="M18 4 L24 2 Q30 8 36 2 L42 4 L57 15 L50 27 L44 23 L44 61 L16 61 L16 23 L10 27 L3 15 Z" fill={colour} stroke={trim} strokeWidth="2" strokeLinejoin="round" />
        <path d="M24 2 Q30 8 36 2" fill="none" stroke={trim} strokeWidth="3" />
      </svg>
      <figcaption className="label mt-0.5">{label}</figcaption>
    </figure>
  );
}
