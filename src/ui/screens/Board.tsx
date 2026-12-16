/**
 * The board: where you stand (the banner), what the board judges you on and how each is going (the
 * checklist), how its confidence and the fans' mood have moved through the season, and the time
 * you have earned or lost with it.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { attendanceFactor } from "../../engine/fans";
import { boardStanding, userManager, type BoardCheck, type NoteTone } from "../../engine/managers";
import { useWorld } from "../../game/GameContext";
import { Empty } from "../components/bits";
import { FormRow, nth } from "../components/HomeBits";
import { Figure, Slab } from "../components/kit";
import { PressLog } from "../components/Press";
import { targetWords } from "../lib/board";
import { Tip } from "../components/Tip";

/** Series colours, validated for colour-blind separation on the dark card (dataviz validator). */
const BOARD = "#4e9ff0";
const FANS = "#c98a2e";
const STATUS: Record<BoardCheck["status"], string> = { pos: "var(--color-pos)", warn: "var(--color-warn)", neg: "var(--color-neg)", info: "var(--color-line-strong)" };

export function BoardScreen() {
  const world = useWorld();
  const st = boardStanding(world);
  const me = userManager(world);
  if (!st || !me) return <Empty>No board to report to.</Empty>;
  const club = world.clubs[world.meta.userClubId];
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const colour = st.tone === "pos" ? "var(--color-pos)" : st.tone === "warn" ? "var(--color-warn)" : "var(--color-neg)";
  const summer = !world.meta.sackable ? "Sackings are off in this save."
    : st.summer < 0.1 ? "Safe: the board is happy with the season so far."
    : st.summer < 0.25 ? `Some doubt: about a ${Math.round(st.summer * 100)}% chance of a change.`
    : `At risk: about a ${Math.round(st.summer * 100)}% chance the board makes a change.`;
  const log = (world.boardLog ?? []).filter((x) => x.season === world.meta.season && x.clubId === world.meta.userClubId);
  // The log is kept on Mondays: today's standing ends the lines so they meet the numbers above.
  const fans = club.fans?.mood;
  if (log.length && log[log.length - 1].date < world.meta.date) {
    log.push({ season: world.meta.season, date: world.meta.date, confidence: st.confidence, fans: fans === undefined ? null : Math.round(fans), clubId: world.meta.userClubId });
  }
  const credit = [...st.groups.credit, ...st.groups.board];
  const worries = st.checks.filter((c) => c.status === "neg" || c.status === "warn").length;
  return (
    <div className="grid gap-8">
      <Tip id="board">What the board expects this season and how they rate you. A run of results below what your squad should take is what costs you.</Tip>
      <Slab club={club}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-4 sm:px-8">
          <h1 className="text-2xl uppercase tracking-wide">The board</h1>
          <Link to={`/manager/${me.id}`} className="text-sm font-semibold underline underline-offset-2">Your profile</Link>
        </div>
        <div className="slab-split grid grid-cols-2 pb-5 pt-2 md:grid-cols-[1.5fr_1fr_1fr_1.2fr]">
          <div className="col-span-2 px-6 py-2 sm:px-8 md:col-span-1">
            <p className="text-sm font-medium" style={{ color: "var(--slab-soft)" }}>Confidence</p>
            <p className="mt-1 flex flex-wrap items-center gap-x-3">
              <span className="num text-6xl font-extrabold leading-none tracking-tight">{st.confidence}</span>
              <span className="inline-block px-2 py-0.5 font-display text-xl font-bold uppercase" style={{ background: colour, color: "#0B0D0F" }}>{st.label}</span>
            </p>
          </div>
          <div className="px-6 py-2 sm:px-8">
            <Figure size="md" label="Target" value={st.expected ? nth(st.expected) : "–"}
              sub={st.expected && league ? `${st.expected > 1 ? "or higher, " : ""}${targetWords(st.expected, league)[0]}` : undefined} />
          </div>
          <div className="px-6 py-2 sm:px-8">
            <Figure size="md" label="Now" value={st.position ? nth(st.position) : "–"} sub={st.position ? `of ${st.n}` : undefined} />
          </div>
          <div className="col-span-2 px-6 py-2 sm:px-8 md:col-span-1">
            <p className="text-sm font-medium" style={{ color: "var(--slab-soft)" }}>Form</p>
            <div className="mt-2"><FormRow results={st.form} size={24} /></div>
            <p className="mt-2 text-sm" style={{ color: "var(--slab-soft)" }}>Your reputation <span className="num font-bold" style={{ color: "inherit" }}>{me.reputation}</span></p>
          </div>
        </div>
      </Slab>

      <section aria-labelledby="board-expects">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="board-expects" className="text-2xl">What the board expects</h2>
          <p className="text-sm">
            <span className="text-muted">{worries === 0 ? "Nothing worrying the board. " : `${worries} thing${worries > 1 ? "s" : ""} worrying the board. `}If the season ended today: </span>
            <span className="font-semibold">{summer}</span>
          </p>
        </div>
        <ul className="grid gap-px bg-line">
          {st.checks.map((c) => <Check key={c.key} c={c} st={st} relegation={league?.relegation ?? []} />)}
        </ul>
      </section>

      <section>
        <h2 className="mb-3 text-2xl">This season</h2>
        {log.length < 2
          ? <p className="bg-card px-4 py-3 text-sm text-muted">The board's confidence and the fans' mood are charted here from the second Monday of the season.</p>
          : <div className="bg-card px-4 py-4 sm:px-6"><SeasonChart log={log} /></div>}
      </section>

      {credit.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-2xl">Time on your side</h2>
            <span className="text-sm text-muted">What makes the board quicker or slower to act</span>
          </div>
          <ul className="grid gap-px bg-line md:max-w-3xl">
            {credit.map((r) => <Note key={r} text={r} tone={st.tones[r] ?? "info"} />)}
          </ul>
        </section>
      )}

      <PressLog />
    </div>
  );
}

