/**
 * Live 2D tactical view (Phase 5).
 *
 * The page runs the match engine itself, one step at a time, and draws every step on a
 * canvas: 22 dots, the ball, the scoreboard, the momentum bar and a commentary feed.
 * You can pause, change speed, skip to the end, and make substitutions or tactical
 * changes while paused. While the match plays, the assistant's suggestions (match/advice.ts) pop
 * up over the pitch without stopping it; "Substitute" pauses and opens the team screen
 * (components/SubPlanner.tsx) with the suggestion marked, for you to make or change. The match
 * pauses by itself when one of your players is injured. At full time the finished match goes to the worker, which
 * plays the rest of the day's fixtures and records everything.
 *
 * Animation: the engine moves in steps of a few game seconds. Between two steps every
 * dot and the ball glide from where they were to where they are now, so the motion is
 * smooth at any speed. At 1× a match lasts about five minutes; attacks in the box, shots and
 * penalties play slower, and a goal holds the picture for a moment. At 4× and 8× the
 * commentary keeps only chances, cards, goals and changes.
 */
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FORMATIONS, createMatch, finalConditions, finalize, liveRating, matchAdvice, matchMinute, reshape, setTactics, simulateToEnd, step, type Advice } from "../../engine/match";
import type { MatchState, Side, StepResult } from "../../engine/match/types";
import { matchContext, type SimulatedMatch } from "../../engine/season";
import { matchInput } from "../../engine/sim-adapter";
import type { Club, MatchEvent, Tactics } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty } from "../components/bits";
import { colourDistance, hexRgb, kits, matchWash } from "../lib/theme";
import { FullTime } from "../components/FullTime";
import { KickIntro } from "../components/KickIntro";
import { GoalList, isGoal } from "../components/GoalList";
import { crowd, roar, whistle } from "../lib/sound";
import { Director } from "../commentary/director";
import { Commentary, commentaryOn, setCommentaryOn } from "../commentary/player";
import { SubPlanner } from "../components/SubPlanner";
import { CAMERAS, matchCamera, matchView, setMatchCamera, setMatchView, webglOk, type CameraMode, type MatchView } from "../lib/matchView";
import type { CastMember } from "../match3d/director";

/** The 3D view and three.js load only when someone watches in 3D. */
const Match3D = lazy(() => import("../match3d/Match3D"));

/** Game seconds that pass per real second at 1× (90 minutes ≈ 5 minutes). */
const BASE_RATE = 18;
const SPEEDS = [1, 2, 4, 8] as const;
type Speed = (typeof SPEEDS)[number];

/** Big moments: how fast they play at each speed, and how long a goal holds the picture. */
const MOMENTS = {
  /** Speed multiplier during a big moment: 1× plays at 60%, faster speeds at half speed. */
  rate: (speed: Speed) => (speed === 1 ? 0.6 : speed / 2),
  /** Real seconds the picture stays still after a goal. */
  goalHold: (speed: Speed) => (speed <= 2 ? 2 : 1),
  /** Points of the ball's recent path drawn behind it. */
  trail: 8,
};
const BIG_ACTIONS = new Set(["shot", "header", "penalty", "through_ball", "cross"]);

/** Pop-up suggestions: how many show at once, and how many game minutes one stays up. */
const TOASTS = { max: 2, minutes: 10 };
/** How long the full-time whistle and score show before the match report opens. */
const FULL_TIME_MS = 2800;

