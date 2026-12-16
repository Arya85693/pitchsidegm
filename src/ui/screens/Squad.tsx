/**
 * Squad: the squad's headline numbers, then tabs: the team sheet (drag players between the pitch,
 * the bench and the reserves), tactics, the dressing room, the season's stats as one ranking, and the squad list as player tiles by position with contracts and registration.
 */
import { fitLabel, systemFit } from "../../engine/managers";
import { useMemo, useState, type DragEvent } from "react";
import { competitionName } from "../../engine/competitions";
import { FORMATIONS, FORMATION_NAMES } from "../../engine/match/formations";
import { ratingInPosition } from "../../engine/ratings";
import { eligible, registrationSummary } from "../../engine/registration";
import type { Formation, Player, Tactics } from "../../engine/types";
import type { GameWorld, UserLineup } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { Bar, Panel, PosTag, Rating, StatusTag } from "../components/bits";
import { Tabs, Tile, useTab } from "../components/kit";
import { attrColour, byGroup, Fact, GroupHeading, PageHead, PlayerTile, Segmented } from "../components/SquadKit";
import { DEVELOPMENT_TUNING } from "../../engine/development";
import { Link } from "react-router-dom";
import { money, shortName, wage } from "../lib/format";
import { autoLineup, lineupProblems, moveInLineup, spotOf, type Spot } from "../lib/lineup";
import { benchSize } from "../../engine/matchday";
import { age, available, outReason, ovr, squad, userClub } from "../lib/select";
import { DressingRoomTiles, moraleWord } from "../components/TalkTiles";
import { KitShirt } from "../components/KitShirt";
import { Tip } from "../components/Tip";

