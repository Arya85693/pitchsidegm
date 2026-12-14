/**
 * The calendar: a month at a time, with every match the user's club has in every competition,
 * transfer windows shaded and deadline days marked. Pick a later day to play up to it; the
 * Continue button in the header still works as before.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { addDays, formatDate, weekday } from "../../engine/calendar";
import { windowOpen } from "../../engine/transfers/market";
import type { Fixture } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, PageTitle } from "../components/bits";
import { fixtureLabel, userClub } from "../lib/select";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + by;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** Every day shown for a month: whole weeks, Monday first. */
function gridDays(month: string): string[] {
  let d = `${month}-01`;
  while (weekday(d) !== 1) d = addDays(d, -1);
  const days: string[] = [];
  do {
    for (let i = 0; i < 7; i++, d = addDays(d, 1)) days.push(d);
  } while (monthOf(d) === month);
  return days;
}

function isDeadline(d: string): boolean {
  return d.endsWith("-08-31") || d.endsWith("-01-31");
}

export function CalendarScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const today = world.meta.date;
  const [month, setMonth] = useState(monthOf(today));
  const [picked, setPicked] = useState<string | null>(null);

  const mine = useMemo(() => {
    const map = new Map<string, Fixture>();
    for (const f of world.fixtures) if (f.homeId === club.id || f.awayId === club.id) map.set(f.date, f);
    return map;
  }, [world.fixtures, club.id]);
  const [y, m] = month.split("-").map(Number);
  const days = gridDays(month);
  const inMonth = [...mine.values()].filter((f) => monthOf(f.date) === month);
  const between = picked ? [...mine.values()].filter((f) => f.date >= today && f.date < picked && !f.result).length : 0;

  const playTo = async (date: string) => {
    setPicked(null);
    await run({ type: "play", mode: "toDate", until: date });
  };

  return (
    <div>
      <PageTitle
        kicker={world.meta.season}
        title="Calendar"
        right={
          <div className="flex items-center gap-2">
            <button className="btn text-sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
            <span className="font-display text-lg w-40 text-center">{MONTHS[m - 1]} {y}</span>
            <button className="btn text-sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</button>
            <button className="btn text-sm" onClick={() => setMonth(monthOf(today))}>Today</button>
          </div>
        }
      />

      <div className="card overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line">
          {WEEKDAYS.map((w) => <div key={w} className="label text-center py-2">{w}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const f = mine.get(d);
            const outside = monthOf(d) !== month;
            const past = d < today;
            const isToday = d === today;
            const window = windowOpen(d, club?.country);
            return (
              <button
                key={d}
                onClick={() => setPicked(d > today ? d : null)}
                className={`relative min-h-24 flex flex-col justify-start border-b border-r border-line p-1.5 text-left transition-colors
                  ${outside ? "opacity-40" : ""} ${window ? "bg-accent-soft/40" : ""}
                  ${isToday ? "ring-2 ring-inset ring-accent" : ""} ${picked === d ? "bg-card-hover" : "hover:bg-card-hover"}
                  ${past && !f ? "text-muted" : ""}`}
                title={window ? "Transfer window open" : undefined}
              >
                <span className="flex items-center justify-between">
                  <span className={`num text-xs ${isToday ? "text-accent font-bold" : "text-muted"}`}>{Number(d.slice(8))}</span>
                  {isDeadline(d) && <span className="label text-[9px] text-warn">Deadline</span>}
                </span>
                {f && <DayMatch f={f} clubId={club.id} />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-accent-soft" /> Transfer window</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm ring-2 ring-accent" /> Today</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-pos" /> Won</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-line-strong" /> Drawn</span>
        <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-neg" /> Lost</span>
        <span>Pick a later day to play up to it.</span>
      </div>

      {picked && (
        <div className="card p-4 mt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-display text-lg">{formatDate(picked)}</div>
            <div className="text-sm text-muted">
              {between === 0
                ? "No matches of yours before then."
                : `${between} match${between === 1 ? "" : "es"} of yours before then will be quick-simmed. A bid for one of your players stops it early.`}
            </div>
          </div>
          <div className="flex gap-2">
            <button className="btn" onClick={() => setPicked(null)}>Cancel</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => playTo(picked)}>Play to {formatDate(picked)}</button>
          </div>
        </div>
      )}

      <section className="card mt-4">
        <header className="px-4 py-2 border-b border-line label">{MONTHS[m - 1]}: your matches</header>
        {inMonth.length === 0 ? (
          <p className="px-4 py-3 text-sm text-muted">No matches this month.</p>
        ) : (
          <ul className="divide-y divide-line">
            {inMonth.map((f) => <MatchLine key={f.id} f={f} clubId={club.id} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function outcome(f: Fixture, clubId: string): "W" | "D" | "L" | null {
  if (!f.result) return null;
  const us = f.homeId === clubId ? f.result.homeGoals : f.result.awayGoals;
  const them = f.homeId === clubId ? f.result.awayGoals : f.result.homeGoals;
  return us > them ? "W" : us === them ? "D" : "L";
}

const TONE = { W: "bg-pos text-bg", D: "bg-line-strong", L: "bg-neg text-bg" };

function DayMatch({ f, clubId }: { f: Fixture; clubId: string }) {
  const world = useWorld();
  const home = f.homeId === clubId;
  const opp = world.clubs[home ? f.awayId : f.homeId];
  const res = outcome(f, clubId);
  const label = fixtureLabel(world, f);
  return (
    <span className="mt-1 flex flex-col gap-1">
      <span className="label text-[9px] text-accent truncate" title={`${label.comp} · ${label.stage}`}>{label.short}</span>
      <span className="flex items-center gap-1 min-w-0">
        <ClubBadge club={opp} size={16} />
        <span className="text-xs truncate">{home ? "" : "@ "}{opp.shortName}</span>
      </span>
      {f.result && res && (
        <span className={`num text-[11px] text-center rounded px-1 ${TONE[res]}`}>
          {res} {f.result.homeGoals}-{f.result.awayGoals}
        </span>
      )}
    </span>
  );
}

function MatchLine({ f, clubId }: { f: Fixture; clubId: string }) {
  const world = useWorld();
  const home = world.clubs[f.homeId];
  const away = world.clubs[f.awayId];
  const res = outcome(f, clubId);
  const label = fixtureLabel(world, f);
  const body = (
    <div className="grid grid-cols-[7rem_1fr_auto_1fr_auto] items-center gap-3 px-4 py-2 text-sm">
      <span className="num text-xs text-muted">{formatDate(f.date)}</span>
      <span className="flex items-center justify-end gap-2 min-w-0"><span className="truncate">{home.name}</span><ClubBadge club={home} size={20} /></span>
      <span className={`num w-14 text-center rounded py-0.5 ${res ? TONE[res] : "text-muted"}`}>{f.result ? `${f.result.homeGoals} - ${f.result.awayGoals}` : "v"}</span>
      <span className="flex items-center gap-2 min-w-0"><ClubBadge club={away} size={20} /><span className="truncate">{away.name}</span></span>
      <span className="label text-[10px] text-accent w-28 truncate text-right" title={label.stage}>{label.comp}</span>
    </div>
  );
  return <li>{f.result && world.results[f.id] ? <Link to={`/match/${f.id}`} className="block hover:bg-card-hover">{body}</Link> : body}</li>;
}
