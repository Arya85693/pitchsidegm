/**
 * League leaders: goals, assists, average rating, clean sheets, for the league picked from one
 * dropdown grouped by country in alphabetical order.
 */
import { useState } from "react";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, PageTitle, Panel, PlayerLink } from "../components/bits";
import { seasonTotals, userLeague } from "../lib/select";
import { playedLeagues } from "../../engine/world";
import { COUNTRY_NAME, countriesOf } from "../lib/format";
import { Tip } from "../components/Tip";

export function LeadersScreen() {
  const world = useWorld();
  const [leagueId, setLeagueId] = useState(userLeague(world).id);
  const league = world.leagues.find((l) => l.id === leagueId)!;
  const players = Object.values(world.players)
    .filter((p) => p.clubId && league.clubIds.includes(p.clubId))
    .map((p) => ({ p, t: seasonTotals(p, world.meta.season) }))
    .filter((x) => x.t.apps > 0);

  const top = (key: (x: (typeof players)[number]) => number, n = 10, filter?: (x: (typeof players)[number]) => boolean) =>
    players.filter(filter ?? (() => true)).sort((a, b) => key(b) - key(a)).slice(0, n);

  const maxApps = Math.max(1, ...players.map((x) => x.t.apps));
  const lists = [
    { title: "Goals", rows: top((x) => x.t.goals), value: (x: (typeof players)[number]) => x.t.goals },
    { title: "Assists", rows: top((x) => x.t.assists), value: (x: (typeof players)[number]) => x.t.assists },
    { title: "Average rating", rows: top((x) => x.t.avgRating, 10, (x) => x.t.apps >= Math.max(1, maxApps * 0.5)), value: (x: (typeof players)[number]) => x.t.avgRating.toFixed(2) },
    { title: "Clean sheets", rows: top((x) => x.t.cleanSheets, 10, (x) => x.p.positions[0] === "GK"), value: (x: (typeof players)[number]) => x.t.cleanSheets },
  ];

  const leagues = playedLeagues(world);

  return (
    <div>
      <Tip id="stats">Top scorers, assists and ratings across the leagues.</Tip>
      <PageTitle kicker={world.meta.season} title="League leaders" />
      <label className="inline-flex items-center gap-2 mb-5 text-sm">
        <span className="label">League</span>
        <select value={leagueId} onChange={(e) => setLeagueId(e.target.value)}
          className="rounded-md bg-raised border border-line-strong px-2 py-1.5 min-w-56">
          {countriesOf(leagues).map((c) => (
            <optgroup key={c} label={COUNTRY_NAME[c] ?? c}>
              {leagues.filter((l) => l.country === c).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {players.length === 0 ? (
        <Empty>No matches played yet this season.</Empty>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {lists.map((list) => (
            <Panel key={list.title} title={list.title}>
              <ol className="space-y-1.5 text-sm">
                {list.rows.map((x, i) => (
                  <li key={x.p.id} className="flex items-center gap-2">
                    <span className="num w-5 text-muted">{i + 1}</span>
                    {x.p.clubId && <ClubBadge club={world.clubs[x.p.clubId]} size={18} />}
                    <span className="truncate flex-1"><PlayerLink player={x.p} /></span>
                    <span className="num font-bold">{list.value(x)}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
