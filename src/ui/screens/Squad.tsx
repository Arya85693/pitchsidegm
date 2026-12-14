/**
 * Squad: the team sheet (drag players between the pitch, the bench and the reserves), the squad's
 * stats for the season, and the full squad list with contracts and registration.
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
import { Bar, Panel, PlayerLink, PosTag, Rating, StatusTag } from "../components/bits";
import { money, shortName, wage } from "../lib/format";
import { autoLineup, lineupProblems, moveInLineup, spotOf, type Spot } from "../lib/lineup";
import { benchSize } from "../../engine/matchday";
import { age, available, outReason, ovr, squad, userClub } from "../lib/select";
import { DressingRoomView } from "../components/Talk";

type Tab = "sheet" | "room" | "stats" | "list";

export function SquadScreen() {
  const [tab, setTab] = useState<Tab>("sheet");
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {([["sheet", "Team sheet"], ["room", "Dressing room"], ["stats", "Squad stats"], ["list", "Squad list"]] as const).map(([id, label]) => (
          <button key={id} className={`btn text-sm ${tab === id ? "btn-primary" : ""}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === "sheet" && <TeamSheet />}
      {tab === "room" && <DressingRoomView />}
      {tab === "stats" && <SquadStats />}
      {tab === "list" && <SquadList />}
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
  const setTactic = async (patch: Partial<Tactics>) => {
    await run({ type: "setTactics", tactics: { ...tactics, ...patch } });
    if (patch.formation) await saveLineup(autoLineup(players, patch.formation as Formation, world.meta.date, BENCH));
  };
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
      <Panel
        title="Tactics"
        action={
          <span className="flex gap-2">
            <button className="btn text-xs" disabled={busy} onClick={() => saveLineup(autoLineup(players, tactics.formation, world.meta.date, BENCH))}>Auto pick</button>
            {world.userLineup && <button className="btn text-xs" disabled={busy} onClick={() => saveLineup(null)}>Assistant picks each match</button>}
          </span>
        }
      >
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Select label="Formation" value={tactics.formation} options={FORMATION_NAMES} onChange={(v) => setTactic({ formation: v as Formation })} />
          <Select label="Mentality" value={tactics.mentality} options={["defensive", "balanced", "attacking"]} onChange={(v) => setTactic({ mentality: v as Tactics["mentality"] })} />
          <Select label="Pressing" value={tactics.pressing} options={["low", "medium", "high"]} onChange={(v) => setTactic({ pressing: v as Tactics["pressing"] })} />
          <Select label="Tempo" value={tactics.tempo} options={["slow", "normal", "fast"]} onChange={(v) => setTactic({ tempo: v as Tactics["tempo"] })} />
          <Select label="Width" value={tactics.width} options={["narrow", "normal", "wide"]} onChange={(v) => setTactic({ width: v as Tactics["width"] })} />
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title="Starting XI">
          {/* The pitch: own goal at the bottom, attacking upwards. */}
          <div className="relative mx-auto w-full max-w-[640px] aspect-[68/110] sm:aspect-[68/86] rounded-lg overflow-hidden bg-pitch border border-line-strong select-none">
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
  ["apps", "Apps", "Appearances (starts in brackets)"], ["minutes", "Mins", "Minutes"], ["goals", "Goals", "Goals"],
  ["assists", "Ast", "Assists"], ["ga", "G+A", "Goals and assists"], ["yellow", "YC", "Yellow cards"], ["red", "RC", "Red cards"],
  ["cleanSheets", "CS", "Clean sheets (keepers and defenders who played)"], ["rating", "Avg", "Average match rating"],
];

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
    const out: { p: Player; apps: number; starts: number; minutes: number; goals: number; assists: number; ga: number; yellow: number; red: number; cleanSheets: number; rating: number; here: boolean }[] = [];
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

  return (
    <Panel title={`Squad stats · ${season}`}>
      <div className="mb-3 flex flex-wrap items-end gap-3 text-sm">
        <label className="block">
          <span className="label">Season</span>
          <select className="mt-0.5 block rounded-md bg-raised border border-line-strong px-2 py-1.5" value={season} onChange={(e) => { setSeason(e.target.value); setComp("all"); }}>
            {seasons.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Competition</span>
          <select className="mt-0.5 block rounded-md bg-raised border border-line-strong px-2 py-1.5" value={comp} onChange={(e) => setComp(e.target.value)}>
            <option value="all">All competitions</option>
            {comps.map((c) => <option key={c} value={c}>{label(c)}</option>)}
          </select>
        </label>
        <span className="text-muted">
          {games} {games === 1 ? "match" : "matches"}: won {record.w}, drew {record.d}, lost {record.l} · scored {record.gf}, conceded {record.ga} · {teamCleanSheets} clean {teamCleanSheets === 1 ? "sheet" : "sheets"}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="table-broadcast text-sm min-w-[820px]">
          <thead>
            <tr>
              <th>Pos</th><th>Player</th>
              {STAT_COLS.map(([k, short, title]) => (
                <th key={k} title={title} className={`text-right cursor-pointer select-none ${sort === k ? "text-accent" : ""}`} onClick={() => setSort(k)}>
                  {short}{sort === k ? " ▾" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.p.id} className={r.here ? "" : "opacity-60"}>
                <td><PosTag pos={r.p.positions[0]} /></td>
                <td><PlayerLink player={r.p} />{!r.here && <span className="ml-1 text-xs text-muted">(left)</span>}</td>
                <td className="num text-right">{r.apps} <span className="text-muted">({r.starts})</span></td>
                <td className="num text-right text-muted">{r.minutes}</td>
                <td className="num text-right">{r.goals}</td>
                <td className="num text-right">{r.assists}</td>
                <td className="num text-right font-semibold">{r.ga}</td>
                <td className="num text-right">{r.yellow ? <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-2 rounded-[1px] bg-warn" />{r.yellow}</span> : 0}</td>
                <td className="num text-right">{r.red ? <span className="inline-flex items-center gap-1"><span className="inline-block h-3 w-2 rounded-[1px] bg-neg" />{r.red}</span> : 0}</td>
                <td className="num text-right">{r.cleanSheets}</td>
                <td className="num text-right">{r.apps ? r.rating.toFixed(2) : "–"}</td>
              </tr>
            ))}
            <tr className="font-semibold border-t-2 border-line-strong">
              <td /><td>Total</td>
              <td className="num text-right">{total("apps")}</td>
              <td className="num text-right text-muted">{total("minutes")}</td>
              <td className="num text-right">{total("goals")}</td>
              <td className="num text-right">{total("assists")}</td>
              <td className="num text-right">{total("ga")}</td>
              <td className="num text-right">{total("yellow")}</td>
              <td className="num text-right">{total("red")}</td>
              <td className="num text-right">{total("cleanSheets")}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/** The full squad with condition, morale, value and contracts, and the registration lists. */
function SquadList() {
  const world = useWorld();
  const club = userClub(world);
  const players = squad(world, club.id);
  const registration = registrationSummary(world, club);
  return (
    <div className="grid gap-5">
      {registration.length > 0 && (
        <Panel title="Registration">
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            {registration.map((r) => (
              <div key={r.label} className="contents">
                <dt className="text-muted">{r.label}</dt>
                <dd className={r.ok ? "" : "text-neg"}>{r.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted">
            Lists are redrawn while a transfer window is open (best players first) and fixed in between. Players left off can't play in
            that competition; under-age players don't need a place.
          </p>
        </Panel>
      )}
      <Panel title={`Squad · ${players.length} players`}>
        <div className="overflow-x-auto">
          <table className="table-broadcast text-sm min-w-[820px]">
            <thead>
              <tr>
                <th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th>
                <th className="text-right">Pot</th><th className="text-right" title="How well he suits your tactics: formation, press and tempo">Fit</th><th className="w-24">Condition</th><th className="text-right">Morale</th>
                <th className="text-right">Value</th><th className="text-right">Wage</th><th className="text-right">Contract</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id} className={!available(world, p) ? "opacity-60" : ""}>
                  <td><PosTag pos={p.positions[0]} /></td>
                  <td>
                    <span className="flex items-center gap-1.5">
                      <PlayerLink player={p} />
                      {p.captain && <span className="text-[10px] font-bold text-accent border border-accent rounded px-0.5">C</span>}
                      {p.dual && <span className="text-[10px] text-muted border border-line-strong rounded px-0.5" title="Also plays for the academy">ACADEMY</span>}
                      {p.injury && p.injury.until > world.meta.date && <span className="text-neg font-bold" title={p.injury.description}>+</span>}
                      {(p.suspendedMatches ?? 0) > 0 && <span className="inline-block h-3 w-2 bg-neg rounded-[1px]" title="Suspended" />}
                      <StatusTag player={p} />
                    </span>
                  </td>
                  <td className="num text-right">{age(world, p)}</td>
                  <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                  <td className="num text-right text-muted">{p.potential}</td>
                  <td className="text-right"><FitTag world={world} player={p} /></td>
                  <td><Bar value={p.condition} /></td>
                  <td className="num text-right">{moraleWord(p.morale)}</td>
                  <td className="num text-right">{money(p.value)}</td>
                  <td className="num text-right text-muted">{wage(p.contract.wage)}</td>
                  <td className="num text-right text-muted">{p.contract.expires}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function moraleWord(m: number): string {
  if (m >= 80) return "Superb";
  if (m >= 65) return "Good";
  if (m >= 50) return "Okay";
  if (m >= 35) return "Low";
  return "Poor";
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-0.5 w-full rounded-md bg-raised border border-line-strong px-2 py-1.5 text-sm capitalize"
      >
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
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
