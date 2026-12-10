/**
 * Live 2D tactical view (Phase 5).
 *
 * The page runs the match engine itself, one step at a time, and draws every step on a
 * canvas: 22 dots, the ball, the scoreboard, the momentum bar and a commentary feed.
 * You can pause, change speed, skip to the end, and make substitutions or tactical
 * changes while paused. At full time the finished match goes to the worker, which
 * plays the rest of the day's fixtures and records everything.
 *
 * Animation: the engine moves in steps of a few game seconds. Between two steps every
 * dot and the ball glide from where they were to where they are now, so the motion is
 * smooth at any speed.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { createMatch, finalConditions, finalize, makeSubstitution, matchMinute, setTactics, simulateToEnd, step } from "../../engine/match";
import type { MatchState, Side } from "../../engine/match/types";
import { matchContext, type SimulatedMatch } from "../../engine/season";
import { matchInput } from "../../engine/sim-adapter";
import type { Club, MatchEvent, Tactics } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty } from "../components/bits";
import { GoalList, isGoal } from "../components/GoalList";
import { ovr } from "../lib/select";

/** Game seconds that pass per real second at 1× (90 minutes ≈ 3 minutes). */
const BASE_RATE = 30;
const SPEEDS = [1, 2, 4, 8] as const;

interface Dot { id: string; side: Side; x: number; y: number; px: number; py: number }