type Standing = NonNullable<ReturnType<typeof boardStanding>>;

/** One line of the checklist: a coloured edge for how it stands, then what it is now, what the board wants, and why. */
function Check({ c, st, relegation }: { c: BoardCheck; st: Standing; relegation: number[] }) {
  const hash = useLocation().hash;
  const ref = useRef<HTMLLIElement>(null);
  // The fans' messages link to #fans.
  useEffect(() => { if (c.key === "fans" && hash === "#fans") ref.current?.scrollIntoView({ block: "start" }); }, [hash, c.key]);
  const world = useWorld();
  const club = world.clubs[world.meta.userClubId];
  const events = c.key === "fans" ? (club.fans?.events ?? []).slice(0, 3) : [];
  const seats = Math.round((attendanceFactor(club) - 1) * 100);
  return (
    <li ref={ref} id={c.key === "fans" ? "fans" : undefined} className="scroll-mt-28 bg-card" style={{ boxShadow: `inset 4px 0 0 ${STATUS[c.status]}` }}>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-3 pl-5 pr-4 sm:pr-5 md:grid-cols-[11rem_minmax(9rem,13rem)_minmax(9rem,12rem)_1fr] md:items-baseline">
        <div className="col-span-2 flex items-baseline justify-between gap-3 md:col-span-1 md:block">
          <h3 className="font-display text-lg font-bold">{c.title}</h3>
          <p className="text-sm font-semibold" style={{ color: c.status === "info" ? "var(--color-muted)" : STATUS[c.status] }}>{c.verdict}</p>
        </div>
        <div>
          <p className="text-xs text-muted">Now</p>
          {c.key === "results" && st.form.length > 0
            ? <div className="mt-1 flex flex-wrap items-center gap-2"><FormRow results={st.form} size={18} /><span className="text-sm text-muted">{c.now}</span></div>
            : <p className="font-semibold">{c.now}</p>}
        </div>
        <div>
          <p className="text-xs text-muted">The board wants</p>
          <p>{c.wants}</p>
        </div>
        <p className="col-span-2 text-sm text-muted md:col-span-1 md:self-center">
          {c.detail}
          {c.key === "fans" && seats !== 0 && ` Crowds ${seats > 0 ? "up" : "down"} ${Math.abs(seats)}%.`}
        </p>
      </div>
      {c.key === "league" && st.position && <Ladder n={st.n} expected={st.expected} position={st.position} relegation={relegation} />}
      {events.length > 0 && (
        <ul className="grid gap-0.5 border-t border-line py-2 pl-5 pr-4 text-sm sm:pr-5">
          {events.map((e, i) => (
            <li key={i} className="flex justify-between gap-3">
              <span><span className="num mr-2 text-xs text-muted">{formatDay(e.date)}</span>{e.text}</span>
              <span className={`num font-bold ${e.delta > 0 ? "text-pos" : "text-neg"}`}>{e.delta > 0 ? `+${e.delta}` : e.delta}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The league as a row of places: the target zone, the drop zone, and where you are now. */
function Ladder({ n, expected, position, relegation }: { n: number; expected: number; position: number; relegation: number[] }) {
  return (
    <div className="pb-3 pl-5 pr-4 sm:pr-5">
      <div className="flex gap-[2px]" role="img" aria-label={`${nth(position)} of ${n}; the target is ${nth(expected)} or higher`}>
        {Array.from({ length: n }, (_, k) => {
          const place = k + 1;
          const you = place === position;
          const bg = you ? "var(--color-text)"
            : place <= expected ? "color-mix(in oklab, var(--color-pos) 45%, var(--color-card))"
            : relegation.includes(place) ? "color-mix(in oklab, var(--color-neg) 40%, var(--color-card))"
            : "var(--color-raised)";
          return (
            <span key={place} className="num grid h-6 min-w-0 flex-1 place-items-center text-[10px] font-bold"
              style={{ background: bg, color: you ? "var(--color-bg)" : "var(--color-muted)" }} title={you ? `You: ${nth(place)}` : nth(place)}>
              {you || place === 1 || place === expected || place === n ? place : ""}
            </span>
          );
        })}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-3" style={{ background: "color-mix(in oklab, var(--color-pos) 45%, var(--color-card))" }} />Target zone</span>
        {relegation.length > 0 && <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-3" style={{ background: "color-mix(in oklab, var(--color-neg) 40%, var(--color-card))" }} />Relegation</span>}
        <span className="flex items-center gap-1.5"><span className="inline-block h-2 w-3" style={{ background: "var(--color-text)" }} />You</span>
      </div>
    </div>
  );
}

/** One note: a green plus for what helps you, a red minus for what hurts, a dot for facts. */
function Note({ text, tone }: { text: string; tone: NoteTone }) {
  const [lead, ...rest] = text.split(": ");
  return (
    <li className="flex items-start gap-3 bg-card px-3 py-2 text-sm">
      <span
        aria-label={tone === "pos" ? "Helps you" : tone === "neg" ? "Counts against you" : "Note"}
        className="num mt-0.5 grid h-5 w-5 shrink-0 place-items-center text-sm font-extrabold leading-none"
        style={{ background: tone === "pos" ? "var(--color-pos)" : tone === "neg" ? "var(--color-neg)" : "var(--color-line-strong)", color: "#0B0D0F" }}
      >
        {tone === "pos" ? "+" : tone === "neg" ? "−" : "·"}
      </span>
      <span>{rest.length ? <><span className="font-semibold">{lead}</span><span className="text-muted">: {rest.join(": ")}</span></> : text}</span>
    </li>
  );
}

type Point = { date: string; confidence: number; fans: number | null };

/** Board confidence and fans' mood through the season: one 0-100 axis, two thin lines, named at their ends, with a hover readout and a table view. */
function SeasonChart({ log }: { log: Point[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const W = 720, H = 220, L = 34, R = 64, T = 12, B = 26;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, log.length - 1);
  const y = (v: number) => T + ((100 - v) * (H - T - B)) / 100;
  const path = (pick: (p: Point) => number | null) => {
    let d = "";
    log.forEach((p, i) => {
      const v = pick(p);
      if (v === null) return;
      d += `${d ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    return d;
  };
  const last = log[log.length - 1];
  const months = log.map((p, i) => ({ i, m: p.date.slice(0, 7) })).filter((p, k, a) => k === 0 || p.m !== a[k - 1].m);
  const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // End labels kept apart when the lines finish close together.
  let by = y(last.confidence), fy = last.fans === null ? null : y(last.fans);
  if (fy !== null && Math.abs(by - fy) < 14) { if (by <= fy) { by -= 7; fy += 7; } else { by += 7; fy -= 7; } }
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * (W - L - R);
    setHover(Math.max(0, Math.min(log.length - 1, Math.round((px / (W - L - R)) * (log.length - 1)))));
  };
  const h = hover === null ? null : log[hover];
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex gap-4">
          <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded" style={{ background: BOARD }} />The board's confidence</span>
          <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-4 rounded" style={{ background: FANS }} />The fans' mood</span>
        </div>
        <button className="text-muted hover:text-text underline" onClick={() => setTable(!table)}>{table ? "Show the chart" : "Show as a list"}</button>
      </div>
      {table ? (
        <ol className="grid max-h-64 gap-[3px] overflow-y-auto">
          {[...log].reverse().map((p) => (
            <li key={p.date} className="flex items-baseline gap-4 bg-raised px-3 py-1.5 text-sm">
              <span className="flex-1">{formatDay(p.date)}</span>
              <span>Board <span className="num font-bold" style={{ color: BOARD }}>{p.confidence}</span></span>
              <span>Fans <span className="num font-bold" style={{ color: FANS }}>{p.fans ?? "–"}</span></span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="relative overflow-x-auto">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label="The board's confidence and the fans' mood through the season, 0 to 100">
            {[0, 25, 50, 75, 100].map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
                <text x={L - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="var(--color-muted)">{v}</text>
              </g>
            ))}
            {months.map(({ i, m }) => (
              <text key={m} x={x(i)} y={H - 8} fontSize={10} fill="var(--color-muted)" textAnchor="middle">{MONTH[Number(m.slice(5)) - 1]}</text>
            ))}
            <path d={path((p) => p.fans)} fill="none" stroke={FANS} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <path d={path((p) => p.confidence)} fill="none" stroke={BOARD} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <text x={x(log.length - 1) + 6} y={by + 3} fontSize={10} fill="var(--color-text)">Board {last.confidence}</text>
            {fy !== null && <text x={x(log.length - 1) + 6} y={fy + 3} fontSize={10} fill="var(--color-text)">Fans {last.fans}</text>}
            {h && hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="3 3" />
                <circle cx={x(hover)} cy={y(h.confidence)} r={4} fill={BOARD} stroke="var(--color-card)" strokeWidth={2} />
                {h.fans !== null && <circle cx={x(hover)} cy={y(h.fans)} r={4} fill={FANS} stroke="var(--color-card)" strokeWidth={2} />}
              </g>
            )}
            <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
          </svg>
          {h && hover !== null && (
            <div className="pointer-events-none absolute top-1 rounded border border-line-strong bg-card px-2 py-1 text-xs shadow" style={{ left: `${(x(hover) / W) * 100}%`, transform: hover > log.length / 2 ? "translateX(-105%)" : "translateX(8px)" }}>
              <p className="text-muted">{formatDay(h.date)}</p>
              <p>Board <span className="num font-semibold">{h.confidence}</span></p>
              {h.fans !== null && <p>Fans <span className="num font-semibold">{h.fans}</span></p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
