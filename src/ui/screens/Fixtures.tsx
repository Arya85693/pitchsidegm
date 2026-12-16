/**
 * Fixtures and results: the user's season, or any league round by round, picked from one
 * dropdown with the leagues grouped by country, a month at a time (arrows step month to month).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import type { Fixture } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, PageTitle } from "../components/bits";
import { COUNTRY_NAME, countriesOf } from "../lib/format";
import { fixtureLabel, userClub, userLeague } from "../lib/select";
import { playedLeagues } from "../../engine/world";
import { rivalryTier } from "../../engine/transfers/rivals";
import { Tip } from "../components/Tip";

export function FixturesScreen() {
  const world = useWorld();
  const club = userClub(world);
  const [view, setView] = useState<"mine" | string>("mine");
  const leagueId = view === "mine" ? null : view;
  const all = leagueId
    ? world.fixtures.filter((f) => f.competitionId === leagueId)
    : world.fixtures.filter((f) => f.homeId === club.id || f.awayId === club.id);

  // The months with matches; the one shown is the one picked, else today's, else the next with matches.
  const months = [...new Set(all.map((f) => f.date.slice(0, 7)))].sort();
  const [picked, setPicked] = useState<string | null>(null);
  const today = world.meta.date.slice(0, 7);
  const month = picked && months.includes(picked) ? picked : months.find((m) => m >= today) ?? months[months.length - 1];
  const at = month ? months.indexOf(month) : -1;
  const fixtures = all.filter((f) => f.date.slice(0, 7) === month);

  const rounds = new Map<number, Fixture[]>();
  for (const f of fixtures) (rounds.get(f.round) ?? rounds.set(f.round, []).get(f.round)!).push(f);
  const defaultLeague = userLeague(world).id;
  const leagues = playedLeagues(world);
  const countries = countriesOf(leagues);

  return (
    <div>
      <Tip id="fixtures">Every match you have this season, in every competition. Open a played match for its report.</Tip>
      <PageTitle kicker={world.meta.season} title="Fixtures & results" />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <label className="inline-flex items-center gap-2 text-sm">
        <span className="label">Fixtures</span>
        <select value={view} onChange={(e) => setView(e.target.value)}
          className="rounded-md bg-raised border border-line-strong px-2 py-1.5 min-w-56">
          <option value="mine">{club.name}</option>
          {countries.map((c) => (
            <optgroup key={c} label={COUNTRY_NAME[c] ?? c}>
              {leagues.filter((l) => l.country === c).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {month && (
        <div className="flex items-center gap-2" role="group" aria-label="Month">
          <button className="btn px-3 text-base" disabled={at <= 0} onClick={() => setPicked(months[at - 1])} aria-label="Previous month">‹</button>
          <span className="min-w-44 text-center font-display text-2xl font-bold" aria-live="polite">{monthName(month)}</span>
          <button className="btn px-3 text-base" disabled={at >= months.length - 1} onClick={() => setPicked(months[at + 1])} aria-label="Next month">›</button>
        </div>
      )}
      </div>

      {leagueId ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[...rounds.entries()].map(([round, list]) => (
            <section key={round} className="card">
              <header className="px-4 py-2 border-b border-line flex justify-between">
                <span className="label">Round {round}</span>
                <span className="text-xs text-muted num">{formatDate(list[0].date)}</span>
              </header>
              <ul className="divide-y divide-line">
                {list.map((f) => <FixtureRow key={f.id} f={f} />)}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <section className="card">
          <ul className="divide-y divide-line">
            {fixtures.map((f) => <FixtureRow key={f.id} f={f} showDate showComp={f.competitionId !== defaultLeague} highlight={club.id} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-12" as "December 2026". */
function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function FixtureRow({ f, showDate, showComp, highlight }: { f: Fixture; showDate?: boolean; showComp?: boolean; highlight?: string }) {
  const world = useWorld();
  const home = world.clubs[f.homeId];
  const away = world.clubs[f.awayId];
  const isToday = f.date === world.meta.date && !f.result;
  const derby = rivalryTier(f.homeId, f.awayId);
  let outcome = "";
  if (f.result && highlight) {
    const us = f.homeId === highlight ? f.result.homeGoals : f.result.awayGoals;
    const them = f.homeId === highlight ? f.result.awayGoals : f.result.homeGoals;
    outcome = us > them ? "bg-pos" : us === them ? "bg-line-strong" : "bg-neg";
  }
  const content = (
    // On a phone an empty date column would squeeze the team names, so it only shows when it says something.
    <div className={`grid ${showDate || showComp ? "grid-cols-[auto_1fr_auto_1fr]" : "grid-cols-[1fr_auto_1fr] sm:grid-cols-[auto_1fr_auto_1fr]"} items-center gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 ${isToday ? "bg-accent-soft" : ""}`}>
      <span className={`${showDate || showComp ? "" : "hidden sm:block "}w-14 sm:w-28 text-xs text-muted num leading-tight`}>
        {showDate ? formatDate(f.date) : ""}
        {showComp && <span className="block label text-[10px] text-accent truncate" title={fixtureLabel(world, f).stage}>{fixtureLabel(world, f).short}</span>}
      </span>
      <span className="flex items-center justify-end gap-2 text-right min-w-0">
        <span className="truncate">{home.name}</span>
        <ClubBadge club={home} size={22} />
      </span>
      <span className={`num w-12 sm:w-16 text-center rounded py-0.5 font-bold ${f.result ? (outcome || "bg-raised") + (outcome && outcome !== "bg-line-strong" ? " text-bg" : "") : "text-muted"}`}>
        {f.result ? `${f.result.homeGoals} - ${f.result.awayGoals}` : isToday ? "TODAY" : "v"}
      </span>
      <span className="flex items-center gap-2 min-w-0">
        <ClubBadge club={away} size={22} />
        <span className="truncate">{away.name}</span>
        {f.real && <span className="label text-[10px]" title="Real-world result">real</span>}
        {derby && <span className="whitespace-nowrap rounded border border-accent px-1 text-[10px] font-bold uppercase tracking-wide text-accent" title={derby === 1 ? "One of the fiercest derbies: the fans and the board care more" : "A derby: the fans and the board care more"}>Derby</span>}
      </span>
    </div>
  );
  return <li>{f.result && world.results[f.id] ? <Link to={`/match/${f.id}`} className="block hover:bg-card-hover">{content}</Link> : content}</li>;
}
