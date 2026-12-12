/**
 * The live-match team screen: your formation on a pitch with the bench beside it. Tap a player
 * and then another to swap them: two on the pitch change places, a substitute takes the place of
 * the player he replaces. Nothing happens until you confirm, and then every move counts as one
 * change (engine: reshape in match/engine.ts).
 *
 * Each player shows his rating in the spot he is in (green in his own position, amber a little
 * out of it, red well out of it) and his fitness, with a dot for how he is playing; under the
 * pitch, the assistant's line on each player, his rating so far and fitness. The assistant's suggestion is marked but never
 * made for you; "Best positions" moves the players you have chosen to the spots that suit them.
 * The formation can change too: the players are moved to their best spots in the new shape, and
 * it takes effect with the rest when you confirm (it costs no substitution).
 */
import { useMemo, useState } from "react";
import { FORMATIONS, MAX_STOPPAGES, available, bestSeats, liveRating, playerNote, stoppages, type Advice, type PlayerNote } from "../../engine/match";
import type { MatchPlayer, MatchState, Side } from "../../engine/match/types";
import { ratingInPosition } from "../../engine/ratings";
import type { Position, Tactics } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { ovr } from "../lib/select";

type Plan = { playerId: string; slot: number }[];

const surname = (n: string) => n.split(" ").slice(-1)[0] || n;

/** His rating in a position, against his rating in his own. */
function fitAt(p: MatchPlayer, pos: Position): { rating: number; tone: string } {
  const rating = ratingInPosition(p, pos);
  const own = ratingInPosition(p, p.positions[0]);
  const ratio = own > 0 ? rating / own : 1;
  return { rating, tone: ratio >= 0.99 ? "text-pos" : ratio >= 0.9 ? "text-warn" : "text-neg" };
}

