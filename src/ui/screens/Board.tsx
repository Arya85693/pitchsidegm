/**
 * The board: where you stand, how the board and the fans have felt through the season, and why,
 * grouped by what you can do about it.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { boardStanding, userManager } from "../../engine/managers";
import { useWorld } from "../../game/GameContext";
import { Bar, Empty, FormDots, Panel } from "../components/bits";
import { FansPanel } from "../components/Talk";
import { PressLog } from "../components/Press";
import { targetWords } from "../lib/board";

/** Series colours, validated for colour-blind separation on the dark card (dataviz validator). */
const BOARD = "#4e9ff0";
const FANS = "#c98a2e";

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;

export function BoardScreen() {
  const world = useWorld();
  const st = boardStanding(world);
  const me = userManager(world);
  if (!st || !me) return <Empty>No board to report to.</Empty>;
  const league = world.leagues.find((l) => l.id === world.clubs[world.meta.userClubId].leagueId);
  const tone = st.tone === "pos" ? "text-pos" : st.tone === "warn" ? "text-warn" : "text-neg";
  const summer = !world.meta.sackable ? "Sackings are off in this save."
    : st.summer < 0.1 ? "Safe: the board is happy with the season so far."
    : st.summer < 0.25 ? `Some doubt: about a ${Math.round(st.summer * 100)}% chance of a change.`
    : `At risk: about a ${Math.round(st.summer * 100)}% chance the board makes a change.`;
  const log = (world.boardLog ?? []).filter((x) => x.season === world.meta.season && x.clubId === world.meta.userClubId);
  // The log is kept on Mondays: today's standing ends the lines so they meet the numbers above.
  const fans = world.clubs[world.meta.userClubId].fans?.mood;
  if (log.length && log[log.length - 1].date < world.meta.date) {
    log.push({ season: world.meta.season, date: world.meta.date, confidence: st.confidence, fans: fans === undefined ? null : Math.round(fans), clubId: world.meta.userClubId });
  }
  return (
    <div className="grid gap-5">
      <Panel title="The board" action={<Link to={`/manager/${me.id}`} className="link-accent text-sm">Your profile</Link>}>
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <span className={`font-display text-2xl font-bold uppercase ${tone}`}>{st.label}</span>
              <span className="num text-sm text-muted">Confidence {st.confidence}/100</span>
            </div>
            <div className="mt-2"><Bar value={st.confidence} tone={st.tone === "pos" ? "pos" : st.tone === "warn" ? "accent" : "neg"} /></div>
            <p className="mt-3 text-sm"><span className="label mr-2">If the season ended today</span>{summer}</p>
            <p className="mt-2 text-xs text-muted">Your reputation {me.reputation}. The board warns you in your inbox before it acts.</p>
          </div>
          <dl className="grid grid-cols-3 gap-3 text-sm content-start">
            <div>
              <dt className="label">Target</dt>
              <dd className="num font-semibold">{st.expected ? `${nth(st.expected)}${st.expected > 1 ? " or higher" : ""}` : "–"}</dd>
              {st.expected && league ? <dd className="text-xs text-muted">{targetWords(st.expected, league)[0]}</dd> : null}
            </div>
            <div><dt className="label">Now</dt><dd className="num font-semibold">{st.position ? `${nth(st.position)} of ${st.n}` : "–"}</dd></div>
            <div><dt className="label">Form</dt><dd>{st.form.length ? <FormDots results={st.form} /> : <span className="text-muted">–</span>}</dd></div>
          </dl>
        </div>
      </Panel>

      <Panel title="This season">
        {log.length < 2
          ? <p className="text-sm text-muted">The chart fills in every Monday: the board's confidence and the fans' mood, week by week.</p>
          : <SeasonChart log={log} />}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Reasons title="Results and the season" items={st.groups.season} empty="Nothing to report yet." />
        <Reasons title="What buys you time, or costs it" items={st.groups.credit} empty="No credit either way: a clean slate." />
        <Reasons
          title="The dressing room and the fans"
          items={st.groups.people}
          empty="Nothing here moves the board: the squad is settled and the fans aren't angry enough to count."
          action={<Link to="/squad" className="link-accent text-sm">Dressing room</Link>}
        />
        <Reasons title="The board itself" items={st.groups.board} empty="An ordinary board: neither quick nor slow to change manager." />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <FansPanel />
        <PressLog />
      </div>
    </div>
  );
}

function Reasons({ title, items, empty, action }: { title: string; items: string[]; empty: string; action?: React.ReactNode }) {
  return (
    <Panel title={title} action={action}>
      {items.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="space-y-1.5 text-sm">
          {items.map((r) => <li key={r} className="flex gap-2"><span className="text-accent">•</span><span>{r}</span></li>)}
        </ul>
      )}
    </Panel>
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
        <button className="text-muted hover:text-text underline" onClick={() => setTable(!table)}>{table ? "Show the chart" : "Show as a table"}</button>
      </div>
      {table ? (
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead><tr className="label text-left"><th className="py-1">Week of</th><th className="py-1 text-right">Board confidence</th><th className="py-1 text-right">Fans' mood</th></tr></thead>
            <tbody>{[...log].reverse().map((p) => (
              <tr key={p.date} className="border-t border-line"><td className="py-1">{formatDay(p.date)}</td><td className="num py-1 text-right">{p.confidence}</td><td className="num py-1 text-right">{p.fans ?? "–"}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="The board's confidence and the fans' mood through the season, 0 to 100">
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
