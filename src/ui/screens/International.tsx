/**
 * International football (international.ts).
 *   /international        the competition most in the news, with the world rankings
 *   /international/:id    one competition: groups, knockout rounds, fixtures and results
 */
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import { groupTable, nationRating, rankings, shownComps, tieResult, type IntlComp, type IntlMatch } from "../../engine/international";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { Empty, Panel, PageTitle } from "../components/bits";

export function InternationalScreen() {
  const world = useWorld();
  const { compId } = useParams();
  const navigate = useNavigate();
  const intl = world.intl;
  if (!intl) {
    return (
      <div>
        <PageTitle kicker="International football" title="National teams" />
        <Empty>International football needs the national-team data, which couldn't be loaded. It starts the next time the game loads it.</Empty>
      </div>
    );
  }
  const comps = shownComps(world);
  const comp = comps.find((c) => c.id === compId) ?? comps[0];
  const name = (c: string) => intl.nations[c]?.name ?? c;

  return (
    <div>
      <PageTitle
        kicker={comp ? `International · ${comp.done ? "finished" : "under way"}` : "International"}
        title={comp?.name ?? "National teams"}
        right={
          <select value={comp?.id ?? ""} onChange={(e) => navigate(`/international/${e.target.value}`)} className="rounded-md bg-raised border border-line-strong px-2 py-1.5 min-w-56 text-sm">
            {comps.map((c) => <option key={c.id} value={c.id}>{c.name}{c.done ? " (finished)" : ""}</option>)}
          </select>
        }
      />
      {comp?.winner && (
        <div className="card p-5 mb-4 border-l-4 border-l-accent">
          <p className="label">Winners</p>
          <p className="text-3xl font-display font-bold">{name(comp.winner)}</p>
          {comp.runnerUp && <p className="text-sm text-muted">Runners-up: {name(comp.runnerUp)}</p>}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {comp ? <CompetitionView world={world} comp={comp} /> : <Empty>No international competitions yet.</Empty>}
        </div>
        <div className="space-y-4">
          <AwayPanel world={world} />
          <Panel title="World rankings">
            <ol className="text-sm space-y-1">
              {rankings(world).slice(0, 25).map((n, i) => (
                <li key={n.code} className="flex items-center gap-2">
                  <span className="num text-dim w-6 text-right">{i + 1}</span>
                  <span className="flex-1 truncate">{n.name}</span>
                  <span className="text-[10px] text-dim">{n.conf}</span>
                  <span className="num font-semibold w-12 text-right" title={`Elo ${n.base} when the save began, squad ${n.drift >= 0 ? "+" : ""}${n.drift}, results ${n.form >= 0 ? "+" : ""}${Math.round(n.form)}`}>{nationRating(n)}</span>
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted mt-3">Elo when the save began, moved by the squad each nation can pick now and by its results since.</p>
          </Panel>
          {intl.honours.length > 0 && (
            <Panel title="Winners">
              <ul className="text-sm space-y-1">
                {[...intl.honours].reverse().slice(0, 12).map((h) => (
                  <li key={h.comp} className="flex justify-between gap-2"><span className="text-muted truncate">{h.name}</span><span className="font-semibold">{name(h.winner)}</span></li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

/** The user's players away with their countries now. */
function AwayPanel({ world }: { world: GameWorld }) {
  const date = world.meta.date;
  const away = Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && p.away && p.away.until > date);
  const capped = Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && p.intl).sort((a, b) => b.intl!.caps - a.intl!.caps);
  return (
    <Panel title="Your internationals">
      {away.length > 0 && (
        <ul className="text-sm space-y-1 mb-3">
          {away.map((p) => (
            <li key={p.id} className="flex justify-between gap-2">
              <Link to={`/player/${p.id}`} className="truncate hover:text-accent">{p.name}</Link>
              <span className="text-xs text-warn whitespace-nowrap">{p.away!.holiday ? "holiday" : world.intl?.nations[p.away!.nation]?.name} · back {formatDate(p.away!.until)}</span>
            </li>
          ))}
        </ul>
      )}
      {capped.length > 0 ? (
        <ul className="text-sm space-y-1">
          {capped.slice(0, 10).map((p) => (
            <li key={p.id} className="flex justify-between gap-2">
              <Link to={`/player/${p.id}`} className="truncate hover:text-accent">{p.name}</Link>
              <span className="num text-muted whitespace-nowrap">{world.intl?.nations[world.intl.aliases[p.nationality] ?? p.nationality]?.name ?? p.nationalityName} · {p.intl!.caps} caps, {p.intl!.goals} goals</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">None of your players has played for his country in this save yet.</p>
      )}
    </Panel>
  );
}

function CompetitionView({ world, comp }: { world: GameWorld; comp: IntlComp }) {
  const rounds = [...new Set(comp.matches.filter((m) => m.round).map((m) => m.round!))];
  const leagues = comp.kind === "nl" ? [...new Set(comp.groups.map((g) => g.name[0]))] : [""];
  return (
    <>
      {comp.qualified && comp.qualified.length > 0 && (
        <Panel title={comp.kind === "wcPO" || comp.done ? "Qualified" : "Qualified so far"}>
          <p className="text-sm">{comp.qualified.map((c) => world.intl!.nations[c]?.name ?? c).join(", ")}</p>
          {comp.playoff && comp.playoff.length > 0 && <p className="text-sm text-muted mt-2">To the intercontinental play-off: {comp.playoff.map((c) => world.intl!.nations[c]?.name ?? c).join(", ")}</p>}
        </Panel>
      )}
      {[...rounds].reverse().map((r) => <RoundPanel key={r} world={world} comp={comp} round={r} />)}
      {comp.koMade < comp.plan.length && comp.plan.length > 0 && (
        <Panel title="Still to come">
          <ul className="text-sm space-y-1">
            {comp.plan.slice(comp.koMade).map((p) => (
              <li key={p.name} className="flex justify-between"><span>{p.name}</span><span className="text-dim num">{formatDate(p.dates[0])}{p.dates.length > 1 ? ` – ${formatDate(p.dates[p.dates.length - 1])}` : ""}</span></li>
            ))}
          </ul>
        </Panel>
      )}
      {leagues.map((l) => (
        <div key={l} className="grid gap-4 md:grid-cols-2">
          {comp.groups.filter((g) => g.name.startsWith(l)).map((g) => <GroupPanel key={g.name} world={world} comp={comp} group={g.name} />)}
        </div>
      ))}
    </>
  );
}

function GroupPanel({ world, comp, group }: { world: GameWorld; comp: IntlComp; group: string }) {
  const rows = groupTable(world, comp, group);
  const title = comp.kind === "nl" ? `League ${group[0]} · Group ${group.slice(1)}` : `Group ${group}`;
  const matches = comp.matches.filter((m) => m.group === group);
  return (
    <section className="card overflow-x-auto">
      <h3 className="text-lg px-4 pt-3">{title}</h3>
      <table className="table-broadcast mt-1">
        <thead>
          <tr><th>#</th><th>Team</th><th className="text-right">P</th><th className="text-right">GD</th><th className="text-right">Pts</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.code}>
              <td className="num text-dim">{i + 1}</td>
              <td>{world.intl!.nations[r.code]?.name ?? slotName(r.code)}</td>
              <td className="num text-right">{r.played}</td>
              <td className="num text-right">{r.gf - r.ga > 0 ? "+" : ""}{r.gf - r.ga}</td>
              <td className="num text-right font-semibold">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="px-4 pb-3">
        <summary className="text-xs text-muted cursor-pointer mt-2">Matches</summary>
        <ul className="divide-y divide-line">
          {matches.map((m) => <MatchRow key={m.id} world={world} m={m} />)}
        </ul>
      </details>
    </section>
  );
}

function RoundPanel({ world, comp, round }: { world: GameWorld; comp: IntlComp; round: string }) {
  const matches = comp.matches.filter((m) => m.round === round);
  const ties = [...new Set(matches.map((m) => m.tie ?? 0))];
  return (
    <Panel title={round}>
      <ul className="divide-y divide-line">
        {ties.map((t) => {
          const legs = matches.filter((m) => (m.tie ?? 0) === t);
          const r = tieResult(comp, round, t);
          return (
            <li key={t} className="py-1">
              {legs.map((m) => <MatchRow key={m.id} world={world} m={m} winner={r?.winner} />)}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function slotName(code: string): string {
  const m = /^([WL])-(QF\d)$/.exec(code);
  return m ? `${m[1] === "W" ? "Winner" : "Loser"} ${m[2]}` : code;
}

function MatchRow({ world, m, winner }: { world: GameWorld; m: IntlMatch; winner?: string }) {
  const intl = world.intl!;
  const name = (c: string) => intl.nations[c]?.name ?? slotName(c);
  const side = (c: string) => (winner ? (winner === c ? "font-semibold" : "text-muted") : "");
  const scorers = (s: 0 | 1) => {
    const goals = new Map<string, number>();
    for (const x of m.scorers ?? []) if (x.side === s && world.players[x.id]) goals.set(world.players[x.id].name, (goals.get(world.players[x.id].name) ?? 0) + 1);
    return [...goals].map(([n, g]) => (g > 1 ? `${n} ${g}` : n));
  };
  return (
    <div className="py-1.5 text-sm">
      <div className="grid grid-cols-[4.5rem_1fr_auto_1fr] items-center gap-2">
        <span className="text-xs text-dim num">{formatDate(m.date)}</span>
        <span className={`truncate text-right ${side(m.home)}`}>{name(m.home)}</span>
        <span className="num text-center min-w-12">
          {m.score ? `${m.score[0]}-${m.score[1]}` : <span className="text-dim">v</span>}
        </span>
        <span className={`truncate ${side(m.away)}`}>{name(m.away)}</span>
      </div>
      {(m.aet || m.pens || m.real) && (
        <p className="text-[11px] text-dim text-center">{m.pens ? `${m.pens[0]}-${m.pens[1]} on penalties` : m.aet ? "after extra time" : ""}{m.real ? "real result" : ""}</p>
      )}
      {m.scorers && m.scorers.length > 0 && (
        <p className="text-[11px] text-muted grid grid-cols-2 gap-2 pl-[4.5rem]">
          <span className="text-right truncate">{scorers(0).join(", ")}</span>
          <span className="truncate">{scorers(1).join(", ")}</span>
        </p>
      )}
    </div>
  );
}