export function SubPlanner({
  s, side, advice, focus, onFocus, onConfirm, onCancel,
}: {
  s: MatchState;
  side: Side;
  advice: Advice[];
  focus: Advice | null;
  onFocus: (a: Advice | null) => void;
  onConfirm: (plan: Plan, formation: Tactics["formation"]) => { ok: boolean; reason?: string };
  onCancel: () => void;
}) {
  const world = useWorld();
  const t = s[side];
  const [formation, setFormation] = useState<Tactics["formation"]>(t.tactics.formation);
  const slots = FORMATIONS[formation];
  const start = (): Plan => t.pitch.map((p) => ({ playerId: p.id, slot: p.slot }));
  const [draft, setDraft] = useState<Plan>(start);
  const [selected, setSelected] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const byId = useMemo(() => new Map(t.players.map((p) => [p.id, p])), [t.players]);
  const original = new Set(t.pitch.map((p) => p.id));
  const inDraft = new Map(draft.map((x) => [x.playerId, x.slot]));
  const atSlot = new Map(draft.map((x) => [x.slot, x.playerId]));
  const stop = stoppages(s, side);
  // No stoppage left: no substitutes now (positions can still change), until half-time.
  const subsLeft = stop.newOne && stop.left <= 0 ? 0 : s.maxSubs - t.subsUsed;
  const incoming = draft.filter((x) => !original.has(x.playerId)).length;
  const bench = available(t).filter((p) => !inDraft.has(p.id));
  const comingOff = t.pitch.filter((p) => !inDraft.has(p.id));
  // After a red card a spot is empty: a player can be moved into it.
  const shownSlots = slots.map((_, i) => i);
  const suggestedIn = new Map(advice.filter((a) => a.sub).map((a) => [a.sub!.inId, a]));
  const suggestedOut = new Map(advice.filter((a) => a.sub).map((a) => [a.sub!.outId, a]));
  const selectedSlot = selected != null ? inDraft.get(selected) : undefined;

  const strength = (plan: Plan, shape: Tactics["formation"]) => {
    const sum = plan.reduce((n, x) => {
      const p = byId.get(x.playerId)!;
      return n + ratingInPosition(p, FORMATIONS[shape][x.slot].pos) * (0.8 + 0.2 * p.condition / 100);
    }, 0);
    return sum / Math.max(1, plan.length);
  };
  const before = strength(start(), t.tactics.formation);
  const after = strength(draft, formation);

  /** A new shape: the keeper stays in goal, the others go to their best spots in it. */
  const changeFormation = (next: Tactics["formation"]) => {
    const players = draft.map((x) => byId.get(x.playerId)!);
    const keeper = players.find((p) => p.positions[0] === "GK") ?? players.find((p) => draft.find((x) => x.playerId === p.id)?.slot === 0);
    const outfield = players.filter((p) => p !== keeper);
    const at = bestSeats(outfield, FORMATIONS[next].map((_, i) => i).filter((i) => i !== 0), next);
    setDraft(players.map((p) => ({ playerId: p.id, slot: p === keeper ? 0 : at.get(p.id)! })));
    setFormation(next);
    setSelected(null);
    setNote(null);
  };

  const click = (id: string) => {
    setNote(null);
    if (!selected) return setSelected(id);
    if (selected === id) return setSelected(null);
    const a = selected;
    const b = id;
    setSelected(null);
    const sa = inDraft.get(a);
    const sb = inDraft.get(b);
    if (sa != null && sb != null) {
      setDraft(draft.map((x) => (x.playerId === a ? { ...x, slot: sb } : x.playerId === b ? { ...x, slot: sa } : x)));
      return;
    }
    if (sa == null && sb == null) return setSelected(b);
    const [onId, offId, slot] = sa != null ? [b, a, sa] : [a, b, sb!];
    const newcomer = !original.has(onId);
    const leavingNewcomer = !original.has(offId);
    if (newcomer && !leavingNewcomer && incoming >= subsLeft) {
      setNote(s.maxSubs - t.subsUsed === 0 ? "You have no substitutions left." : subsLeft === 0 ? `All ${MAX_STOPPAGES} stoppages for substitutions are used. You can still move players around, and make substitutions at half-time.` : `Only ${subsLeft} substitution${subsLeft === 1 ? "" : "s"} left.`);
      return;
    }
    setDraft(draft.map((x) => (x.playerId === offId ? { playerId: onId, slot } : x)));
  };

  const moveToEmpty = (slot: number) => {
    if (!selected || selectedSlot == null) return;
    setDraft(draft.map((x) => (x.playerId === selected ? { ...x, slot } : x)));
    setSelected(null);
  };

  const best = () => {
    const players = draft.map((x) => byId.get(x.playerId)!);
    const at = bestSeats(players, draft.map((x) => x.slot), formation);
    setDraft(draft.map((x) => ({ playerId: x.playerId, slot: at.get(x.playerId)! })));
    setSelected(null);
  };

  const confirm = () => {
    const r = onConfirm(draft, formation);
    if (!r.ok) setNote(r.reason ?? "Not allowed.");
  };

  const changed = formation !== t.tactics.formation
    || JSON.stringify([...draft].sort((x, y) => x.slot - y.slot)) !== JSON.stringify(start().sort((x, y) => x.slot - y.slot));
  const focusIn = focus?.sub?.inId;
  const focusOut = focus?.sub?.outId;

  return (
    <div className="card p-4 grid gap-4">
      {/* The assistant's ideas: marked on the pitch, never made for you. */}
      <div className="rounded border border-line p-3">
        <p className="label mb-2">Assistant's suggestions</p>
        {advice.filter((a) => a.sub).length === 0 ? (
          <p className="text-sm text-muted">No changes needed right now: everyone is holding up.</p>
        ) : (
          <ul className="space-y-2">
            {advice.filter((a) => a.sub).map((a) => (
              <li key={a.id}>
                <button onClick={() => onFocus(focus?.id === a.id ? null : a)} className={`w-full flex gap-2 rounded px-2 py-1 text-left ${focus?.id === a.id ? "bg-accent-soft" : "hover:bg-card-hover"}`}>
                  <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${a.urgency === 3 ? "bg-neg" : a.urgency === 2 ? "bg-accent" : "bg-dim"}`} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{a.title}</span>
                    <span className="block text-xs text-muted">{a.reason}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">Tap a player, then another, to swap them. A substitute takes the place of the player you tap with him.</p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <span className="label">Formation</span>
          <select className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm num" value={formation} onChange={(e) => changeFormation(e.target.value as Tactics["formation"])}>
            {(Object.keys(FORMATIONS) as Tactics["formation"][]).map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
          {formation !== t.tactics.formation && <span className="text-xs text-muted">from {t.tactics.formation}: no substitution used</span>}
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
        {/* The pitch, attacking upwards. */}
        <div className="relative mx-auto w-full max-w-[460px] aspect-[68/90] rounded-lg border border-line-strong bg-pitch overflow-hidden">
          <div className="absolute inset-x-[18%] top-0 h-[12%] border-x border-b border-white/25" />
          <div className="absolute inset-x-[18%] bottom-0 h-[12%] border-x border-t border-white/25" />
          <div className="absolute inset-x-0 top-1/2 border-t border-white/25" />
          {shownSlots.map((i) => {
            const slot = slots[i];
            const id = atSlot.get(i);
            const p = id ? byId.get(id) : null;
            const style = { left: `${slot.y}%`, top: `${92 - (slot.x / 80) * 84}%` };
            if (!p) {
              return (
                <button key={i} onClick={() => moveToEmpty(i)} style={style}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-[76px] rounded border border-dashed border-white/40 px-1 py-2 text-[11px] text-white/70">
                  {slot.pos}<br />empty
                </button>
              );
            }
            const fit = fitAt(p, slot.pos);
            const isSel = selected === p.id;
            const isNew = !original.has(p.id);
            const hint = focusOut === p.id || (!focus && suggestedOut.has(p.id));
            const n = isNew ? null : playerNote(s, p);
            return (
              <button key={i} onClick={() => click(p.id)} style={style} title={`${p.name}: ${fit.rating} at ${slot.pos} (best ${ratingInPosition(p, p.positions[0])} at ${p.positions[0]})`}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-[76px] rounded px-1 py-1 text-center bg-bg/85 border-2
                  ${isSel ? "border-accent" : hint ? "border-dashed border-warn" : isNew ? "border-pos" : "border-transparent"}`}>
                {n?.text && <span className={`absolute right-1 top-1 h-2 w-2 rounded-full ${dotTone(n.tone)}`} title={n.text} />}
                <span className="block num text-[10px] text-muted">{slot.pos}{p.yellow ? " 🟨" : ""}{p.injured ? " ✚" : ""}</span>
                <span className="block truncate text-xs font-semibold">{surname(p.name)}</span>
                <span className="flex items-center justify-center gap-1 text-[11px] num">
                  <span className={`font-bold ${fit.tone}`}>{fit.rating}</span>
                  <span className="text-muted">{Math.round(p.condition)}%</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 content-start">
          <div>
            <p className="label mb-1">Bench</p>
            {bench.length === 0 && <p className="text-xs text-muted">Nobody left to bring on.</p>}
            <ul className="space-y-1">
              {bench.map((p) => {
                const at = selectedSlot != null ? fitAt(p, slots[selectedSlot].pos) : null;
                const sug = suggestedIn.get(p.id);
                const hint = focusIn === p.id || (!focus && !!sug);
                return (
                  <li key={p.id}>
                    <button onClick={() => click(p.id)}
                      className={`w-full flex items-center justify-between gap-2 rounded px-2 py-1 text-sm border ${selected === p.id ? "border-accent bg-accent-soft" : hint ? "border-dashed border-warn" : "border-transparent hover:bg-card-hover"}`}>
                      <span className="min-w-0 text-left">
                        <span className="block truncate"><span className="num text-xs mr-1.5 opacity-70">{p.positions[0]}</span>{p.name}</span>
                        {sug && <span className="block text-xs text-accent">Suggested for {surname(byId.get(sug.sub!.outId)?.name ?? "")}</span>}
                      </span>
                      <span className="num text-xs shrink-0 text-right">
                        {at ? <span className={`font-bold ${at.tone}`} title={`Rating at ${slots[selectedSlot!].pos}`}>{at.rating} </span> : <span>{world.players[p.id] ? ovr(world.players[p.id]) : ""} </span>}
                        <span className="text-muted">{Math.round(p.condition)}%</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          {comingOff.length > 0 && (
            <div>
              <p className="label mb-1">Coming off</p>
              <ul className="space-y-1">
                {comingOff.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => click(p.id)} title="Tap, then a player on the pitch, to keep him on"
                      className={`w-full flex justify-between rounded px-2 py-1 text-sm border ${selected === p.id ? "border-accent" : "border-transparent hover:bg-card-hover"} text-muted line-through decoration-1`}>
                      <span className="truncate">{p.name}</span>
                      <span className="num text-xs">{Math.round(p.condition)}%</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            <dt className="text-muted">Substitutions</dt>
            <dd className="num text-right">{incoming} now · {s.maxSubs - t.subsUsed - incoming} left after</dd>
            <dt className="text-muted" title="Substitutions can be made at most 3 times during play; half-time doesn't count, and changes made together count once">Stoppages</dt>
            <dd className="num text-right">{stop.used} of {MAX_STOPPAGES} used{incoming > 0 && stop.newOne ? " · this uses one" : s.phase === "half_time" ? " · half-time is free" : ""}</dd>
            <dt className="text-muted" title="Average rating of the XI in their spots, allowing for tiredness">Team strength</dt>
            <dd className="num text-right">{before.toFixed(1)}{changed && <> → <span className={after >= before ? "text-pos" : "text-neg"}>{after.toFixed(1)}</span></>}</dd>
          </dl>
          {selected && byId.get(selected) && <Selected s={s} p={byId.get(selected)!} />}
          {note && <p className="text-sm text-neg">{note}</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn text-xs" onClick={best} title="Move the players you have chosen to the spots that suit them best">Best positions</button>
            <button className="btn text-xs" onClick={() => { setDraft(start()); setSelected(null); setNote(null); }} disabled={!changed}>Reset</button>
          </div>
          <div className="flex gap-2">
            <button className="btn" onClick={onCancel}>Cancel</button>
            <button className="btn btn-primary flex-1 justify-center" disabled={!changed} onClick={confirm}>
              Confirm{incoming ? ` (${incoming} sub${incoming > 1 ? "s" : ""})` : " changes"}
            </button>
          </div>
        </div>
      </div>

      {/* How each player on the pitch is doing: the assistant's line on him, his rating so far and fitness. */}
      <div>
        <p className="label mb-1">How they're playing</p>
        <ul className="grid gap-x-4 gap-y-0.5 md:grid-cols-2">
          {t.pitch.map((p) => {
            const n = playerNote(s, p);
            const slot = inDraft.get(p.id);
            return (
              <li key={p.id}>
                <button onClick={() => click(p.id)}
                  className={`w-full flex items-start justify-between gap-2 rounded px-2 py-1 text-left text-sm border ${selected === p.id ? "border-accent bg-accent-soft" : "border-transparent hover:bg-card-hover"}`}>
                  <span className="min-w-0">
                    <span className="block truncate"><span className="num text-xs mr-1.5 opacity-70">{slot != null ? slots[slot].pos : "off"}</span>{p.name}</span>
                    {n.text && <span className={`block text-xs ${textTone(n.tone)}`}>{n.text}</span>}
                  </span>
                  <span className="num text-xs shrink-0">
                    <span title="Rating so far" className="mr-2 font-semibold">{liveRating(s, p).toFixed(1)}</span>
                    {Math.round(p.condition)}%{p.yellow ? " 🟨" : ""}{p.injured ? " ✚" : ""}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

const textTone = (t: PlayerNote["tone"]) => (t === "good" ? "text-pos" : t === "bad" ? "text-neg" : t === "warn" ? "text-warn" : "text-muted");
const dotTone = (t: PlayerNote["tone"]) => (t === "good" ? "bg-pos" : t === "bad" ? "bg-neg" : t === "warn" ? "bg-warn" : "bg-dim");

/** The selected player: how he is playing so far. */
function Selected({ s, p }: { s: MatchState; p: MatchPlayer }) {
  const played = p.onPitch || p.leftAt >= 0;
  const n = played ? playerNote(s, p) : null;
  const tone = n ? textTone(n.tone) : "text-muted";
  return (
    <div className="rounded border border-line px-2 py-1.5 text-xs">
      <p className="font-semibold text-sm">{p.name}</p>
      <p className="num text-muted">
        {p.positions.join(", ")}{played ? ` · rating ${liveRating(s, p).toFixed(1)}` : " · on the bench"} · fitness {Math.round(p.condition)}%
      </p>
      {n?.text && <p className={tone}>{n.text}</p>}
    </div>
  );
}