/** One pop-up per player and reason (a sub) or per change (tactics): it doesn't come back. */
const adviceKey = (a: Advice) => (a.sub ? `sub|${a.sub.outId}|${a.urgency}` : `t|${a.id}|${a.title}`);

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

  const [paused, setPausedState] = useState(true);
  // Read by the 3D view between two renders: a step that pauses (half time, an injury) stops it at once.
  const pausedNow = useRef(true);
  const setPaused = useCallback((v: boolean | ((p: boolean) => boolean)) => {
    setPausedState((p) => {
      const next = typeof v === "function" ? v(p) : v;
      pausedNow.current = next;
      return next;
    });
    if (typeof v === "boolean") pausedNow.current = v;
  }, []);
  const [speed, setSpeed] = useState<Speed>(1);
  const speedRef = useRef<Speed>(1);
  speedRef.current = speed;
  const [hover, setHover] = useState<{ id: string; left: number; top: number } | null>(null);
  const bigMoment = useRef(false); // the step being animated is a big moment
  const holdUntil = useRef(0); // performance.now() until which the picture holds after a goal
  const trail = useRef<{ x: number; y: number }[]>([]);
  const [, setFrame] = useState(0); // forces the scoreboard to re-render
  const [feed, setFeed] = useState<{ key: number; minute: string; text: string; side: Side | null; kind: string }[]>([]);
  const [panel, setPanel] = useState<"subs" | "tactics" | null>(null);
  const [focus, setFocus] = useState<Advice | null>(null);
  const [toasts, setToasts] = useState<{ key: string; advice: Advice; until: number }[]>([]);
  const seenAdvice = useRef(new Set<string>());
  const adviceMinute = useRef(-1);
  const [message, setMessage] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [fullTimeShown, setFullTimeShown] = useState(false);
  const [intro, setIntro] = useState(true); // the kick at the screen, before the match
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const finishRef = useRef<(() => Promise<void>) | null>(null);
  const dots = useRef(new Map<string, Dot>());
  const ball = useRef({ x: 50, y: 50, px: 50, py: 50 });
  const tickProgress = useRef(1); // 0..1 through the current step's animation
  const tickLength = useRef(1); // game seconds the current step lasts
  const feedKey = useRef(0);
  // 2D board or 3D view, and the 3D camera: this device's preference, changeable during the match.
  const [view, setView] = useState<MatchView>(() => matchView());
  const [cam, setCam] = useState<CameraMode>(() => matchCamera());
  const [side, setSide] = useState<"feed" | "stats" | "lineups">("feed"); // the tab shown on a phone
  const [jump, setJump] = useState(0); // bumped when the match jumps, so the 3D players take their spots
  // Full screen, in 2D or 3D: the browser's own where it has one, else the pitch fills the page.
  const stageRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const leaveFull = useCallback(async () => {
    setFull(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
  }, []);
  const toggleFull = async () => {
    if (full) return leaveFull();
    setFull(true);
    try { await stageRef.current?.requestFullscreen?.(); } catch { /* the page-filling view does instead */ }
  };
  useEffect(() => {
    const left = () => { if (!document.fullscreenElement) setFull(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    document.addEventListener("fullscreenchange", left);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("fullscreenchange", left); window.removeEventListener("keydown", esc); };
  }, []);

  const home = fixture ? world.clubs[fixture.homeId] : null;
  const away = fixture ? world.clubs[fixture.awayId] : null;
  const colours = useMemo(() => (home && away ? kitColours(home, away) : null), [home, away]);
  // The commentators: the director picks what to say, the player says it (src/ui/commentary).
  const voice = useRef<{ director: Director; player: Commentary } | null>(null);
  if (!voice.current && home && away) {
    voice.current = {
      director: new Director({ homeClub: home.id, awayClub: away.id, speed: 1 }),
      player: new Commentary(
        (id) => { const p = world.players[id]; return p ? { name: p.name, nationality: p.nationality } : null; },
        (id) => world.clubs[id]?.shortName ?? null,
      ),
    };
  }
  const [talk, setTalk] = useState(commentaryOn);
  useEffect(() => {
    const v = voice.current, s = stateRef.current;
    if (!v || !s || !home || !away) return;
    void v.player.prepare([...s.home.players, ...s.away.players].map((p) => p.id), [home.id, away.id]);
    return () => { v.player.dispose(stateRef.current?.phase === "full_time"); crowd(null); };
    // Once for the match.
  }, []);
  useEffect(() => { voice.current?.director.setSpeed(speed); }, [speed]);
  const hush = () => voice.current?.player.hush();
  // Shirt numbers, for the dots.
  const numbers = useMemo(() => {
    const out = new Map<string, number>();
    const s = stateRef.current;
    if (s) for (const p of [...s.home.players, ...s.away.players]) {
      const n = world.players[p.id]?.shirtNumber;
      if (n != null) out.set(p.id, n);
    }
    return out;
  }, [world.players]);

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
  const advance = useCallback((): StepResult | null => {
    const s = stateRef.current;
    if (!s || s.phase === "full_time") return null;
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
    bigMoment.current = (!!res.action && BIG_ACTIONS.has(res.action.type)) || inBox(s.ball.x, s.ball.y);
    if (res.events.some(isGoal)) holdUntil.current = performance.now() + MOMENTS.goalHold(speedRef.current) * 1000;
    if (voice.current) voice.current.player.say(voice.current.director.step(s, res));
    if (commentaryOn()) {
      crowd(bigMoment.current ? 0.8 : 0.3);
      if (res.events.some(isGoal)) roar(4);
    }
    const quiet = speedRef.current >= 4; // at 4× and 8× keep only the key moments
    const items = res.events
      .map((e) => {
        const d = describe(e);
        return d ? { minute: e.addedTime ? `${e.minute}+${e.addedTime}'` : `${e.minute}'`, side: e.side, ...d } : null;
      })
      .filter((x): x is NonNullable<typeof x> => !!x);
    if (!quiet && items.length === 0 && res.action && (res.action.type === "shot" || res.action.type === "header" || res.action.type === "through_ball" || res.action.type === "cross") && res.action.text) {
      const mm = matchMinute(s);
      items.push({ minute: mm.added ? `${mm.minute}+${mm.added}'` : `${mm.minute}'`, side: res.action.side, text: res.action.text, kind: "play" });
    }
    pushFeed(items);
    // One of the user's players is hurt: stop so the change can be made at once.
    const hurt = res.events.find((e) => e.type === "injury" && e.side === userSide);
    if (hurt) {
      setPaused(true);
      setPanel("subs");
      setFocus(userSide ? matchAdvice(s, userSide).find((a) => a.sub?.outId === hurt.playerId) ?? null : null);
      setMessage(`${name(hurt.playerId)} is injured. Paused: choose who replaces him below.`);
    }
    // Once a game minute, new suggestions pop up without stopping the match.
    const minuteNow = matchMinute(s).minute + (s.half === 2 ? 100 : 0);
    if (userSide && !hurt && minuteNow !== adviceMinute.current) {
      adviceMinute.current = minuteNow;
      const fresh = matchAdvice(s, userSide).filter((a) => a.urgency < 3 && !seenAdvice.current.has(adviceKey(a)));
      if (fresh.length) {
        for (const a of fresh) seenAdvice.current.add(adviceKey(a));
        setToasts((ts) => [...fresh.map((a) => ({ key: adviceKey(a), advice: a, until: s.elapsed + TOASTS.minutes * 60 })), ...ts]);
      }
    }
    // step() moves the phase on, which TypeScript can't see, so read it afresh.
    const phase: string = s.phase;
    if (phase === "half_time") {
      setPaused(true);
      whistle("halftime");
      crowd(commentaryOn() ? 0.1 : null);
    }
    if (phase === "full_time") {
      setPaused(true);
      setFinished(true);
      crowd(null);
    }
    return res;
  }, [describe, pushFeed, userSide, name]);

  /** The 3D view asks for the next step once it has acted out the last; it needs the set piece that was waiting. */
  const next3d = useCallback(() => {
    const s = stateRef.current;
    if (!s || s.phase === "full_time" || pausedNow.current) return null;
    const restart = s.restart;
    const res = advance();
    if (res) setFrame((f) => (f + 1) % 1_000_000);
    return res ? { action: res.action, events: res.events, restart } : null;
  }, [advance]);

  const cast = useCallback((id: string): CastMember | null => {
    const s = stateRef.current;
    const p = s ? [...s.home.players, ...s.away.players].find((x) => x.id === id) : null;
    if (!p) return null;
    const full = world.players[id]?.name ?? p.name;
    return { id, side: p.side, name: full, short: full.split(" ").slice(-1)[0], num: String(numbers.get(id) ?? ""), keeper: p.role === "GK" || (p.role == null && p.positions[0] === "GK"), pace: p.attrs.pace };
  }, [world.players, numbers]);

  const kits3d = useMemo(() => {
    if (!home || !away || !colours) return null;
    const kit = (shirt: string, shorts: string, keeper: string) => ({ shirt, shorts, ink: inkOn(shirt), keeper });
    return { home: kit(colours.home, colours.homeShorts, colours.homeKeeper), away: kit(colours.away, colours.awayShorts, colours.awayKeeper) };
  }, [home, away, colours]);

  const changeView = (v: MatchView) => {
    const s = stateRef.current;
    if (v === "2d" && s) {
      // Back to the board: the dots start where the engine has everyone now.
      syncDots(s, dots.current);
      for (const d of dots.current.values()) { d.px = d.x; d.py = d.y; }
      ball.current = { x: s.ball.x, y: s.ball.y, px: s.ball.x, py: s.ball.y };
      tickProgress.current = 1;
    }
    setView(v);
    setMatchView(v);
  };
  const changeCam = (c: CameraMode) => {
    setCam(c);
    setMatchCamera(c);
  };

  // Initial positions.
  useEffect(() => {
    const s = stateRef.current;
    if (!s) return;
    syncDots(s, dots.current);
    for (const d of dots.current.values()) { d.px = d.x; d.py = d.y; }
    ball.current = { x: s.ball.x, y: s.ball.y, px: s.ball.x, py: s.ball.y };
    setFrame((f) => f + 1);
  }, []);

  // The animation loop (the 2D board; the 3D view runs its own).
  useEffect(() => {
    if (view === "3d") return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      if (s && !paused && s.phase !== "full_time" && now >= holdUntil.current) {
        const rate = bigMoment.current ? MOMENTS.rate(speed) : speed;
        tickProgress.current += (dt * BASE_RATE * rate) / tickLength.current;
        let guard = 0;
        while (tickProgress.current >= 1 && guard++ < 20) {
          const carry = tickProgress.current - 1;
          if (!advance()) break;
          tickProgress.current = Math.min(carry, 0.999);
          if (stateRef.current?.phase === "half_time" || stateRef.current?.phase === "full_time") break;
        }
        setFrame((f) => (f + 1) % 1_000_000);
      }
      draw(canvasRef.current, dots.current, ball.current, Math.min(1, tickProgress.current), colours, stateRef.current, numbers, trail.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [paused, speed, advance, colours, numbers, view]);

  // Full time: the whistle and the final score, then the match is saved and the report opens.
  useEffect(() => {
    if (!finished) return;
    void leaveFull();
    setFullTimeShown(true);
    whistle("fulltime");
    const timer = window.setTimeout(() => void finishRef.current?.(), FULL_TIME_MS);
    return () => window.clearTimeout(timer);
  }, [finished]);

  if (!fixture || !home || !away || !colours) return <Empty>Match not found.</Empty>;
  if (fixture.result) return <Empty>This match has already been played.</Empty>;
  const s = stateRef.current!;
  const mm = matchMinute(s);
  const clock = s.phase === "full_time" ? "FT" : s.phase === "half_time" ? "HT" : `${mm.minute}${mm.added ? `+${mm.added}` : ""}'`;
  const myTeam = userSide ? s[userSide] : null;

  const skip = () => {
    hush();
    crowd(null);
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
    setJump((j) => j + 1);
  };

  const finish = async () => {
    const watched: SimulatedMatch = { result: finalize(s), lineups: lineupsRef.current!, conditions: finalConditions(s) };
    const saved = await run({ type: "playUserMatch", fixtureId: fixture.id, watched }).catch(() => null);
    if (saved) navigate(`/match/${fixture.id}`);
    else setFullTimeShown(false); // the error shows above; the Match report button tries again
  };
  finishRef.current = finish;

  /** The team screen's changes, made together: a new formation first, then the moves. */
  const applyPlan = (plan: { playerId: string; slot: number }[], formation: Tactics["formation"]) => {
    if (!userSide) return { ok: false, reason: "Not your match." };
    const before = s[userSide].tactics;
    const seats = s[userSide].pitch.map((p) => ({ playerId: p.id, slot: p.slot }));
    const reshaped = formation !== before.formation;
    if (reshaped) setTactics(s, userSide, { ...before, formation });
    const r = reshape(s, userSide, plan);
    if (!r.ok) {
      // Nothing changes: back to the old shape and spots.
      if (reshaped) {
        setTactics(s, userSide, before);
        reshape(s, userSide, seats);
      }
      return r;
    }
    const subs = r.subs ?? [];
    setMessage((reshaped ? `Now ${formation}. ` : "") + (subs.length ? subs.map((x) => `${name(x.inId)} on for ${name(x.outId)}`).join(", ") + "." : reshaped ? "" : "Positions changed."));
    setPanel(null);
    setFocus(null);
    syncDots(s, dots.current);
    setFrame((f) => f + 1);
    return r;
  };

  const changeTactics = (patch: Partial<Tactics>) => {
    if (!userSide) return;
    const next = { ...s[userSide].tactics, ...patch };
    setTactics(s, userSide, next);
    setMessage("Tactics updated.");
    setFrame((f) => f + 1);
  };

  const advice = userSide && !finished ? matchAdvice(s, userSide) : [];
  const subAdvice = advice.filter((a) => a.sub);
  const tacticAdvice = advice.filter((a) => a.tactics);
  const takeAdvice = (a: Advice) => {
    if (a.tactics) changeTactics(a.tactics);
  };
  // Pop-ups still worth showing: not timed out, the player still on, the match not over.
  const liveToasts = finished || !myTeam ? [] : toasts
    .filter((x) => x.until > s.elapsed && (!x.advice.sub || myTeam.pitch.some((p) => p.id === x.advice.sub!.outId)))
    .sort((x, y) => y.advice.urgency - x.advice.urgency)
    .slice(0, TOASTS.max);
  const dismiss = (key: string) => setToasts((ts) => ts.filter((x) => x.key !== key));
  const openFromToast = (a: Advice) => {
    setPaused(true);
    if (a.sub) { setFocus(a); setPanel("subs"); } else setPanel("tactics");
    dismiss(adviceKey(a));
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      {intro && userSide && <KickIntro club={world.clubs[world.meta.userClubId]} shirt={colours[userSide]} onDone={() => setIntro(false)} />}
      {fullTimeShown && <FullTime home={home} away={away} homeGoals={s.home.goals} awayGoals={s.away.goals} />}
      <div className="grid gap-3 content-start">
        {/* Scoreboard: stays in view under the top bar while the page scrolls */}
        <div className="card px-4 py-3 sticky z-20 shadow-lg shadow-black/40"
          style={{ top: "calc(var(--header-h, 0px) + 8px)", backgroundColor: "var(--color-card)", backgroundImage: matchWash(colours.home, colours.away) }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span className="h-8 w-1.5 rounded" style={{ background: colours.home }} />
            <ClubBadge club={home} size={36} />
            <span className="font-display text-2xl font-bold truncate"><span className="sm:hidden">{home.abbrev}</span><span className="hidden sm:inline">{home.shortName}</span></span>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <span className="num text-4xl sm:text-5xl font-bold">{s.home.goals}</span>
            <span className={`num rounded px-2 py-1 text-lg font-bold ${s.phase === "full_time" ? "bg-raised" : "bg-accent text-on-accent"}`}>{clock}</span>
            <span className="num text-4xl sm:text-5xl font-bold">{s.away.goals}</span>
          </div>
          <div className="flex items-center gap-3 min-w-0 flex-row-reverse">
            <span className="h-8 w-1.5 rounded" style={{ background: colours.away }} />
            <ClubBadge club={away} size={36} />
            <span className="font-display text-2xl font-bold truncate"><span className="sm:hidden">{away.abbrev}</span><span className="hidden sm:inline">{away.shortName}</span></span>
          </div>
        </div>
        </div>
        {/* Who scored and who set it up, under each side */}
        {s.events.some(isGoal) && (
          <div className="card px-4 py-3 grid grid-cols-2 gap-4">
            <GoalList events={s.events} side="home" name={name} />
            <GoalList events={s.events} side="away" name={name} align="right" />
          </div>
        )}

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

        {/* The pitch and the controls: one block that can go full screen, in 2D or 3D. */}
        <div ref={stageRef} className={full ? "fixed inset-0 z-50 flex flex-col gap-2 bg-bg p-2 sm:p-3" : "grid gap-3"}>
        <div className={`relative ${full ? "flex-1 min-h-0 grid place-items-center" : ""}`}>
          {view === "3d" && kits3d ? (
            <div className={`w-full overflow-hidden rounded-lg border border-line-strong bg-pitch ${full ? "h-full" : "aspect-[105/68]"}`}>
              <Suspense fallback={<p className="grid h-full place-items-center text-sm text-muted">Loading the 3D view…</p>}>
                <Match3D state={s} paused={paused || intro} speed={speed} camera={cam} kits={kits3d} crowd={[colours.home, colours.away]} cast={cast} next={next3d} resetKey={jump} />
              </Suspense>
            </div>
          ) : (
            <canvas
              ref={canvasRef}
              width={1050}
              height={680}
              className={`rounded-lg border border-line-strong bg-pitch ${full ? "max-h-full max-w-full" : "w-full"}`}
              style={full ? { aspectRatio: "105 / 68", height: "100%", width: "auto" } : undefined}
              onMouseMove={(e) => setHover(dotAt(e, canvasRef.current, dots.current, tickProgress.current))}
              onClick={(e) => setHover(dotAt(e, canvasRef.current, dots.current, tickProgress.current))}
              onMouseLeave={() => setHover(null)}
            />
          )}
          {hover && view === "2d" && <DotInfo s={s} id={hover.id} left={hover.left} top={hover.top} />}
          {/* The score in full screen, where the scoreboard above is out of sight */}
          {full && (
            <div className="absolute left-2 top-2 z-20 flex items-center gap-2 rounded-md bg-bg/85 px-2.5 py-1 font-display text-lg font-bold">
              <span className="h-4 w-1 rounded" style={{ background: colours.home }} />{home.abbrev}
              <span className="num">{s.home.goals}–{s.away.goals}</span>{away.abbrev}
              <span className="h-4 w-1 rounded" style={{ background: colours.away }} />
              <span className="num ml-1 text-sm text-muted">{clock}</span>
            </div>
          )}
          {/* View, camera and full screen, top right of the pitch */}
          <div className="absolute right-2 top-2 z-20 flex items-center gap-1.5">
            {webglOk() && (
              <div className="seg shadow-md shadow-black/40" role="group" aria-label="Match view">
                {(["2d", "3d"] as const).map((v) => (
                  <button key={v} aria-pressed={view === v} onClick={() => changeView(v)}>{v.toUpperCase()}</button>
                ))}
              </div>
            )}
            {view === "3d" && (
              <select aria-label="Camera" className="rounded-md bg-raised border border-line-strong px-2 py-[0.35rem] text-sm shadow-md shadow-black/40" value={cam} onChange={(e) => changeCam(e.target.value as CameraMode)}>
                {CAMERAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            )}
            <button className="btn px-2 py-[0.35rem] shadow-md shadow-black/40" aria-pressed={full} title={full ? "Leave full screen" : "Full screen"} aria-label={full ? "Leave full screen" : "Full screen"} onClick={toggleFull}>
              <FullIcon on={full} />
            </button>
          </div>
          {liveToasts.length > 0 && (
            <div className="absolute right-2 top-12 z-20 grid w-[min(320px,80%)] gap-2">
              {liveToasts.map(({ key, advice: a }) => (
                <div key={key} className="rounded-md border border-line-strong bg-raised/95 p-2.5 shadow-lg">
                  <div className="flex gap-2">
                    <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${urgencyDot(a.urgency)}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug">{a.title}</p>
                      <p className="text-xs text-muted leading-snug">{a.reason}</p>
                    </div>
                    <button className="self-start text-muted hover:text-text px-1" title="Dismiss" onClick={() => dismiss(key)}>✕</button>
                  </div>
                  <div className="mt-2 flex justify-end">
                    <button className="btn btn-primary text-xs" onClick={() => openFromToast(a)}>{a.sub ? "Substitute" : "Tactics"}</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Controls, on one line */}
        <div className="card flex flex-nowrap items-center gap-2 overflow-x-auto px-3 py-2">
          {!finished ? (
            <>
              <button className="btn btn-primary w-24 shrink-0 justify-center" onClick={() => {
                if (paused && (s.tick === 0 || s.phase === "half_time")) whistle("kickoff");
                if (!paused) { hush(); crowd(talk ? 0.1 : null); }
                setPaused((p) => !p);
              }}>
                {paused ? (s.phase === "half_time" ? "2nd half" : s.tick === 0 ? "Kick off" : "Play") : "Pause"}
              </button>
              <div className="seg shrink-0" role="group" aria-label="Speed">
                {SPEEDS.map((x) => (
                  <button key={x} className="num" aria-pressed={x === speed} onClick={() => setSpeed(x)}>{x}×</button>
                ))}
              </div>
              <button className={`btn shrink-0 whitespace-nowrap ${talk ? "btn-primary" : ""}`} aria-pressed={talk}
                title={talk ? "Commentary and crowd on: click to turn off" : "Commentary and crowd off: click to turn on"}
                onClick={() => { const on = !talk; setTalk(on); setCommentaryOn(on); if (!on) { hush(); crowd(null); } }}>
                Commentary
              </button>
              <button className="btn ml-auto shrink-0 whitespace-nowrap" onClick={skip}>Skip to end</button>
              {userSide && (
                <>
                  <button className={`btn shrink-0 whitespace-nowrap ${panel === "subs" ? "btn-primary" : ""}`} onClick={() => { if (full) void leaveFull(); hush(); setPaused(true); setFocus(null); setPanel(panel === "subs" ? null : "subs"); }}>
                    Subs {myTeam ? `${myTeam.subsUsed}/${s.maxSubs}` : ""}
                    {subAdvice.length > 0 && <TipCount advice={subAdvice} />}
                  </button>
                  <button className={`btn shrink-0 whitespace-nowrap ${panel === "tactics" ? "btn-primary" : ""}`} onClick={() => { if (full) void leaveFull(); hush(); setPaused(true); setPanel(panel === "tactics" ? null : "tactics"); }}>
                    Tactics
                    {tacticAdvice.length > 0 && <TipCount advice={tacticAdvice} />}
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
        </div>
        {message && <p className="text-sm text-muted">{message}</p>}

        {panel === "subs" && userSide && myTeam && !finished && (
          <SubPlanner
            key={myTeam.subsUsed}
            s={s} side={userSide} advice={subAdvice} focus={focus} onFocus={setFocus}
            onConfirm={applyPlan} onCancel={() => { setPanel(null); setFocus(null); setMessage(null); }}
          />
        )}

        {panel === "tactics" && userSide && myTeam && !finished && (
          <div className="card p-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="col-span-2 md:col-span-4">
              <Suggestions advice={tacticAdvice} empty="No tactical change suggested right now." onTake={takeAdvice} />
            </div>
            <div className="col-span-2 md:col-span-4 flex items-center gap-2 text-sm">
              <span className="label">Formation</span>
              <select className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm num" value={myTeam.tactics.formation} onChange={(e) => changeTactics({ formation: e.target.value as Tactics["formation"] })}>
                {(Object.keys(FORMATIONS) as Tactics["formation"][]).map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <span className="text-xs text-muted">Players move to their best spots in the new shape. Use Subs to place them yourself.</span>
            </div>
            <Choice label="Mentality" value={myTeam.tactics.mentality} options={["defensive", "balanced", "attacking"]} onChange={(v) => changeTactics({ mentality: v as Tactics["mentality"] })} />
            <Choice label="Pressing" value={myTeam.tactics.pressing} options={["low", "medium", "high"]} onChange={(v) => changeTactics({ pressing: v as Tactics["pressing"] })} />
            <Choice label="Tempo" value={myTeam.tactics.tempo} options={["slow", "normal", "fast"]} onChange={(v) => changeTactics({ tempo: v as Tactics["tempo"] })} />
            <Choice label="Width" value={myTeam.tactics.width} options={["narrow", "normal", "wide"]} onChange={(v) => changeTactics({ width: v as Tactics["width"] })} />
          </div>
        )}
      </div>

      {/* Feed, stats and line-ups: a column beside the pitch on a wide screen, tabs on a phone */}
      <div className="grid gap-3 content-start">
        <div className="seg xl:hidden w-full" role="tablist" aria-label="Match details">
          {(["feed", "stats", "lineups"] as const).map((t) => (
            <button key={t} role="tab" className="flex-1" aria-pressed={side === t} aria-selected={side === t} onClick={() => setSide(t)}>
              {t === "feed" ? "Feed" : t === "stats" ? "Stats" : "Line-ups"}
            </button>
          ))}
        </div>
        <div className={`card p-3 ${side === "stats" ? "" : "hidden xl:block"}`}>
          <p className="label mb-2">Live stats</p>
          <LiveStats s={s} colours={colours} />
        </div>
        <div className={`card p-3 max-h-[560px] overflow-y-auto ${side === "feed" ? "" : "hidden xl:block"}`}>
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
        <div className={`card p-3 ${side === "lineups" ? "" : "hidden xl:block"}`}>
          <p className="label mb-2">Line-ups</p>
          <div className="grid grid-cols-2 gap-3">
            {(["home", "away"] as const).map((sd) => <LineupList key={sd} s={s} side={sd} numbers={numbers} colour={colours[sd]} />)}
          </div>
        </div>
      </div>
    </div>
  );
}

const urgencyDot = (u: Advice["urgency"]) => (u === 3 ? "bg-neg" : u === 2 ? "bg-accent" : "bg-dim");

/** The assistant's suggestions: what to change, why, and a button that makes the change. */
function Suggestions({ advice, empty, onTake }: { advice: Advice[]; empty: string; onTake: (a: Advice) => void }) {
  return (
    <div className="md:col-span-2 rounded border border-line p-3">
      <p className="label mb-2">Assistant's suggestions</p>
      {advice.length === 0 ? (
        <p className="text-sm text-muted">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {advice.map((a) => (
            <li key={a.id} className="flex gap-2">
              <span className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${urgencyDot(a.urgency)}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{a.title}</p>
                <p className="text-xs text-muted">{a.reason}</p>
              </div>
              <button className="btn text-xs self-start shrink-0" onClick={() => onTake(a)}>Apply</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The match so far in numbers, each row a bar split in the two kit colours. */
function LiveStats({ s, colours }: { s: MatchState; colours: Colours }) {
  const secs = s.home.possessionSeconds + s.away.possessionSeconds;
  const poss = secs ? Math.round((100 * s.home.possessionSeconds) / secs) : 50;
  const rows: [string, number, number, (v: number) => string][] = [
    ["Possession", poss, 100 - poss, (v) => `${v}%`],
    ["Shots", s.home.shots, s.away.shots, String],
    ["On target", s.home.shotsOnTarget, s.away.shotsOnTarget, String],
    ["xG", s.home.xg, s.away.xg, (v) => v.toFixed(2)],
    ["Passes", s.home.passes, s.away.passes, String],
    ["Corners", s.home.corners, s.away.corners, String],
    ["Fouls", s.home.fouls, s.away.fouls, String],
    ["Yellow cards", s.home.yellow, s.away.yellow, String],
  ];
  return (
    <div className="grid gap-2">
      {rows.map(([l, h, a, f]) => {
        const share = h + a > 0 ? h / (h + a) : 0.5;
        return (
          <div key={l}>
            <div className="flex justify-between text-sm num"><span>{f(h)}</span><span className="text-muted">{l}</span><span>{f(a)}</span></div>
            <div className="mt-0.5 flex h-1.5 gap-0.5">
              <span className="rounded-l-full" style={{ width: `${share * 100}%`, background: colours.home }} />
              <span className="flex-1 rounded-r-full" style={{ background: colours.away }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** One side on the pitch now: shirt number, name, position and rating so far; cards and the bench used. */
function LineupList({ s, side, numbers, colour }: { s: MatchState; side: Side; numbers: Map<string, number>; colour: string }) {
  const t = s[side];
  const off = t.players.filter((p) => !t.pitch.includes(p) && p.enteredAt >= 0);
  return (
    <div className="min-w-0">
      <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold"><span className="h-3 w-1 rounded" style={{ background: colour }} />{side === "home" ? "Home" : "Away"}</p>
      <ul className="grid gap-0.5 text-xs">
        {t.pitch.map((p) => (
          <li key={p.id} className="flex items-center gap-1.5">
            <span className="num w-5 text-right text-muted">{numbers.get(p.id) ?? ""}</span>
            <span className="truncate flex-1">{p.name.split(" ").slice(-1)[0]}{p.yellow ? <span className="ml-1 inline-block h-2.5 w-1.5 rounded-[1px] bg-warn align-middle" title="Booked" /> : null}</span>
            <span className="text-dim">{p.role}</span>
            <span className="num w-7 text-right">{liveRating(s, p).toFixed(1)}</span>
          </li>
        ))}
        {off.map((p) => (
          <li key={p.id} className="flex items-center gap-1.5 text-dim">
            <span className="num w-5 text-right">{numbers.get(p.id) ?? ""}</span>
            <span className="truncate flex-1 line-through decoration-1">{p.name.split(" ").slice(-1)[0]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Four corners going out (full screen) or in (leave it). */
function FullIcon({ on }: { on: boolean }) {
  const d = on ? "M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" : "M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5";
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d={d} /></svg>;
}

/** How many suggestions wait behind a button, red when one is urgent. */
function TipCount({ advice }: { advice: Advice[] }) {
  const urgent = advice.some((a) => a.urgency === 3);
  return <span className={`ml-1.5 rounded-full px-1.5 text-[11px] font-bold ${urgent ? "bg-neg text-white" : "bg-accent-soft text-accent"}`}>{advice.length}</span>;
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

/** Kit colours: home primary; away primary unless it clashes, then away secondary (theme.ts).
 *  Each goalkeeper wears a colour far from both outfield kits. */
function kitColours(home: Club, away: Club) {
  const { home: h, away: a, homeShorts, awayShorts } = kits(home.colors, away.colors);
  const keepers = ["#f4d03f", "#39d0a8", "#b26df2", "#1b1b1b", "#ff7ab6", "#7fd8ff"]
    .map((c) => ({ c, d: Math.min(colourDistance(c, h), colourDistance(c, a)) }))
    .sort((x, y) => y.d - x.d);
  return { home: h, away: a, homeShorts, awayShorts, homeKeeper: keepers[0].c, awayKeeper: keepers[1].c };
}
type Colours = ReturnType<typeof kitColours>;

/** Black or white text, whichever reads better on a colour. */
function inkOn(c: string): string {
  const [r, g, b] = hexRgb(c);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#111" : "#fff";
}

/** Inside either penalty area. */
function inBox(x: number, y: number): boolean {
  return (x <= 15.7 || x >= 84.3) && y >= 20.3 && y <= 79.7;
}

// Canvas layout shared by draw() and dotAt().
const PAD = 25;
const DOT = 14;

/** The dot under the pointer, with where to show its card (CSS pixels within the canvas box). */
function dotAt(
  e: React.MouseEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement | null, dots: Map<string, Dot>, t: number,
): { id: string; left: number; top: number } | null {
  if (!canvas) return null;
  const box = canvas.getBoundingClientRect();
  const scale = canvas.width / box.width;
  const cx = (e.clientX - box.left) * scale;
  const cy = (e.clientY - box.top) * scale;
  const e2 = ease(Math.min(1, t));
  let best: { id: string; d: number } | null = null;
  for (const d of dots.values()) {
    const x = PAD + ((d.px + (d.x - d.px) * e2) / 100) * (canvas.width - 2 * PAD);
    const y = PAD + ((d.py + (d.y - d.py) * e2) / 100) * (canvas.height - 2 * PAD);
    const dist = Math.hypot(x - cx, y - cy);
    if (dist <= DOT * 1.8 && (!best || dist < best.d)) best = { id: d.id, d: dist };
  }
  return best ? { id: best.id, left: e.clientX - box.left, top: e.clientY - box.top } : null;
}

/** A small card for the dot under the pointer: name, position, rating so far and fitness. */
function DotInfo({ s, id, left, top }: { s: MatchState; id: string; left: number; top: number }) {
  const p = s.home.pitch.find((x) => x.id === id) ?? s.away.pitch.find((x) => x.id === id);
  if (!p) return null;
  return (
    <div className="pointer-events-none absolute z-10 rounded border border-line-strong bg-raised px-2.5 py-1.5 text-xs shadow-lg" style={{ left: left + 14, top: top + 14 }}>
      <p className="font-semibold text-sm">{p.name}</p>
      <p className="num text-muted">
        {p.role} · rating {liveRating(s, p).toFixed(1)} · fitness {Math.round(p.condition)}%{p.yellow ? " · booked" : ""}
      </p>
    </div>
  );
}

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

function draw(
  canvas: HTMLCanvasElement | null,
  dots: Map<string, Dot>,
  ball: { x: number; y: number; px: number; py: number },
  t: number,
  colours: Colours | null,
  s: MatchState | null,
  numbers: Map<string, number>,
  trail: { x: number; y: number }[],
) {
  if (!canvas || !colours || !s) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const px = (x: number) => PAD + (x / 100) * (W - 2 * PAD);
  const py = (y: number) => PAD + (y / 100) * (H - 2 * PAD);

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

  // Players: kit colour (keepers in their own colour), shirt number inside, the ball carrier
  // ringed and named.
  const carrier = s.carrierId;
  const e = ease(t);
  const roles = new Map<string, { gk: boolean; name: string }>();
  for (const team of [s.home, s.away]) for (const p of team.pitch) roles.set(p.id, { gk: p.role === "GK", name: p.name });
  let carrierAt: { x: number; y: number; name: string } | null = null;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const d of dots.values()) {
    const x = px(d.px + (d.x - d.px) * e);
    const y = py(d.py + (d.y - d.py) * e);
    const info = roles.get(d.id);
    const fill = info?.gk ? (d.side === "home" ? colours.homeKeeper : colours.awayKeeper) : d.side === "home" ? colours.home : colours.away;
    ctx.beginPath();
    ctx.arc(x, y, DOT, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = d.id === carrier ? 3 : 1.5;
    ctx.strokeStyle = d.id === carrier ? "#FF6B2C" : "rgba(0,0,0,0.55)";
    ctx.stroke();
    const n = numbers.get(d.id);
    if (n != null) {
      ctx.font = "700 16px 'Barlow Condensed', sans-serif";
      ctx.fillStyle = inkOn(fill);
      ctx.fillText(String(n), x, y + 1);
    }
    if (d.id === carrier && info) carrierAt = { x, y, name: info.name };
  }
  if (carrierAt) {
    const label = carrierAt.name.split(" ").slice(-1)[0];
    ctx.font = "600 15px 'Barlow Condensed', sans-serif";
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = "rgba(14,26,20,0.7)";
    ctx.fillRect(carrierAt.x - w / 2, carrierAt.y - DOT - 22, w, 18);
    ctx.fillStyle = "#EEF3EC";
    ctx.fillText(label, carrierAt.x, carrierAt.y - DOT - 12);
  }
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";

  // Ball, with a fading trail of where it has just been, and its shadow.
  const bx = ball.px + (ball.x - ball.px) * e;
  const by = ball.py + (ball.y - ball.py) * e;
  const lift = Math.sin(Math.PI * t) * Math.min(14, Math.hypot(ball.x - ball.px, ball.y - ball.py) * 0.5);
  const lastPoint = trail[trail.length - 1];
  if (!lastPoint || Math.hypot(lastPoint.x - bx, lastPoint.y - by) > 0.8) {
    trail.push({ x: bx, y: by });
    if (trail.length > MOMENTS.trail) trail.shift();
  }
  for (let i = 0; i < trail.length; i++) {
    ctx.beginPath();
    ctx.arc(px(trail[i].x), py(trail[i].y), 2 + (3 * i) / trail.length, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${(0.35 * (i + 1)) / trail.length})`;
    ctx.fill();
  }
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

