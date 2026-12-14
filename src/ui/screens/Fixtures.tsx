/**
 * Fixtures and results: the user's season, or any league round by round, picked from one
 * dropdown with the leagues grouped by country.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import type { Fixture } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, PageTitle } from "../components/bits";
import { COUNTRY_NAME } from "../lib/format";
import { fixtureLabel, userClub, userLeague } from "../lib/select";
import { playedLeagues } from "../../engine/world";
import { rivalryTier } from "../../engine/transfers/rivals";

export function FixturesScreen() {
  const world = useWorld();
  const club = userClub(world);
  const [view, setView] = useState<"mine" | string>("mine");
  const leagueId = view === "mine" ? null : view;
  const fixtures = leagueId
    ? world.fixtures.filter((f) => f.competitionId === leagueId)
    : world.fixtures.filter((f) => f.homeId === club.id || f.awayId === club.id);

  const rounds = new Map<number, Fixture[]>();
  for (const f of fixtures) (rounds.get(f.round) ?? rounds.set(f.round, []).get(f.round)!).push(f);
  const defaultLeague = userLeague(world).id;
  const leagues = playedLeagues(world);
  const countries = [...new Set(leagues.map((l) => l.country))].sort((a, b) => (COUNTRY_NAME[a] ?? a).localeCompare(COUNTRY_NAME[b] ?? b));

  return (
    <div>
      <PageTitle kicker={world.meta.season} title="Fixtures & results" />
      <label className="inline-flex items-center gap-2 mb-5 text-sm">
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
    <div className={`grid grid-cols-[auto_1fr_auto_1fr] items-center gap-3 px-4 py-2.5 ${isToday ? "bg-accent-soft" : ""}`}>
      <span className="w-28 text-xs text-muted num leading-tight">
        {showDate ? formatDate(f.date) : ""}
        {showComp && <span className="block label text-[10px] text-accent truncate" title={fixtureLabel(world, f).stage}>{fixtureLabel(world, f).short}</span>}
      </span>
      <span className="flex items-center justify-end gap-2 text-right min-w-0">
        <span className="truncate">{home.name}</span>
        <ClubBadge club={home} size={22} />
      </span>
      <span className={`num w-16 text-center rounded py-0.5 font-bold ${f.result ? (outcome || "bg-raised") + (outcome && outcome !== "bg-line-strong" ? " text-bg" : "") : "text-muted"}`}>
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
