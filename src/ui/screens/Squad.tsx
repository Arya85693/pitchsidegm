/**
 * Squad and line-up: formation, tactics, the XI on a pitch, the bench, and the full squad list.
 * Click a slot, then click a player in the list to put them there.
 */
import { useMemo, useState } from "react";
import { FORMATIONS, FORMATION_NAMES } from "../../engine/match/formations";
import { ratingInPosition } from "../../engine/ratings";
import { eligible, registrationSummary } from "../../engine/registration";
import type { Formation, Player, Tactics } from "../../engine/types";
import type { UserLineup } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { Bar, Panel, PlayerLink, PosTag, Rating, StatusTag } from "../components/bits";
import { money, shortName, wage } from "../lib/format";
import { autoLineup, lineupProblems } from "../lib/lineup";
import { age, available, ovr, squad, userClub } from "../lib/select";

export function SquadScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const players = squad(world, club.id);
  const tactics = club.tactics;
  const lineup = useMemo<UserLineup>(
    () => world.userLineup ?? autoLineup(players, tactics.formation, world.meta.date),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [world],
  );
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const slots = FORMATIONS[tactics.formation];
  const problems = [
    ...lineupProblems(lineup, world.players, world.meta.date),
    ...lineup.starters
      .map((id) => world.players[id])
      .filter((p) => p && !eligible(world, p, club.id, club.leagueId))
      .map((p) => `${p.name} is not on the league squad list and can't play league matches.`),
  ];
  const registration = registrationSummary(world, club);

  const saveLineup = (l: UserLineup | null) => run({ type: "setLineup", lineup: l });
  const setTactic = async (patch: Partial<Tactics>) => {
    const next = { ...tactics, ...patch };
    await run({ type: "setTactics", tactics: next });
    if (patch.formation) await saveLineup(autoLineup(players, patch.formation as Formation, world.meta.date));
  };

  const assign = (playerId: string) => {
    if (selectedSlot === null) return;
    const starters = [...lineup.starters];
    const bench = lineup.bench.filter((id) => id !== playerId);
    const from = starters.indexOf(playerId);
    const displaced = starters[selectedSlot];
    starters[selectedSlot] = playerId;
    if (from >= 0) starters[from] = displaced;
    else if (displaced) bench.unshift(displaced);
    saveLineup({ starters, bench: bench.slice(0, 9) });
    setSelectedSlot(null);
  };

  const role = (p: Player) => {
    const s = lineup.starters.indexOf(p.id);
    if (s >= 0) return { label: slots[s].pos, kind: "xi" as const };
    if (lineup.bench.includes(p.id)) return { label: "SUB", kind: "bench" as const };
    return { label: "", kind: "out" as const };
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[420px_1fr]">
      <div className="grid gap-5 content-start">
        <Panel
          title="Line-up"
          action={
            <button className="btn text-xs" disabled={busy} onClick={() => saveLineup(autoLineup(players, tactics.formation, world.meta.date))}>
              Auto pick
            </button>
          }
        >
          <div className="grid grid-cols-2 gap-2 mb-3">
            <Select label="Formation" value={tactics.formation} options={FORMATION_NAMES} onChange={(v) => setTactic({ formation: v as Formation })} />
            <Select label="Mentality" value={tactics.mentality} options={["defensive", "balanced", "attacking"]} onChange={(v) => setTactic({ mentality: v as Tactics["mentality"] })} />
            <Select label="Pressing" value={tactics.pressing} options={["low", "medium", "high"]} onChange={(v) => setTactic({ pressing: v as Tactics["pressing"] })} />
            <Select label="Tempo" value={tactics.tempo} options={["slow", "normal", "fast"]} onChange={(v) => setTactic({ tempo: v as Tactics["tempo"] })} />
            <Select label="Width" value={tactics.width} options={["narrow", "normal", "wide"]} onChange={(v) => setTactic({ width: v as Tactics["width"] })} />
          </div>

          {/* The pitch: own goal at the bottom, attacking upwards. */}
          <div className="relative w-full aspect-[68/90] rounded-lg overflow-hidden bg-pitch border border-line-strong">
            <PitchLines />
            {slots.map((slot, i) => {
              const p = world.players[lineup.starters[i]];
              const fit = p ? ratingInPosition(p, slot.pos) : 0;
              const out = p && !available(world, p);
              return (
                <button
                  key={i}
                  onClick={() => setSelectedSlot(selectedSlot === i ? null : i)}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center w-20 group`}
                  style={{ left: `${slot.y}%`, top: `${100 - slot.x}%` }}
                >
                  <span
                    className={`num flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold border-2 ${
                      selectedSlot === i ? "bg-accent text-[#1a0d05] border-white" : out ? "bg-neg text-bg border-neg" : "bg-bg/90 text-text border-accent"
                    }`}
                  >
                    {p ? fit : "?"}
                  </span>
                  <span className="mt-0.5 rounded bg-bg/80 px-1 text-[11px] leading-tight max-w-20 truncate">
                    {p ? shortName(p.name) : slot.pos}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted">
            {selectedSlot !== null
              ? `Choose a player for ${slots[selectedSlot].pos} from the squad list.`
              : "Tap a position on the pitch, then a player in the squad list. Circle numbers show each player's rating in that position."}
          </p>
          {problems.length > 0 && (
            <ul className="mt-2 text-sm text-neg space-y-0.5">{problems.map((x) => <li key={x}>{x}</li>)}</ul>
          )}
          {world.userLineup && (
            <button className="mt-3 text-xs text-muted hover:text-text underline" onClick={() => saveLineup(null)}>
              Let the assistant pick each match
            </button>
          )}
        </Panel>
      </div>

      {registration.length > 0 && (
        <Panel title="Registration" className="mb-5">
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
                <th></th><th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th>
                <th className="text-right">Pot</th><th className="w-24">Condition</th><th className="text-right">Morale</th>
                <th className="text-right">Value</th><th className="text-right">Wage</th><th className="text-right">Contract</th>
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const r = role(p);
                const out = !available(world, p);
                return (
                  <tr
                    key={p.id}
                    onClick={() => selectedSlot !== null && !out && assign(p.id)}
                    className={`${selectedSlot !== null && !out ? "cursor-pointer" : ""} ${out ? "opacity-60" : ""}`}
                  >
                    <td className="w-10">
                      {r.kind === "xi" ? (
                        <span className="num text-[11px] font-bold text-accent">{r.label}</span>
                      ) : r.kind === "bench" ? (
                        <span className="num text-[11px] text-muted">SUB</span>
                      ) : null}
                    </td>
                    <td><PosTag pos={p.positions[0]} /></td>
                    <td>
                      <span className="flex items-center gap-1.5">
                        <PlayerLink player={p} />
                        {p.captain && <span className="text-[10px] font-bold text-accent border border-accent rounded px-0.5">C</span>}
                        {p.injury && p.injury.until > world.meta.date && <span className="text-neg font-bold" title={p.injury.description}>+</span>}
                        {(p.suspendedMatches ?? 0) > 0 && <span className="inline-block h-3 w-2 bg-neg rounded-[1px]" title="Suspended" />}
                        <StatusTag player={p} />
                      </span>
                    </td>
                    <td className="num text-right">{age(world, p)}</td>
                    <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                    <td className="num text-right text-muted">{p.potential}</td>
                    <td><Bar value={p.condition} /></td>
                    <td className="num text-right">{moraleWord(p.morale)}</td>
                    <td className="num text-right">{money(p.value)}</td>
                    <td className="num text-right text-muted">{wage(p.contract.wage)}</td>
                    <td className="num text-right text-muted">{p.contract.expires}</td>
                  </tr>
                );
              })}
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