export function LiveMatchScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const { fixtureId } = useParams();
  const fixture = world.fixtures.find((f) => f.id === fixtureId);
  const userSide: Side | null = fixture ? (fixture.homeId === world.meta.userClubId ? "home" : fixture.awayId === world.meta.userClubId ? "away" : null) : null;

  // Build the match once, from exactly the same context the simulator would use.
  const stateRef = useRef<MatchState | null>(null);
  const lineupsRef = useRef<{ home: string[]; away: string[] } | null>(null);
  if (!stateRef.current && fixture && !fixture.result) {
    const ctx = matchContext(world, fixture);
    const input = matchInput(ctx);
    if (userSide) input.autoSubs = { home: userSide !== "home", away: userSide !== "away" };
    stateRef.current = createMatch(input);
    lineupsRef.current = { home: input.home.starters.map((p) => p.id), away: input.away.starters.map((p) => p.id) };
  }

  const [paused, setPaused] = useState(true);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(2);
  const [, setFrame] = useState(0); // forces the scoreboard to re-render
  const [feed, setFeed] = useState<{ key: number; minute: string; text: string; side: Side | null; kind: string }[]>([]);
  const [panel, setPanel] = useState<"subs" | "tactics" | null>(null);
  const [subOut, setSubOut] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dots = useRef(new Map<string, Dot>());
  const ball = useRef({ x: 50, y: 50, px: 50, py: 50 });
  const tickProgress = useRef(1); // 0..1 through the current step's animation
  const tickLength = useRef(1); // game seconds the current step lasts
  const feedKey = useRef(0);

  const home = fixture ? world.clubs[fixture.homeId] : null;
  const away = fixture ? world.clubs[fixture.awayId] : null;
  const colours = useMemo(() => (home && away ? kitColours(home, away) : null), [home, away]);

  const pushFeed = useCallback((items: { minute: string; text: string; side: Side | null; kind: string }[]) => {
    if (items.length === 0) return;
    setFeed((f) => [...items.map((x) => ({ ...x, key: feedKey.current++ })).reverse(), ...f].slice(0, 60));
  }, []);

  const name = useCallback((id: string | null) => (id ? world.players[id]?.name ?? "" : ""), [world.players]);

  const describe = useCallback(
    (e: MatchEvent): { text: string; kind: string } | null => {
      switch (e.type) {
        case "goal": return { kind: "goal", text: `GOAL! ${name(e.playerId)}${e.otherPlayerId ? `, assisted by ${name(e.otherPlayerId)}` : ""}` };
        case "penalty_goal": return { kind: "goal", text: `GOAL! ${name(e.playerId)} scores the penalty` };
        case "own_goal": return { kind: "goal", text: `Own goal by ${name(e.playerId)}` };
        case "penalty_miss": return { kind: "chance", text: `Penalty missed by ${name(e.playerId)}!` };
        case "woodwork": return { kind: "chance", text: `${name(e.playerId)} hits the woodwork!` };
        case "shot_saved": return { kind: "chance", text: `Saved! ${name(e.playerId)} is denied` };
        case "yellow": return { kind: "card", text: `Yellow card: ${name(e.playerId)}` };
        case "red": return { kind: "red", text: `RED CARD: ${name(e.playerId)} is sent off` };
        case "sub": return { kind: "sub", text: `Substitution: ${name(e.otherPlayerId)} replaces ${name(e.playerId)}` };
        case "injury": return { kind: "injury", text: `${name(e.playerId)} is injured` };
        case "half_time": return { kind: "whistle", text: "Half time" };
        case "full_time": return { kind: "whistle", text: "Full time" };
        default: return null;
      }
    },
    [name],
  );

  /** Advance the engine one step and set up the glide to the new positions. */
  const advance = useCallback(() => {
    const s = stateRef.current;
    if (!s || s.phase === "full_time") return false;
    for (const d of dots.current.values()) { d.px = d.x; d.py = d.y; }
    ball.current.px = ball.current.x;
    ball.current.py = ball.current.y;
    const res = step(s);
    syncDots(s, dots.current);
    ball.current.x = s.ball.x;
    ball.current.y = s.ball.y;
    if (res.action) {
      ball.current.px = res.action.from.x;
      ball.current.py = res.action.from.y;
    }
    tickLength.current = Math.max(1.5, Math.min(8, res.action?.seconds ?? 3));
    tickProgress.current = 0;
    const items = res.events
      .map((e) => {
        const d = describe(e);
        return d ? { minute: e.addedTime ? `${e.minute}+${e.addedTime}'` : `${e.minute}'`, side: e.side, ...d } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    if (items.length === 0 && res.action && (res.action.type === "shot" || res.action.type === "header" || res.action.type === "through_ball" || res.action.type === "cross") && res.action.text) {
      const mm = matchMinute(s);
      items.push({ minute: mm.added ? `${mm.minute}+${mm.added}'` : `${mm.minute}'`, side: res.action.side, text: res.action.text, kind: "play" });
    }
    pushFeed(items);
    // step() moves the phase on, which TypeScript can't see, so read it afresh.
    const phase: string = s.phase;
    if (phase === "half_time") setPaused(true);
    if (phase === "full_time") {
      setPaused(true);
      setFinished(true);
    }
    return true;
  }, [describe, pushFeed]);

  // Initial positions.
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    syncDots(s, dots.current);
    for (const d of dots.current.values()) { d.px = d.x; d.py = d.y; }
    ball.current = { x: s.ball.x, y: s.ball.y, px: s.ball.x, py: s.ball.y };
    setFrame((f) => f + 1);
  }, []);

  // The animation loop.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      if (s && !paused && s.phase !== "full_time") {
        tickProgress.current += (dt * BASE_RATE * speed) / tickLength.current;
        let guard = 0;
        while (tickProgress.current >= 1 && guard++ < 20) {
          const carry = tickProgress.current - 1;
          if (!advance()) break;
          tickProgress.current = Math.min(carry, 0.999);
          if (stateRef.current?.phase === "half_time" || stateRef.current?.phase === "full_time") break;
        }
        setFrame((f) => (f + 1) % 1_000_000);
      }
      draw(canvasRef.current, dots.current, ball.current, Math.min(1, tickProgress.current), colours, stateRef.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [paused, speed, advance, colours]);

  if (!fixture || !home || !away || !colours) return <Empty>Match not found.</Empty>;
  if (fixture.result) return <Empty>This match has already been played.</Empty>;
  const s = stateRef.current!;
  const mm = matchMinute(s);
  const clock = s.phase === "full_time" ? "FT" : s.phase === "half_time" ? "HT" : `${mm.minute}${mm.added ? `+${mm.added}` : ""}'`;
  const myTeam = userSide ? s[userSide] : null;

  const skip = () => {
    simulateToEnd(s);
    syncDots(s, dots.current);
    pushFeed(
      s.events.slice(-12).map((e) => {
        const d = describe(e);
        return d ? { minute: `${e.minute}'`, side: e.side, ...d } : null;
      }).filter((x): x is NonNullable<typeof x> => !!x),
    );
    setPaused(true);
    setFinished(true);
  };

  const finish = async () => {
    const watched: SimulatedMatch = { result: finalize(s), lineups: lineupsRef.current!, conditions: finalConditions(s) };
    await run({ type: "playUserMatch", fixtureId: fixture.id, watched });
    navigate(`/match/${fixture.id}`);
  };

  const doSub = (inId: string) => {
    if (!userSide || !subOut) return;
    const r = makeSubstitution(s, userSide, subOut, inId);
    setMessage(r.ok ? `${name(inId)} comes on for ${name(subOut)}.` : r.reason ?? "Not allowed.");
    setSubOut(null);
    syncDots(s, dots.current);
    setFrame((f) => f + 1);
  };

  const changeTactics = (patch: Partial<Tactics>) => {
    if (!userSide) return;
    const next = { ...s[userSide].tactics, ...patch };
    setTactics(s, userSide, next);
    setMessage("Tactics updated.");
    setFrame((f) => f + 1);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <div className="grid gap-3 content-start">
        {/* Scoreboard */}
        <div className="card px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-8 w-1.5 rounded" style={{ background: colours.home }} />
            <ClubBadge club={home} size={36} />
            <span className="font-display text-2xl font-bold truncate"><span className="sm:hidden">{home.abbrev}</span><span className="hidden sm:inline">{home.shortName}</span></span>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <span className="num text-4xl sm:text-5xl font-bold">{s.home.goals}</span>
            <span className={`num rounded px-2 py-1 text-lg font-bold ${s.phase === "full_time" ? "bg-raised" : "bg-accent text-[#1a0d05]"}`}>{clock}</span>
            <span className="num text-4xl sm:text-5xl font-bold">{s.away.goals}</span>
          </div>
          <div className="flex items-center gap-3 min-w-0 flex-row-reverse">
            <span className="h-8 w-1.5 rounded" style={{ background: colours.away }} />
            <ClubBadge club={away} size={36} />
            <span className="font-display text-2xl font-bold truncate"><span className="sm:hidden">{away.abbrev}</span><span className="hidden sm:inline">{away.shortName}</span></span>
          </div>
        </div>
        {/* Who scored and who set it up, under each side */}
        {s.events.some(isGoal) && (
          <div className="mt-3 grid grid-cols-2 gap-4 border-t border-line pt-3">
            <GoalList events={s.events} side="home" name={name} />
            <GoalList events={s.events} side="away" name={name} align="right" />
          </div>
        )}
        </div>

        {/* Momentum */}
        <div className="card px-4 py-2">
          <div className="flex justify-between label mb-1"><span>Momentum</span><span>xG {s.home.xg.toFixed(2)} – {s.away.xg.toFixed(2)}</span></div>
          <div className="relative h-2 rounded-full bg-line overflow-hidden">
            <span className="absolute top-0 bottom-0 left-1/2 w-px bg-dim" />
            <span
              className="absolute top-0 bottom-0"
              style={{
                left: s.momentum >= 0 ? "50%" : `${50 + s.momentum / 2}%`,
                width: `${Math.abs(s.momentum) / 2}%`,
                background: s.momentum >= 0 ? colours.home : colours.away,
              }}
            />
          </div>
        </div>

        <canvas ref={canvasRef} width={1050} height={680} className="w-full rounded-lg border border-line-strong bg-pitch" />

        {/* Controls */}
        <div className="card flex flex-wrap items-center gap-2 px-3 py-2">
          {!finished ? (
            <>
              <button className="btn btn-primary w-28 justify-center" onClick={() => setPaused((p) => !p)}>
                {paused ? (s.phase === "half_time" ? "2nd half" : s.tick === 0 ? "Kick off" : "Play") : "Pause"}
              </button>
              <span className="label ml-2">Speed</span>
              {SPEEDS.map((x) => (
                <button key={x} className={`btn px-2.5 ${x === speed ? "btn-primary" : ""}`} onClick={() => setSpeed(x)}>{x}×</button>
              ))}
              <button className="btn ml-auto" onClick={skip}>Skip to end</button>
              {userSide && (
                <>
                  <button className={`btn ${panel === "subs" ? "btn-primary" : ""}`} onClick={() => { setPaused(true); setPanel(panel === "subs" ? null : "subs"); }}>
                    Subs {myTeam ? `(${myTeam.subsUsed}/${s.maxSubs})` : ""}
                  </button>
                  <button className={`btn ${panel === "tactics" ? "btn-primary" : ""}`} onClick={() => { setPaused(true); setPanel(panel === "tactics" ? null : "tactics"); }}>
                    Tactics
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <span className="font-display text-xl font-bold uppercase">Full time</span>
              <button className="btn btn-primary ml-auto" disabled={busy} onClick={finish}>
                {busy ? "Saving…" : "Match report"}
              </button>
            </>
          )}
        </div>
        {message && <p className="text-sm text-muted">{message}</p>}

        {panel === "subs" && userSide && myTeam && !finished && (
          <div className="card p-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="label mb-2">1. Player to take off</p>
              <ul className="space-y-1">
                {myTeam.pitch.map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => setSubOut(p.id)}
                      className={`w-full flex items-center justify-between rounded px-2 py-1 text-sm ${subOut === p.id ? "bg-accent text-[#1a0d05]" : "hover:bg-card-hover"}`}
                    >
                      <span><span className="num text-xs mr-2 opacity-70">{p.role}</span>{p.name}</span>
                      <span className="num text-xs">{Math.round(p.condition)}%{p.yellow ? " 🟨" : ""}{p.injured ? " ✚" : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="label mb-2">2. Player to bring on</p>
              <ul className="space-y-1">
                {myTeam.players.filter((p) => !p.onPitch && p.enteredAt === -1).map((p) => (
                  <li key={p.id}>
                    <button
                      disabled={!subOut}
                      onClick={() => doSub(p.id)}
                      className="w-full flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-card-hover disabled:opacity-40"
                    >
                      <span><span className="num text-xs mr-2 opacity-70">{p.positions[0]}</span>{p.name}</span>
                      <span className="num text-xs">{world.players[p.id] ? ovr(world.players[p.id]) : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {panel === "tactics" && userSide && myTeam && !finished && (
          <div className="card p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <Choice label="Mentality" value={myTeam.tactics.mentality} options={["defensive", "balanced", "attacking"]} onChange={(v) => changeTactics({ mentality: v as Tactics["mentality"] })} />
            <Choice label="Pressing" value={myTeam.tactics.pressing} options={["low", "medium", "high"]} onChange={(v) => changeTactics({ pressing: v as Tactics["pressing"] })} />
            <Choice label="Tempo" value={myTeam.tactics.tempo} options={["slow", "normal", "fast"]} onChange={(v) => changeTactics({ tempo: v as Tactics["tempo"] })} />
            <Choice label="Width" value={myTeam.tactics.width} options={["narrow", "normal", "wide"]} onChange={(v) => changeTactics({ width: v as Tactics["width"] })} />
          </div>
        )}
      </div>

      {/* Commentary + stats */}
      <div className="grid gap-3 content-start">
        <div className="card p-3">
          <p className="label mb-2">Live stats</p>
          {[
            ["Shots", s.home.shots, s.away.shots],
            ["On target", s.home.shotsOnTarget, s.away.shotsOnTarget],
            ["Corners", s.home.corners, s.away.corners],
            ["Fouls", s.home.fouls, s.away.fouls],
          ].map(([l, h, a]) => (
            <div key={l as string} className="flex justify-between text-sm num py-0.5"><span>{h}</span><span className="text-muted">{l}</span><span>{a}</span></div>
          ))}
        </div>
        <div className="card p-3 max-h-[560px] overflow-y-auto">
          <p className="label mb-2">Commentary</p>
          {feed.length === 0 ? (
            <p className="text-sm text-muted">Press “Kick off” to start the match.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {feed.map((f) => (
                <li key={f.key} className={`flex gap-2 ${f.kind === "goal" ? "font-semibold text-accent" : f.kind === "red" ? "text-neg" : f.kind === "whistle" ? "label" : ""}`}>
                  <span className="num text-muted w-10 shrink-0">{f.minute}</span>
                  {f.side && <span className="mt-1.5 h-2 w-2 rounded-full shrink-0" style={{ background: f.side === "home" ? colours.home : colours.away }} />}
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <div>
      <p className="label mb-1">{label}</p>
      <div className="flex flex-col gap-1">
        {options.map((o) => (
          <button key={o} onClick={() => onChange(o)} className={`btn justify-center text-xs capitalize ${o === value ? "btn-primary" : ""}`}>{o}</button>
        ))}
      </div>
    </div>
  );
}

/** Copy every on-pitch player's position from the engine into the dot map. */
function syncDots(s: MatchState, map: Map<string, Dot>) {
  const seen = new Set<string>();
  for (const t of [s.home, s.away]) {
    for (const p of t.pitch) {
      seen.add(p.id);
      const d = map.get(p.id);
      if (d) { d.x = p.x; d.y = p.y; }
      else map.set(p.id, { id: p.id, side: t.side, x: p.x, y: p.y, px: p.x, py: p.y });
    }
  }
  for (const id of [...map.keys()]) if (!seen.has(id)) map.delete(id);
}

/** Kit colours: home primary; away primary unless it clashes, then away secondary. */
function kitColours(home: Club, away: Club) {
  const h = home.colors.primary;
  let a = away.colors.primary;
  if (colourDistance(h, a) < 120) a = away.colors.secondary;
  if (colourDistance(h, a) < 120) a = "#f2f2f2";
  return { home: h, away: a };
}

function colourDistance(a: string, b: string): number {
  const pa = hex(a);
  const pb = hex(b);
  return Math.sqrt((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2 + (pa[2] - pb[2]) ** 2);
}

function hex(c: string): [number, number, number] {
  const m = c.replace("#", "");
  const v = m.length === 3 ? m.split("").map((x) => x + x).join("") : m.padEnd(6, "0");
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function draw(
  canvas: HTMLCanvasElement | null,
  dots: Map<string, Dot>,
  ball: { x: number; y: number; px: number; py: number },
  t: number,
  colours: { home: string; away: string } | null,
  s: MatchState | null,
) {
  if (!canvas || !colours || !s) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const px = (x: number) => 25 + (x / 100) * (W - 50);
  const py = (y: number) => 25 + (y / 100) * (H - 50);

  // Grass with mowing stripes.
  ctx.fillStyle = "#1d6a3d";
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 12; i++) {
    if (i % 2) continue;
    ctx.fillStyle = "rgba(255,255,255,0.035)";
    ctx.fillRect(px((i * 100) / 12), 0, (W - 50) / 12, H);
  }
  // Markings.
  ctx.strokeStyle = "rgba(238,243,236,0.6)";
  ctx.lineWidth = 2;
  ctx.strokeRect(px(0), py(0), px(100) - px(0), py(100) - py(0));
  ctx.beginPath(); ctx.moveTo(px(50), py(0)); ctx.lineTo(px(50), py(100)); ctx.stroke();
  ctx.beginPath(); ctx.arc(px(50), py(50), (9.15 / 105) * (W - 50), 0, Math.PI * 2); ctx.stroke();
  for (const side of [0, 1]) {
    const x0 = side ? 100 - 15.7 : 0;
    ctx.strokeRect(px(x0), py(20.3), px(15.7) - px(0), py(79.7) - py(20.3));
    const x1 = side ? 100 - 5.2 : 0;
    ctx.strokeRect(px(x1), py(36.8), px(5.2) - px(0), py(63.2) - py(36.8));
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillRect(side ? px(100) : px(0) - 8, py(44.6), 8, py(55.4) - py(44.6));
  }

  // Players.
  const carrier = s.carrierId;
  for (const d of dots.values()) {
    const e = ease(t);
    const x = d.px + (d.x - d.px) * e;
    const y = d.py + (d.y - d.py) * e;
    ctx.beginPath();
    ctx.arc(px(x), py(y), 11, 0, Math.PI * 2);
    ctx.fillStyle = d.side === "home" ? colours.home : colours.away;
    ctx.fill();
    ctx.lineWidth = d.id === carrier ? 3 : 1.5;
    ctx.strokeStyle = d.id === carrier ? "#FF6B2C" : "rgba(0,0,0,0.55)";
    ctx.stroke();
  }

  // Ball and its shadow.
  const e = ease(t);
  const bx = ball.px + (ball.x - ball.px) * e;
  const by = ball.py + (ball.y - ball.py) * e;
  const lift = Math.sin(Math.PI * t) * Math.min(14, Math.hypot(ball.x - ball.px, ball.y - ball.py) * 0.5);
  ctx.beginPath();
  ctx.ellipse(px(bx), py(by) + 3, 6, 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(px(bx), py(by) - lift, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "#111";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Action caption.
  if (s.lastAction?.text) {
    ctx.font = "600 20px 'Barlow Condensed', sans-serif";
    ctx.fillStyle = "rgba(14,26,20,0.75)";
    const text = shortCaption(s.lastAction.text);
    const w = ctx.measureText(text).width + 20;
    ctx.fillRect(W / 2 - w / 2, H - 46, w, 30);
    ctx.fillStyle = "#EEF3EC";
    ctx.textAlign = "center";
    ctx.fillText(text, W / 2, H - 25);
    ctx.textAlign = "start";
  }
}

function shortCaption(text: string): string {
  return text.length > 70 ? text.slice(0, 67) + "…" : text;
}

