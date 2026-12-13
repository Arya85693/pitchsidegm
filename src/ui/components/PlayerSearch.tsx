/**
 * Transfers › Search players: eight tiles, one per filter, each one typed into (a list narrows
 * as you type) and a live count of who matches; Search opens the results. The filters stay
 * while you look at a player and come back.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { systemFit } from "../../engine/managers";
import { normalise } from "../../engine/scouting/query";
import { negotiationTerms } from "../../engine/transfers/market";
import { POSITION_GROUP, type Position, type PositionGroup } from "../../engine/types";
import { playedLeagues } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { money, POSITION_NAME, wage } from "../lib/format";
import {
  activeFilters, AGE_MAX, AGE_MIN, candidates, NO_FILTERS, searchPlayers, STATUS_PICKS,
  type SearchFilters, type SortKey, type StatusPick,
} from "../lib/playerSearch";
import { ClubBadge, Empty, FitChip, PlayerLink, PosTag, Rating, StatusTag } from "./bits";
import { Flag } from "./Flag";

const KEY = "pitchside.search";
const PAGE = 50;

const GROUPS: [PositionGroup, string][] = [["GK", "Goalkeepers"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["ATT", "Forwards"]];

interface Saved { f: SearchFilters; view: "tiles" | "results"; sort: SortKey }

function load(): Saved {
  try {
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Saved | null;
    if (s?.f) return { f: { ...NO_FILTERS, ...s.f }, view: s.view === "results" ? "results" : "tiles", sort: s.sort ?? "ovr" };
  } catch { /* private mode */ }
  return { f: NO_FILTERS, view: "tiles", sort: "ovr" };
}