const TABS = [
  { id: "sheet", label: "Team sheet" },
  { id: "tactics", label: "Tactics" },
  { id: "room", label: "Dressing room" },
  { id: "stats", label: "Squad stats" },
  { id: "list", label: "Squad list" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function SquadScreen() {
  const world = useWorld();
  const club = userClub(world);
  const players = squad(world, club.id);
  const [tab, setTab] = useTab(TABS.map((t) => t.id) as Tab[]);
  const best = [...players].sort((a, b) => ovr(b) - ovr(a)).slice(0, 11);
  const rating = best.length ? Math.round(best.reduce((n, p) => n + ovr(p), 0) / best.length) : 0;
  const out = players.filter((p) => !available(world, p));
  const injured = out.filter((p) => p.injury && p.injury.until > world.meta.date).length;
  const value = players.reduce((n, p) => n + p.value, 0);
  const avgAge = players.length ? players.reduce((n, p) => n + age(world, p), 0) / players.length : 0;
  return (
    <div>
      <Tip id="squad">Drag players between the pitch and the bench to pick your team. The Tactics tab sets how they play.</Tip>
      <PageHead title="Squad" facts={[
        ["Team rating", rating, "Your best eleven"],
        ["Players", players.length, `Room for ${DEVELOPMENT_TUNING.maxSquad}`],
        ["Available", players.length - out.length, out.length ? `${injured} injured, ${out.length - injured} out` : "Everyone fit"],
        ["Squad value", money(value), `Average age ${avgAge.toFixed(1)}`],
      ]} />
      <Tabs label="Squad" tabs={TABS} value={tab} onChange={setTab} />
      <div className="pt-6" role="tabpanel">
        {tab === "sheet" && <TeamSheet />}
        {tab === "tactics" && <TacticsView />}
        {tab === "room" && <DressingRoomTiles />}
        {tab === "stats" && <SquadStats />}
        {tab === "list" && <SquadList />}
      </div>
    </div>
  );
}

const STYLE: { key: "mentality" | "pressing" | "tempo" | "width"; label: string; options: string[] }[] = [
  { key: "mentality", label: "Mentality", options: ["defensive", "balanced", "attacking"] },
  { key: "pressing", label: "Pressing", options: ["low", "medium", "high"] },
  { key: "tempo", label: "Tempo", options: ["slow", "normal", "fast"] },
  { key: "width", label: "Width", options: ["narrow", "normal", "wide"] },
];
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

/** A formation's shape as dots on a small pitch. */
function FormationShape({ formation, className = "" }: { formation: Formation; className?: string }) {
  return (
    <svg viewBox="0 0 68 90" className={className} aria-hidden>
      <rect x="1" y="1" width="66" height="88" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="0.8" />
      <line x1="1" y1="45" x2="67" y2="45" stroke="currentColor" strokeOpacity="0.25" strokeWidth="0.8" />
      {FORMATIONS[formation].map((slot, i) => (
        <circle key={i} cx={1 + (slot.y / 100) * 66} cy={89 - (slot.x / 100) * 84 - 2} r="4.2" fill="currentColor" />
      ))}
    </svg>
  );
}

/** Tactics: the formation and how the team plays. Changing the formation re-picks the XI for it. */
function TacticsView() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const players = squad(world, club.id);
  const tactics = club.tactics;
  const BENCH = benchSize(world, club.leagueId);
  const setTactic = async (patch: Partial<Tactics>) => {
    await run({ type: "setTactics", tactics: { ...tactics, ...patch } });
    if (patch.formation) await run({ type: "setLineup", lineup: autoLineup(players, patch.formation as Formation, world.meta.date, BENCH) });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      <section>
        <h2 className="mb-3 text-2xl">Formation</h2>
        <div role="radiogroup" aria-label="Formation" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {FORMATION_NAMES.map((f) => {
            const on = tactics.formation === f;
            return (
              <button key={f} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => !on && setTactic({ formation: f })}
                className={`tile flex flex-col items-center gap-2 transition-colors ${on ? "tile-cut" : "hover:bg-card-hover"}`}
                style={on ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : { background: "var(--color-card)" }}>
                <FormationShape formation={f} className="h-24 w-auto" />
                <span className="num text-2xl font-extrabold leading-none">{f}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-sm text-muted">A new formation re-picks your starting XI for it; change it after on the team sheet.</p>
      </section>
      <section data-tour="tactics-style">
        <h2 className="mb-3 text-2xl">How they play</h2>
        <div className="grid gap-3">
          {STYLE.map((st) => (
            <Tile key={st.key} className="!py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xl">{st.label}</h3>
                <Segmented label={st.label} value={tactics[st.key] as string} options={st.options.map((o) => [o, cap(o)] as const)}
                  onChange={(v) => !busy && setTactic({ [st.key]: v } as Partial<Tactics>)} />
              </div>
            </Tile>
          ))}
        </div>
      </section>
    </div>
  );
}

const DRAG_TYPE = "text/plain";

/**
 * The team sheet: the XI on the pitch, the bench and the reserves. Drag a player onto a
 * position, a substitute or a reserve to swap them, onto the bench's space to add him, or onto
 * the reserves to leave him out. On a phone, tap a player and then where he should go.
 */
function TeamSheet() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const players = squad(world, club.id);
  const tactics = club.tactics;
  // Substitutes the league allows on the team sheet (a European tie allows 12: the first 12 sit).
  const BENCH = benchSize(world, club.leagueId);
  const lineup = useMemo<UserLineup>(
    () => world.userLineup ?? autoLineup(players, tactics.formation, world.meta.date, BENCH),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const slots = FORMATIONS[tactics.formation];
  const problems = [
    ...lineupProblems(lineup, world.players, world.meta.date),
    ...lineup.starters
      .map((id) => world.players[id])
      .filter((p) => p && !eligible(world, p, club.id, club.leagueId))
      .map((p) => `${p.name} is not on the league squad list and can't play league matches.`),
  ];

  const saveLineup = (l: UserLineup | null) => run({ type: "setLineup", lineup: l });

  const move = (playerId: string, target: Spot) => {
    const next = moveInLineup(lineup, playerId, target, BENCH);
    setPicked(null);
    if (next !== lineup) saveLineup(next);
  };

  // Drag and drop, with tap-to-move as the fallback.
  const dragProps = (id: string) => ({
    draggable: !busy,
    onDragStart: (e: DragEvent) => { e.dataTransfer.setData(DRAG_TYPE, id); e.dataTransfer.effectAllowed = "move"; setDragging(id); },
    onDragEnd: () => { setDragging(null); setOver(null); },
  });
  const dropProps = (key: string, target: Spot) => ({
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); if (over !== key) setOver(key); },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const id = e.dataTransfer.getData(DRAG_TYPE);
      setOver(null);
      setDragging(null);
      if (id) move(id, target);
    },
  });
  /** Tap: pick a player, then tap where he should go (or another player to swap). */
  const tap = (id: string | null, target: Spot) => {
    if (picked) {
      if (picked === id) setPicked(null);
      else move(picked, target);
    } else if (id) setPicked(id);
  };

  const inXi = new Set(lineup.starters);
  const onBench = new Set(lineup.bench);
  const reserves = players.filter((p) => !inXi.has(p.id) && !onBench.has(p.id));
  const pickedSpot = picked ? spotOf(lineup, picked) : null;

  return (
    <div className="grid gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Panel
          title="Starting XI"
          action={
            <span className="flex gap-2">
              <button className="btn text-xs" disabled={busy} onClick={() => saveLineup(autoLineup(players, tactics.formation, world.meta.date, BENCH))}>Auto pick</button>
              {world.userLineup && <button className="btn text-xs" disabled={busy} onClick={() => saveLineup(null)}>Assistant picks each match</button>}
            </span>
          }
        >
          {/* The pitch: own goal at the bottom, attacking upwards. */}
          <div data-tour="pitch" className="relative mx-auto w-full max-w-[640px] aspect-[68/110] sm:aspect-[68/86] rounded-lg overflow-hidden bg-pitch border border-line-strong select-none">
            <PitchLines />
            {slots.map((slot, i) => {
              const id = lineup.starters[i];
              const p = id ? world.players[id] : undefined;
              const key = `slot-${i}`;
              const target: Spot = { kind: "slot", index: i };
              const hot = over === key || (picked && picked !== id);
              return (
                <div
                  key={i}
                  {...dropProps(key, target)}
                  onClick={() => tap(p?.id ?? null, target)}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-[19%] max-w-28 cursor-pointer"
                  style={{ left: `${slot.y}%`, top: `${100 - (slot.x * 0.92 + 4)}%` }}
                >
                  <PitchCard
                    player={p}
                    pos={slot.pos}
                    picked={picked === p?.id}
                    dragging={dragging === p?.id}
                    hot={!!hot && over === key}
                    target={!!picked && picked !== p?.id}
                    drag={p ? dragProps(p.id) : undefined}
                  />
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">
            {picked
              ? `Now tap a position, a substitute or a reserve for ${world.players[picked]?.name} (or tap him again to cancel).`
              : "Drag players between positions, the bench and the reserves, or tap a player and then where he should go. The big number is his rating in that position."}
          </p>
          {problems.length > 0 && <ul className="mt-2 text-sm text-neg space-y-0.5">{problems.map((x) => <li key={x}>{x}</li>)}</ul>}
        </Panel>

        <div className="grid gap-5 content-start">
          <Panel title={`Bench · ${lineup.bench.length}/${BENCH}`}>
            <div
              {...dropProps("bench", { kind: "bench", index: lineup.bench.length })}
              onClick={() => picked && pickedSpot?.kind !== "bench" && tap(null, { kind: "bench", index: lineup.bench.length })}
              className={`rounded-md border border-dashed p-1 min-h-16 ${over === "bench" ? "border-accent bg-accent/10" : picked ? "border-accent/60" : "border-line-strong"}`}
            >
              {lineup.bench.map((id, j) => {
                const p = world.players[id];
                if (!p) return null;
                const key = `bench-${j}`;
                return (
                  <PlayerRow key={id} player={p} picked={picked === id} over={over === key} drag={dragProps(id)} drop={dropProps(key, { kind: "bench", index: j })}
                    onClick={(e) => { e.stopPropagation(); tap(id, { kind: "bench", index: j }); }} />
                );
              })}
              {lineup.bench.length < BENCH && <p className="px-2 py-1.5 text-xs text-muted">Drop a player here to add him to the bench.</p>}
            </div>
          </Panel>
          <Panel title={`Reserves · ${reserves.length}`}>
            <div
              {...dropProps("reserves", { kind: "reserves" })}
              onClick={() => picked && pickedSpot?.kind !== "reserves" && tap(null, { kind: "reserves" })}
              className={`rounded-md border border-dashed p-1 min-h-16 max-h-[560px] overflow-y-auto ${over === "reserves" ? "border-accent bg-accent/10" : picked && pickedSpot?.kind !== "reserves" ? "border-accent/60" : "border-line-strong"}`}
            >
              {reserves.map((p) => {
                const key = `res-${p.id}`;
                // Dropping on a reserve swaps him in for the player dragged from the XI or the bench.
                return (
                  <PlayerRow key={p.id} player={p} picked={picked === p.id} over={over === key} drag={dragProps(p.id)}
                    drop={{
                      onDragOver: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); if (over !== key) setOver(key); },
                      onDragLeave: () => setOver((o) => (o === key ? null : o)),
                      onDrop: (e: DragEvent) => {
                        e.preventDefault(); e.stopPropagation();
                        const id = e.dataTransfer.getData(DRAG_TYPE);
                        setOver(null); setDragging(null);
                        if (id && id !== p.id) swapWithReserve(id, p.id);
                      },
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (picked && picked !== p.id && pickedSpot?.kind !== "reserves") swapWithReserve(picked, p.id);
                      else setPicked(picked === p.id ? null : p.id);
                    }} />
                );
              })}
              {reserves.length === 0 && <p className="px-2 py-1.5 text-xs text-muted">Everyone is in the matchday squad.</p>}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );

  /** A player from the XI or bench swaps places with a reserve. */
  function swapWithReserve(movingId: string, reserveId: string) {
    const from = spotOf(lineup, movingId);
    if (from.kind === "reserves") return;
    move(reserveId, from);
  }
}

/** A player on the pitch: his rating in the position, name and fitness. */
function PitchCard({ player, pos, picked, dragging, hot, target, drag }: {
  player?: Player; pos: string; picked: boolean; dragging: boolean; hot: boolean; target: boolean;
  drag?: Record<string, unknown>;
}) {
  const world = useWorld();
  if (!player) {
    return (
      <div className={`flex flex-col items-center rounded-md border-2 border-dashed px-1 py-2 text-center ${hot || target ? "border-accent bg-accent/15" : "border-white/40 bg-bg/40"}`}>
        <span className="num text-xs font-bold text-muted">{pos}</span>
        <span className="text-[10px] text-muted">Empty</span>
      </div>
    );
  }
  const fit = Math.round(ratingInPosition(player, pos as Player["positions"][number]));
  const out = !available(world, player);
  const natural = player.positions.includes(pos as Player["positions"][number]);
  return (
    <div
      {...drag}
      className={`flex flex-col items-center rounded-md border-2 px-0.5 pt-0.5 pb-1 sm:px-1 sm:pt-1 sm:pb-1.5 text-center shadow-lg transition ${
        picked ? "border-white bg-accent text-on-accent" : hot ? "border-accent bg-bg" : out ? "border-neg bg-bg/90" : target ? "border-accent/60 bg-bg/90" : "border-line-strong bg-bg/90"
      } ${dragging ? "opacity-40" : ""} cursor-grab active:cursor-grabbing`}
      title={`${player.name}: ${fit} at ${pos}${natural ? "" : " (out of position)"}`}
    >
      <span className="flex w-full items-center justify-between text-[10px] font-bold">
        <span className={picked ? "" : "text-muted"}>{pos}</span>
        {player.dual && <span className="rounded bg-white/15 px-0.5" title="Also plays for the academy">A</span>}
        {player.sharpness !== undefined && <span className="text-warn" title={`Match sharpness ${Math.floor(player.sharpness)}% after a long injury`}>{Math.floor(player.sharpness)}%</span>}
        {out && <span className="text-neg" title={outReason(world, player)}>+</span>}
      </span>
      <span className={`num text-base sm:text-xl font-bold leading-none ${!natural && !picked ? "text-warn" : ""}`}>{fit}</span>
      <span className="mt-0.5 w-full truncate text-[10px] sm:text-[11px] leading-tight">{shortName(player.name)}</span>
      <span className="mt-1 h-1 w-full overflow-hidden rounded bg-white/15">
        <span className={`block h-full ${player.condition >= 85 ? "bg-pos" : player.condition >= 70 ? "bg-accent" : "bg-neg"}`} style={{ width: `${player.condition}%` }} />
      </span>
    </div>
  );
}

/** A bench or reserve player. */
function PlayerRow({ player, picked, over, drag, drop, onClick }: {
  player: Player; picked: boolean; over: boolean;
  drag: Record<string, unknown>; drop: Record<string, unknown>;
  onClick: (e: React.MouseEvent) => void;
}) {
  const world = useWorld();
  const out = !available(world, player);
  return (
    <div
      {...drag}
      {...drop}
      onClick={onClick}
      className={`flex cursor-grab items-center gap-2 rounded px-2 py-1.5 text-sm active:cursor-grabbing ${
        picked ? "bg-accent text-on-accent" : over ? "bg-accent/20" : "hover:bg-raised"
      } ${out ? "opacity-60" : ""}`}
    >
      <PosTag pos={player.positions[0]} />
      <span className="min-w-0 flex-1 truncate">
        {player.name}
        {player.dual && <span className="ml-1 text-[10px] text-muted" title="Also plays for the academy">(A)</span>}
        {player.sharpness !== undefined && <span className="ml-1 text-[10px] text-warn" title="Match sharpness after a long injury">sharpness {Math.floor(player.sharpness)}%</span>}
        {out && <span className="ml-1 font-bold text-neg" title={outReason(world, player)}>+</span>}
      </span>
      <span className="w-10"><Bar value={player.condition} /></span>
      <Rating value={ovr(player)} size="sm" />
    </div>
  );
}

type StatKey = "apps" | "minutes" | "goals" | "assists" | "ga" | "yellow" | "red" | "cleanSheets" | "rating";
const STAT_COLS: [StatKey, string, string][] = [
  ["apps", "Apps", "Appearances (starts in brackets)"], ["minutes", "Minutes", "Minutes"], ["goals", "Goals", "Goals"],
  ["assists", "Assists", "Assists"], ["ga", "G+A", "Goals and assists"], ["yellow", "Yellows", "Yellow cards"], ["red", "Reds", "Red cards"],
  ["cleanSheets", "Clean sheets", "Clean sheets (keepers and defenders who played)"], ["rating", "Rating", "Average match rating"],
];
type StatRow = { p: Player; apps: number; starts: number; minutes: number; goals: number; assists: number; ga: number; yellow: number; red: number; cleanSheets: number; rating: number; here: boolean };
const statText = (r: StatRow, k: StatKey) => (k === "rating" ? (r.apps ? r.rating.toFixed(2) : "–") : k === "apps" ? `${r.apps}` : `${r[k]}`);

/** Every player's appearances, goals, assists, cards and clean sheets for the club this season. */
function SquadStats() {
  const world = useWorld();
  const club = userClub(world);
  const seasons = useMemo(() => {
    const set = new Set<string>([world.meta.season]);
    for (const p of Object.values(world.players)) for (const s of p.stats) if (s.clubId === club.id) set.add(s.season);
    return [...set].sort().reverse();
  }, [world, club.id]);
  const [season, setSeason] = useState(world.meta.season);
  const [comp, setComp] = useState("all");
  const [sort, setSort] = useState<StatKey>("apps");
  const comps = useMemo(() => {
    const set = new Set<string>();
    for (const p of Object.values(world.players)) for (const s of p.stats) if (s.clubId === club.id && s.season === season) set.add(s.competitionId);
    return [...set];
  }, [world, club.id, season]);
  const rows = useMemo(() => {
    const out: StatRow[] = [];
    for (const p of Object.values(world.players)) {
      const st = p.stats.filter((s) => s.clubId === club.id && s.season === season && (comp === "all" || s.competitionId === comp));
      const here = p.clubId === club.id;
      if (!st.length && !(here && season === world.meta.season)) continue;
      const sum = (k: "apps" | "starts" | "minutes" | "goals" | "assists" | "yellow" | "red" | "cleanSheets" | "ratingSum") => st.reduce((n, s) => n + s[k], 0);
      const apps = sum("apps");
      out.push({
        p, apps, starts: sum("starts"), minutes: sum("minutes"), goals: sum("goals"), assists: sum("assists"), ga: sum("goals") + sum("assists"),
        yellow: sum("yellow"), red: sum("red"), cleanSheets: sum("cleanSheets"), rating: apps ? sum("ratingSum") / apps : 0, here,
      });
    }
    return out.sort((a, b) => b[sort] - a[sort] || b.minutes - a.minutes);
  }, [world, club.id, season, comp, sort]);
  const total = (k: StatKey) => rows.reduce((n, r) => n + (r[k] as number), 0);
  const played = world.fixtures.filter((f) => f.result && f.season === season && (f.homeId === club.id || f.awayId === club.id) && (comp === "all" || f.competitionId === comp));
  const games = played.length;
  const teamCleanSheets = played.filter((f) => (f.homeId === club.id ? f.result!.awayGoals : f.result!.homeGoals) === 0).length;
  const record = played.reduce((n, f) => {
    const us = f.homeId === club.id ? f.result!.homeGoals : f.result!.awayGoals;
    const them = f.homeId === club.id ? f.result!.awayGoals : f.result!.homeGoals;
    return { w: n.w + (us > them ? 1 : 0), d: n.d + (us === them ? 1 : 0), l: n.l + (us < them ? 1 : 0), gf: n.gf + us, ga: n.ga + them };
  }, { w: 0, d: 0, l: 0, gf: 0, ga: 0 });
  const label = (id: string) => world.leagues.find((l) => l.id === id)?.name ?? competitionName(world, id);
  const sortName = STAT_COLS.find(([k]) => k === sort)![1];
  const second = (r: StatRow) => sort === "apps" ? `${r.starts} starts` : `${r.apps} ${r.apps === 1 ? "app" : "apps"}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="text-sm text-muted">Season</span>
            <select className="field mt-0.5 !w-auto" value={season} onChange={(e) => { setSeason(e.target.value); setComp("all"); }}>
              {seasons.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-sm text-muted">Competition</span>
            <select className="field mt-0.5 !w-auto" value={comp} onChange={(e) => setComp(e.target.value)}>
              <option value="all">All competitions</option>
              {comps.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </select>
          </label>
        </div>
        <p className="text-sm text-muted">
          {games} {games === 1 ? "match" : "matches"}: <span className="num font-semibold text-text">{record.w}-{record.d}-{record.l}</span>,
          scored <span className="num font-semibold text-text">{record.gf}</span>, conceded <span className="num font-semibold text-text">{record.ga}</span>,
          {" "}<span className="num font-semibold text-text">{teamCleanSheets}</span> {teamCleanSheets === 1 ? "clean sheet" : "clean sheets"}
        </p>
      </div>

      <Segmented label="Rank players by" value={sort} onChange={setSort} options={STAT_COLS.map(([k, t, title]) => [k, t, title] as const)} />

      <ol className="stat-rank max-w-3xl">
        {rows.map((r, i) => {
          const v = statText(r, sort);
          const zero = v === "0" || v === "–";
          return (
            <li key={r.p.id} className={`flex items-center gap-3 py-2 ${r.here ? "" : "opacity-55"}`}>
              <span className={`num w-7 text-right text-lg font-bold ${i < 3 && !zero ? "text-accent" : "text-dim"}`}>{i + 1}</span>
              <KitShirt player={r.p} club={r.p.clubId ? world.clubs[r.p.clubId] ?? null : null} size={30} />
              <PosTag pos={r.p.positions[0]} />
              <div className="min-w-0 flex-1">
                <Link to={`/player/${r.p.id}`} className="block truncate font-semibold hover:text-accent">{r.p.name}</Link>
                <span className="text-xs text-muted">{second(r)}{!r.here && ", left the club"}</span>
              </div>
              <span className={`num w-16 text-right text-3xl font-extrabold leading-none ${zero ? "text-dim" : ""}`} title={sortName}>{v}</span>
            </li>
          );
        })}
      </ol>

      <p className="max-w-3xl border-t border-line pt-3 text-sm text-muted">
        Squad totals:{" "}
        {STAT_COLS.filter(([k]) => k !== "rating").map(([k, t], i) => (
          <span key={k}>{i ? ", " : ""}{t.toLowerCase()} <span className="num font-semibold text-text">{total(k)}</span></span>
        ))}
      </p>
    </div>
  );
}

/** The full squad with condition, morale, value and contracts, and the registration lists. */
function SquadList() {
  const world = useWorld();
  const club = userClub(world);
  const players = squad(world, club.id);
  const registration = registrationSummary(world, club);
  return (
    <div className="space-y-6" data-squad-list>
      {registration.length > 0 && (
        <section>
          <h2 className="mb-3 text-2xl">Registration</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {registration.map((r) => (
              <Tile key={r.label} tone={r.ok ? "surface" : "neg"} className="!py-3">
                <p className="text-sm text-muted">{r.label}</p>
                <p className="mt-1 font-display text-xl font-bold leading-tight">{r.value}</p>
              </Tile>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Lists are redrawn while a window is open and fixed in between; players left off can't play in that competition.</p>
        </section>
      )}
      {byGroup(players).map((g) => (
        <section key={g.id}>
          <GroupHeading label={g.label} colour={g.colour} count={g.players.length} />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.players.map((p) => (
              <PlayerTile key={p.id} player={p} rating={ovr(p)} dim={!available(world, p)}
                top={<>
                  {p.captain && <span className="rounded-sm bg-accent px-1 font-bold text-on-accent">C</span>}
                  {p.dual && <span className="rounded-sm bg-white/10 px-1 text-muted" title="Also plays for the academy">Academy</span>}
                  {p.injury && p.injury.until > world.meta.date && <span className="font-bold text-neg" title={p.injury.description}>Injured</span>}
                  {(p.suspendedMatches ?? 0) > 0 && <span className="inline-block h-3 w-2 rounded-[1px] bg-neg" title="Suspended" />}
                  <StatusTag player={p} />
                </>}
                facts={<>
                  <Fact label="Age">{age(world, p)}</Fact>
                  <Fact label="Pot">{p.potential}</Fact>
                  <Fact label="Fit" title="How well he suits your tactics: formation, press and tempo"><FitTag world={world} player={p} /></Fact>
                  <Fact label="Fitness"><span style={{ color: attrColour(p.condition) }}>{p.condition}%</span></Fact>
                  <Fact label="Morale">{moraleWord(p.morale)}</Fact>
                </>}
              >
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line pt-2 text-sm">
                  <Fact label="Value">{money(p.value)}</Fact>
                  <Fact label="Wage">{wage(p.contract.wage)}</Fact>
                  <Fact label="Until">{p.contract.expires}</Fact>
                </div>
              </PlayerTile>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function PitchLines() {
  return (
    <svg className="absolute inset-0 h-full w-full" viewBox="0 0 68 90" preserveAspectRatio="none" aria-hidden>
      <defs>
        <pattern id="stripes" width="68" height="10" patternUnits="userSpaceOnUse">
          <rect width="68" height="5" fill="rgba(255,255,255,0.035)" />
        </pattern>
      </defs>
      <rect width="68" height="90" fill="url(#stripes)" />
      <g fill="none" stroke="var(--color-pitch-line)" strokeWidth="0.35">
        <rect x="1" y="1" width="66" height="88" />
        <line x1="1" y1="45" x2="67" y2="45" />
        <circle cx="34" cy="45" r="7" />
        <rect x="14" y="1" width="40" height="14" />
        <rect x="24" y="1" width="20" height="5" />
        <rect x="14" y="75" width="40" height="14" />
        <rect x="24" y="84" width="20" height="5" />
      </g>
    </svg>
  );
}

function FitTag({ world, player }: { world: GameWorld; player: Player }) {
  if (!world.managers) return null;
  const fit = systemFit(world, player);
  const label = fitLabel(fit);
  const tone = fit >= 0.15 ? "text-pos" : fit <= -0.15 ? "text-neg" : "text-muted";
  return <span className={`text-xs ${tone}`}>{label}</span>;
}