export function PlayerSearch() {
  const world = useWorld();
  const me = world.meta.userClubId;
  const [saved] = useState(load);
  const [f, setF] = useState(saved.f);
  const [view, setView] = useState(saved.view);
  const [sort, setSort] = useState(saved.sort);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, JSON.stringify({ f, view, sort })); } catch { /* private mode */ }
  }, [f, view, sort]);

  const all = useMemo(() => candidates(world), [world]);
  const found = useMemo(() => searchPlayers(world, all, f, sort), [world, all, f, sort]);
  const set = (patch: Partial<SearchFilters>) => setF((x) => ({ ...x, ...patch }));

  // Esc goes back from the results to the tiles.
  useEffect(() => {
    if (view !== "results") return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setView("tiles"); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [view]);

  const nations = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of all) if (!seen.has(c.p.nationality)) seen.set(c.p.nationality, c.p.nationalityName);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [all]);
  const leagues = playedLeagues(world);
  const league = leagues.find((l) => l.id === f.league);
  const clubs = useMemo(
    () => (league ? league.clubIds.filter((id) => id !== me).map((id) => world.clubs[id]).sort((a, b) => a.name.localeCompare(b.name)) : []),
    [league, me, world.clubs],
  );
  const budget = world.clubs[me].finances.transferBudget;
  const nationName = nations.find(([c]) => c === f.nation)?.[1];
  const club = f.club ? world.clubs[f.club] : null;
  const cap = f.maxValue === -1 ? budget : f.maxValue;

  const positionOptions = useMemo<Option[]>(() => [
    ...GROUPS.map(([g, label]) => ({ value: `g:${g}`, label, keys: g })),
    ...(Object.keys(POSITION_GROUP) as Position[]).map((p) => ({ value: `p:${p}`, label: POSITION_NAME[p], keys: p, tag: p })),
  ], []);
  const nationOptions = useMemo<Option[]>(() => nations.map(([code, name]) => ({ value: code, label: name, keys: code, icon: <Flag code={code} height={11} /> })), [nations]);
  const leagueOptions = leagues.map((l) => ({ value: l.id, label: l.name }));
  const clubOptions = useMemo<Option[]>(() => clubs.map((c) => ({ value: c.id, label: c.name, keys: `${c.shortName} ${c.abbrev}`, icon: <ClubBadge club={c} size={16} /> })), [clubs]);
  const statusOptions = (Object.keys(STATUS_PICKS) as StatusPick[]).filter((s) => s !== "any").map((s) => ({ value: s, label: STATUS_PICKS[s] }));

  const crumbs = (
    <nav className="mb-3 flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider" aria-label="Breadcrumb">
      <span className="text-dim">Transfers</span>
      <span className="text-dim">›</span>
      {view === "tiles" ? <span>Search players</span> : <button className="text-dim hover:text-text uppercase" onClick={() => setView("tiles")}>Search players</button>}
      {view === "results" && <><span className="text-dim">›</span><span>Results</span></>}
    </nav>
  );

  if (view === "results") {
    return (
      <div>
        {crumbs}
        <Results found={found} f={f} sort={sort} setSort={setSort} set={set} onBack={() => setView("tiles")} nationName={nationName} />
      </div>
    );
  }

  return (
    <div>
      {crumbs}
      <form className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(e) => { e.preventDefault(); setView("results"); }}>
        <Tile title="Player name" set={!!f.name} clear={() => set({ name: "" })} art={<Silhouette />}>
          <input className="search-field" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Any" aria-label="Player name" />
        </Tile>

        <Tile title="Position" set={!!f.group || !!f.position} clear={() => set({ group: "", position: "" })}
          art={<MiniPitch group={f.group} position={f.position} pick={(p) => set(p === f.position ? { position: "", group: "" } : { position: p, group: POSITION_GROUP[p] })} />}>
          <Combo label="Position" options={positionOptions}
            value={f.position ? `p:${f.position}` : f.group ? `g:${f.group}` : ""}
            onPick={(v) => set(v.startsWith("p:") ? { position: v.slice(2) as Position, group: POSITION_GROUP[v.slice(2) as Position] } : { position: "", group: v.slice(2) as PositionGroup | "" })} />
        </Tile>

        <Tile title="Nationality" set={!!f.nation} clear={() => set({ nation: "" })}
          art={f.nation ? <Flag code={f.nation} name={nationName} height={60} className="search-flag" /> : <FlagIcon />}>
          <Combo label="Nationality" options={nationOptions} value={f.nation} onPick={(v) => set({ nation: v })} />
        </Tile>

        <Tile title="Transfer status" set={f.status !== "any"} clear={() => set({ status: "any" })} art={<SwapIcon />}>
          <Combo label="Transfer status" options={statusOptions} value={f.status === "any" ? "" : f.status} onPick={(v) => set({ status: (v || "any") as StatusPick })} />
        </Tile>

        <Tile title="Age" set={f.minAge !== AGE_MIN || f.maxAge !== AGE_MAX} clear={() => set({ minAge: AGE_MIN, maxAge: AGE_MAX })}
          art={<AgeRange min={f.minAge} max={f.maxAge} />}>
          <NumberBox label="Min" name="Youngest age" value={f.minAge} min={AGE_MIN} max={AGE_MAX} empty={AGE_MIN}
            onChange={(v) => set({ minAge: v, maxAge: Math.max(v, f.maxAge) })} />
          <NumberBox label="Max" name="Oldest age" value={f.maxAge} min={AGE_MIN} max={AGE_MAX} empty={AGE_MAX}
            onChange={(v) => set({ maxAge: v, minAge: Math.min(v, f.minAge) })} />
        </Tile>

        <Tile title="League" set={!!f.league} clear={() => set({ league: "", club: "" })}
          art={league ? <LeagueLogo id={league.source?.fotmobId} name={league.name} /> : <CupIcon />}>
          <Combo label="League" options={leagueOptions} value={f.league} onPick={(v) => set({ league: v, club: "" })} />
        </Tile>

        <Tile title="Club" set={!!f.club} off={!league} clear={() => set({ club: "" })}
          art={club ? <ClubBadge club={club} size={72} /> : <ShieldIcon />}>
          <Combo label="Club" options={clubOptions} value={f.club} disabled={!league} disabledText="Pick a league first" onPick={(v) => set({ club: v })} />
        </Tile>

        <Tile title="Price & level" set={!!f.maxValue || !!f.minRating} clear={() => set({ maxValue: 0, minRating: 0 })}
          art={
            <div className="w-full">
              <div className="flex items-baseline justify-between font-display uppercase">
                <span className="text-3xl font-bold leading-none num">{f.maxValue ? money(cap) : "Any price"}</span>
                {f.minRating ? <span className="text-lg font-semibold num">{f.minRating}+</span> : null}
              </div>
              <div className="mt-2 h-1.5 bg-black/30" title="Against your transfer budget">
                <div className="search-mark h-full" style={{ width: `${f.maxValue ? Math.min(100, (cap / Math.max(1, budget)) * 100) : 0}%` }} />
              </div>
              <span className="mt-1 block text-xs opacity-70">Transfer budget {money(budget)}</span>
            </div>
          }>
          <div className="flex gap-1.5">
            <NumberBox label="Up to €M" name="Highest value in millions" value={f.maxValue > 0 ? f.maxValue / 1e6 : null} min={0.1} max={500} decimals empty={0}
              placeholder={f.maxValue === -1 ? "Budget" : "Any"} onChange={(v) => set({ maxValue: v ? Math.round(v * 1e6) : 0 })} />
            <button type="button" className={`search-toggle${f.maxValue === -1 ? " is-on" : ""}`} aria-pressed={f.maxValue === -1}
              onClick={() => set({ maxValue: f.maxValue === -1 ? 0 : -1 })}>My budget</button>
          </div>
          <NumberBox label="Rated" name="Lowest rating" value={f.minRating || null} min={1} max={99} empty={0} placeholder="Any" onChange={(v) => set({ minRating: v })} />
        </Tile>

        <div className="search-bar sm:col-span-2 xl:col-span-4">
          <button type="button" className="btn" onClick={() => setF(NO_FILTERS)} disabled={activeFilters(f).length === 0}>Reset</button>
          <span className="text-sm text-muted">
            <span className="num font-display text-2xl font-bold text-text">{found.length.toLocaleString()}</span> {found.length === 1 ? "player" : "players"}
          </span>
          <button className="btn btn-primary ml-auto px-6">Search</button>
        </div>
      </form>
    </div>
  );
}

function Tile({ title, set, off, clear, art, children }: { title: string; set: boolean; off?: boolean; clear: () => void; art: ReactNode; children: ReactNode }) {
  return (
    <section className={`search-tile${set ? " is-set" : ""}${off ? " is-off" : ""}`}>
      <header className="flex items-start justify-between gap-2">
        <h3 className="font-display text-[1.6rem] font-bold uppercase leading-none">{title}</h3>
        {set && <button type="button" className="search-clear" onClick={clear} aria-label={`Clear ${title.toLowerCase()}`}>Clear</button>}
      </header>
      <div className="search-art">{art}</div>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

interface Option { value: string; label: string; keys?: string; tag?: string; icon?: ReactNode }

/** A box you type into: the list below narrows as you type; Enter or a click picks. */
function Combo({ label, options, value, onPick, disabled, disabledText }: {
  label: string; options: Option[]; value: string; onPick: (v: string) => void; disabled?: boolean; disabledText?: string;
}) {
  const [text, setText] = useState<string | null>(null); // null while not typing
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [moved, setMoved] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value);
  const q = text === null ? "" : normalise(text.trim());
  const shown = useMemo(() => {
    const any: Option = { value: "", label: "Any" };
    if (!q) return [any, ...options];
    const first: Option[] = [];
    const rest: Option[] = [];
    for (const o of options) {
      const words = normalise(`${o.label} ${o.keys ?? ""}`).split(/[\s-]+/);
      if (words.some((w) => w.startsWith(q)) || normalise(o.label).startsWith(q)) first.push(o);
      else if (normalise(o.label).includes(q)) rest.push(o);
    }
    return [...first, ...rest];
  }, [q, options]);
  useEffect(() => { list.current?.children[hi]?.scrollIntoView({ block: "nearest" }); }, [hi, open]);

  const pick = (o: Option | undefined) => {
    if (o) onPick(o.value);
    setText(null);
    setOpen(false);
  };
  return (
    <div className="relative">
      <input
        className="search-field"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        value={text ?? current?.label ?? ""}
        placeholder={disabled ? disabledText : "Any"}
        onFocus={(e) => { e.target.select(); setOpen(true); setHi(Math.max(0, shown.findIndex((o) => o.value === value))); setMoved(false); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setHi(0); setMoved(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            setMoved(true);
            setHi((h) => Math.max(0, Math.min(shown.length - 1, h + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter" && open && moved) {
            e.preventDefault();
            pick(shown[hi]);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            setText(null);
            setOpen(false);
          }
        }}
        onBlur={() => {
          if (text !== null) {
            if (!text.trim()) onPick("");
            else if (shown.length) onPick(shown[0].value);
          }
          setText(null);
          setOpen(false);
        }}
      />
      {open && (
        <ul ref={list} id={id} role="listbox" aria-label={label} className="search-list">
          {shown.length === 0 && <li className="px-2.5 py-1.5 text-muted">No match</li>}
          {shown.map((o, i) => (
            <li key={o.value || "any"} role="option" aria-selected={o.value === value}
              className={i === hi ? "is-hi" : ""}
              onMouseEnter={() => setHi(i)}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}>
              {o.icon}
              <span className="truncate">{o.label}</span>
              {o.tag && <span className="ml-auto font-display text-xs text-dim">{o.tag}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A number typed in: kept when you leave the box or press Enter, held between min and max. */
function NumberBox({ label, name, value, min, max, empty, decimals, placeholder, onChange }: {
  label: string; name: string; value: number | null; min: number; max: number; empty: number; decimals?: boolean;
  placeholder?: string; onChange: (v: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = Number(text.replace(",", "."));
    if (!text.trim()) onChange(empty);
    else if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, decimals ? Math.round(n * 10) / 10 : Math.round(n))));
    setText(null);
  };
  const step = (d: number) => onChange(Math.min(max, Math.max(min, (value ?? (d > 0 ? min - 1 : max + 1)) + d)));
  return (
    <label className="search-field flex flex-1 items-center gap-2 !py-1">
      <span className="shrink-0 font-display text-xs font-semibold uppercase tracking-wider opacity-70">{label}</span>
      <input
        className="search-num"
        inputMode={decimals ? "decimal" : "numeric"}
        aria-label={name}
        value={text ?? (value === null ? "" : String(value))}
        placeholder={placeholder}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value.replace(decimals ? /[^\d.,]/g : /\D/g, ""))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && text !== null) { e.preventDefault(); commit(); }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); setText(null); step(e.key === "ArrowUp" ? 1 : -1); }
        }}
      />
    </label>
  );
}

function AgeRange({ min, max }: { min: number; max: number }) {
  const at = (v: number) => ((v - AGE_MIN) / (AGE_MAX - AGE_MIN)) * 100;
  return (
    <div className="w-full">
      <div className="mb-3 text-center font-display text-4xl font-bold leading-none num">{min}<span className="mx-2 opacity-40">to</span>{max}</div>
      <div className="relative h-1.5 bg-black/30">
        <div className="search-mark absolute inset-y-0" style={{ left: `${at(min)}%`, width: `${Math.max(1.5, at(max) - at(min))}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] opacity-60 num">
        {[15, 20, 25, 30, 35, 40].map((a) => <span key={a}>{a}</span>)}
      </div>
    </div>
  );
}

// Where each position sits on the little pitch (attacking to the right), in a 140 × 100 box.
const SPOTS: Record<Position, [number, number]> = {
  GK: [10, 50], CB: [32, 50], LB: [36, 18], RB: [36, 82], LWB: [52, 12], RWB: [52, 88],
  DM: [56, 50], CM: [78, 50], LM: [82, 14], RM: [82, 86], AM: [98, 50],
  LW: [112, 24], RW: [112, 76], ST: [124, 50],
};

function MiniPitch({ group, position, pick }: { group: PositionGroup | ""; position: Position | ""; pick: (p: Position) => void }) {
  return (
    <svg viewBox="0 0 140 100" className="search-pitch h-[7.5rem] max-w-full" role="group" aria-label="Pick a position on the pitch">
      <rect x="1" y="1" width="138" height="98" className="pitch-turf" />
      <g className="pitch-lines" fill="none">
        <rect x="1" y="1" width="138" height="98" />
        <line x1="70" y1="1" x2="70" y2="99" />
        <circle cx="70" cy="50" r="12" />
        <rect x="1" y="28" width="16" height="44" />
        <rect x="123" y="28" width="16" height="44" />
      </g>
      {(Object.keys(SPOTS) as Position[]).map((p) => {
        const [x, y] = SPOTS[p];
        const on = position === p || (!position && group === POSITION_GROUP[p]);
        return (
          <g key={p} className={`pitch-spot${on ? " is-on" : ""}`} onClick={() => pick(p)} role="button" aria-label={POSITION_NAME[p]} aria-pressed={position === p}>
            <title>{POSITION_NAME[p]}</title>
            <circle cx={x} cy={y} r={7.5} />
            <text x={x} y={y + 2.3} textAnchor="middle" fontSize={p.length > 2 ? 5.2 : 6.4}>{p}</text>
          </g>
        );
      })}
    </svg>
  );
}

function LeagueLogo({ id, name }: { id?: number; name: string }) {
  const [step, setStep] = useState(0);
  useEffect(() => setStep(0), [id]);
  const urls = id ? [`https://images.fotmob.com/image_resources/logo/leaguelogo/dark/${id}.png`, `https://images.fotmob.com/image_resources/logo/leaguelogo/${id}.png`] : [];
  if (step >= urls.length) return <span className="font-display text-3xl font-bold uppercase text-center leading-tight">{name}</span>;
  return <img src={urls[step]} alt={name} title={name} className="search-logo h-20 w-20 object-contain" onError={() => setStep((s) => s + 1)} />;
}

const ICON = "search-icon h-20 w-20";

function Silhouette() {
  return (
    <svg viewBox="0 0 64 64" className={ICON} aria-hidden>
      <path fill="currentColor" d="M32 8c-7.5 0-12.5 5.6-12.5 13.4 0 5 2 9.8 5 12.6v3.2c-8.6 2-15.5 6.7-17.5 12.8L6 56h52l-1-6c-2-6.1-8.9-10.8-17.5-12.8V34c3-2.8 5-7.6 5-12.6C44.5 13.6 39.5 8 32 8z" />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 64 64" className={ICON} aria-hidden>
      <rect x="14" y="8" width="4" height="50" fill="currentColor" />
      <path fill="currentColor" d="M20 10h16l2 4h14v24H36l-2-4H20z" />
    </svg>
  );
}

function SwapIcon() {
  return (
    <svg viewBox="0 0 64 64" className={ICON} aria-hidden>
      <path fill="currentColor" d="M22 10 8 22l14 12v-8h24v-8H22zM42 30v8H18v8h24v8l14-12z" />
    </svg>
  );
}

function CupIcon() {
  return (
    <svg viewBox="0 0 64 64" className={ICON} aria-hidden>
      <path fill="currentColor" d="M18 8h28v6h10v6c0 7-5 12-11.5 12.8C42.6 38 38.6 41.6 35 42.6V48h7v6H22v-6h7v-5.4c-3.6-1-7.6-4.6-9.5-9.8C13 32 8 27 8 20v-6h10zm-5 11v1c0 3.8 2.4 6.8 5.6 7.6-.4-2-.6-4.2-.6-6.6v-2zm38 0v2c0 2.4-.2 4.6-.6 6.6C53.6 26.8 51 23.8 51 20z" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 64 64" className={ICON} aria-hidden>
      <path fill="currentColor" d="M32 6c9 4 17 5.5 24 5.5 0 22-7 37-24 46.5C15 48.5 8 33.5 8 11.5 15 11.5 23 10 32 6z" />
    </svg>
  );
}

const SORTS: [SortKey, string][] = [["ovr", "Rating"], ["pot", "Potential"], ["age", "Youngest"], ["value", "Value"]];

function Results({ found, f, sort, setSort, set, onBack, nationName }: {
  found: ReturnType<typeof searchPlayers>; f: SearchFilters; sort: SortKey; setSort: (s: SortKey) => void;
  set: (patch: Partial<SearchFilters>) => void; onBack: () => void; nationName?: string;
}) {
  const world = useWorld();
  const { run } = useGame();
  const me = world.meta.userClubId;
  const [shown, setShown] = useState(PAGE);
  useEffect(() => setShown(PAGE), [f, sort]);
  const rows = found.slice(0, shown);
  const chips = chipList(world, f, nationName);
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="btn text-sm" onClick={onBack}>‹ Change search</button>
        {chips.map(([label, patch]) => (
          <button key={label} onClick={() => set(patch)} className="rounded-full bg-accent-soft px-3 py-1 text-xs font-semibold text-accent hover:brightness-125" title="Remove this filter">
            {label} <span aria-hidden>×</span>
          </button>
        ))}
        <span className="ml-auto flex items-center gap-2 text-sm">
          <span className="text-muted"><span className="num font-semibold text-text">{found.length.toLocaleString()}</span> found · sort by</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="rounded-md border border-line-strong bg-raised px-2 py-1">
            {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </span>
      </div>
      {rows.length === 0 ? (
        <Empty>Nobody matches. Go back and loosen a filter.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-broadcast text-sm min-w-[980px]">
            <thead>
              <tr>
                <th></th><th>Player</th><th>Pos</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Pot</th>
                {world.managers ? <th title="How well he suits your tactics (the scout's estimate)">Fit</th> : null}
                <th>Club</th><th>Status</th><th className="text-right">Value</th><th className="text-right" title="What his club would want from you">Asking</th><th className="text-right">Wants</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, ovr, age }) => {
                const starred = world.shortlist?.includes(p.id);
                const club = p.clubId ? world.clubs[p.clubId] : null;
                const t = negotiationTerms(world, p.id, me);
                return (
                  <tr key={p.id}>
                    <td>
                      <button className={starred ? "text-accent" : "text-dim hover:text-text"} onClick={() => run({ type: "toggleShortlist", playerId: p.id })} title={starred ? "Remove from shortlist" : "Add to shortlist"}>
                        {starred ? "★" : "☆"}
                      </button>
                    </td>
                    <td><span className="flex items-center gap-2 whitespace-nowrap"><Flag code={p.nationality} name={p.nationalityName} height={12} /><PlayerLink player={p} /></span></td>
                    <td><PosTag pos={p.positions[0]} /></td>
                    <td className="num text-right">{age}</td>
                    <td className="text-right"><Rating value={ovr} size="sm" /></td>
                    <td className="num text-right text-muted">{p.potential}</td>
                    {world.managers ? <td><FitChip fit={systemFit(world, p, me, false)} /></td> : null}
                    <td>{club ? <span className="flex items-center gap-2 whitespace-nowrap"><ClubBadge club={club} size={18} /><Link to={`/club/${club.id}`} className="hover:text-accent">{club.shortName}</Link></span> : <span className="text-muted">Free agent</span>}</td>
                    <td>{!club ? <span className="text-xs text-muted">Free agent</span> : p.transferStatus === "none" ? <span className="text-dim">–</span> : <StatusTag player={p} />}</td>
                    <td className="num text-right">{money(p.value)}</td>
                    <td className="num text-right">{club ? money(t.asking) : "Free"}</td>
                    <td className="num text-right">{wage(t.wage)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {found.length > shown && (
        <div className="mt-3 text-center">
          <button className="btn text-sm" onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, found.length - shown)} more</button>
        </div>
      )}
    </div>
  );
}

/** One chip per filter in use, with what removing it resets. */
function chipList(world: ReturnType<typeof useWorld>, f: SearchFilters, nationName?: string): [string, Partial<SearchFilters>][] {
  const out: [string, Partial<SearchFilters>][] = [];
  if (f.name) out.push([`“${f.name}”`, { name: "" }]);
  if (f.position) out.push([POSITION_NAME[f.position], { position: "", group: "" }]);
  else if (f.group) out.push([GROUPS.find(([g]) => g === f.group)![1], { group: "" }]);
  if (f.nation) out.push([nationName ?? f.nation, { nation: "" }]);
  if (f.status !== "any") out.push([STATUS_PICKS[f.status], { status: "any" }]);
  if (f.minAge !== AGE_MIN || f.maxAge !== AGE_MAX) out.push([`Age ${f.minAge}–${f.maxAge}`, { minAge: AGE_MIN, maxAge: AGE_MAX }]);
  if (f.club) out.push([world.clubs[f.club]?.name ?? "Club", { club: "" }]);
  else if (f.league) out.push([world.leagues.find((l) => l.id === f.league)?.name ?? "League", { league: "" }]);
  if (f.maxValue) out.push([f.maxValue === -1 ? "Within my budget" : `Up to ${money(f.maxValue)}`, { maxValue: 0 }]);
  if (f.minRating) out.push([`Rated ${f.minRating}+`, { minRating: 0 }]);
  return out;
}
