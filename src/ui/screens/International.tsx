/**
 * International football (international.ts).
 *   /international        the competition most in the news, with the world rankings
 *   /international/:id    one competition: groups, knockout rounds, fixtures and results
 * The heading names the winners, or the best-rated team still in it.
 */
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import { groupTable, nationRating, rankings, shownComps, tieResult, type IntlComp, type IntlMatch } from "../../engine/international";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { Empty } from "../components/bits";
import { Chip, PlainHeader } from "../components/ClubTiles";
import { Flag } from "../components/Flag";
import { Tile } from "../components/kit";
import { Tip } from "../components/Tip";

export function InternationalScreen() {
  const world = useWorld();
  const { compId } = useParams();
  const navigate = useNavigate();
  const intl = world.intl;
  const comps = intl ? shownComps(world) : [];
  const comp = comps.find((c) => c.id === compId) ?? comps[0];
  // The nation the banner wears: the winners, or the best-rated team in the competition.
  const teams = comp ? [...new Set(comp.groups.flatMap((g) => g.teams).concat(comp.matches.flatMap((m) => [m.home, m.away])))].filter((c) => intl?.nations[c]) : [];
  const featured = comp?.winner ?? (intl && teams.length ? teams.sort((a, b) => nationRating(intl.nations[b]) - nationRating(intl.nations[a]))[0] : null);

  if (!intl) {
    return (
      <div>
        <h1 className="mb-4 text-4xl">National teams</h1>
        <Empty>International football needs the national-team data, which couldn't be loaded. It starts the next time the game loads it.</Empty>
      </div>
    );
  }
  const name = (c: string) => intl.nations[c]?.name ?? c;
  const played = comp ? comp.matches.filter((m) => m.score).length : 0;
  const goals = comp ? comp.matches.reduce((n, m) => n + (m.score ? m.score[0] + m.score[1] : 0), 0) : 0;

  return (
    <div>
      <Tip id="international">National teams, their tournaments, and which of your players are called up.</Tip>
      <PlainHeader
        kicker={`International${comp ? `, ${comp.done ? "finished" : "under way"}` : ""}`}
        title={comp?.name ?? "National teams"}
        right={comps.length > 0 ? (
          <label className="grid gap-1">
            <span className="text-sm text-muted">Competition</span>
            <select value={comp?.id ?? ""} onChange={(e) => navigate(`/international/${e.target.value}`)} className="min-w-56 rounded-[3px] border border-line-strong bg-raised px-3 py-2 font-display text-lg font-semibold">
              {comps.map((c) => <option key={c.id} value={c.id}>{c.name}{c.done ? " (finished)" : ""}</option>)}
            </select>
          </label>
        ) : undefined}
        stats={comp ? [
          [comp.winner ? "Winners" : "Highest rated", featured ? (
            <span className="inline-flex items-center gap-2">
              <Flag code={featured} name={name(featured)} height={18} />{name(featured)}
              {comp.runnerUp
                ? <span className="inline-flex items-center gap-1.5 text-sm font-normal text-muted">runners-up <Flag code={comp.runnerUp} name={name(comp.runnerUp)} height={12} />{name(comp.runnerUp)}</span>
                : !comp.winner ? <span className="text-sm font-normal text-muted">rated {nationRating(intl.nations[featured])}</span> : null}
            </span>
          ) : "–"],
          ["Teams", teams.length],
          ["Matches played", <>{played}<span className="ml-1.5 text-sm font-normal text-muted">of {comp.matches.length} drawn</span></>],
          ["Goals", <>{goals}{played ? <span className="ml-1.5 text-sm font-normal text-muted">{(goals / played).toFixed(2)} a game</span> : null}</>],
        ] : undefined}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {comp ? <CompetitionView world={world} comp={comp} /> : <Tile className="py-8 text-center"><p className="font-display text-xl">No international competitions yet</p></Tile>}
        </div>
        <div className="space-y-6">
          <AwayPanel world={world} />
          <Rankings world={world} />
          {intl.honours.length > 0 && (
            <section>
              <h2 className="mb-2 text-2xl">Winners</h2>
              <ul className="grid gap-1.5">
                {[...intl.honours].reverse().slice(0, 12).map((h) => (
                  <li key={h.comp} className="flex items-center gap-3 rounded-[3px] bg-card px-3 py-2">
                    <Flag code={h.winner} name={name(h.winner)} height={20} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-lg font-bold leading-tight">{name(h.winner)}</span>
                      <span className="block truncate text-xs text-muted">{h.name}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** The top 25: the top three as big tiles, the rest as strips. */
function Rankings({ world }: { world: GameWorld }) {
  const list = rankings(world).slice(0, 25);
  return (
    <section>
      <h2 className="text-2xl">World rankings</h2>
      <p className="mb-2 text-xs text-muted">Elo when the save began, moved by the squad each nation can pick now and by its results since.</p>
      <ol className="grid gap-1.5">
        {list.map((n, i) => {
          const title = `Elo ${n.base} when the save began, squad ${n.drift >= 0 ? "+" : ""}${n.drift}, results ${n.form >= 0 ? "+" : ""}${Math.round(n.form)}`;
          return i < 3 ? (
            <li key={n.code} className="flex items-center gap-3 rounded-[3px] bg-raised px-3 py-3" title={title}>
              <span className="num w-8 text-3xl font-extrabold text-accent">{i + 1}</span>
              <Flag code={n.code} name={n.name} height={28} />
              <span className="min-w-0 flex-1 truncate font-display text-2xl font-bold">{n.name}</span>
              <span className="num text-2xl font-extrabold">{nationRating(n)}</span>
            </li>
          ) : (
            <li key={n.code} className="flex items-center gap-3 rounded-[3px] bg-card px-3 py-1.5 text-sm" title={title}>
              <span className="num w-8 text-right text-muted">{i + 1}</span>
              <Flag code={n.code} name={n.name} height={16} />
              <span className="min-w-0 flex-1 truncate font-semibold">{n.name}</span>
              <span className="text-[11px] text-dim">{n.conf}</span>
              <span className="num w-12 text-right text-base font-bold">{nationRating(n)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The user's players away with their countries now, and the most capped. */
function AwayPanel({ world }: { world: GameWorld }) {
  const date = world.meta.date;
  const away = Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && p.away && p.away.until > date);
  const capped = Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && p.intl).sort((a, b) => b.intl!.caps - a.intl!.caps);
  const nationOf = (code: string) => world.intl?.aliases[code] ?? code;
  return (
    <section>
      <h2 className="mb-2 text-2xl">Your internationals</h2>
      {away.length > 0 && (
        <ul className="mb-3 grid gap-1.5">
          {away.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-[3px] px-3 py-2" style={{ background: "color-mix(in oklab, var(--color-warn) 22%, #121212)" }}>
              <span className="min-w-0 flex-1">
                <Link to={`/player/${p.id}`} className="block truncate font-semibold hover:text-accent">{p.name}</Link>
                <span className="flex items-center gap-1.5 text-xs opacity-80">{p.away!.holiday ? "On holiday" : <>With <Flag code={p.away!.nation} name={world.intl?.nations[p.away!.nation]?.name} height={12} />{world.intl?.nations[p.away!.nation]?.name}</>}</span>
              </span>
              <span className="text-right text-xs"><span className="block opacity-75">Back</span><span className="num font-bold">{formatDate(p.away!.until)}</span></span>
            </li>
          ))}
        </ul>
      )}
      {capped.length > 0 ? (
        <ul className="grid gap-1.5">
          {capped.slice(0, 10).map((p) => {
            const code = nationOf(p.nationality);
            return (
              <li key={p.id} className="flex items-center gap-3 rounded-[3px] bg-card px-3 py-2">
                <Flag code={code} name={world.intl?.nations[code]?.name ?? p.nationalityName} height={16} />
                <Link to={`/player/${p.id}`} className="min-w-0 flex-1 truncate font-semibold hover:text-accent">{p.name}</Link>
                <span className="text-right"><span className="num text-xl font-extrabold">{p.intl!.caps}</span><span className="text-xs text-muted"> caps</span></span>
                <span className="w-16 text-right"><span className="num text-xl font-extrabold">{p.intl!.goals}</span><span className="text-xs text-muted"> goals</span></span>
              </li>
            );
          })}
        </ul>
      ) : (
        <Tile className="!py-4"><p className="text-sm text-muted">None of your players has played for his country in this save yet.</p></Tile>
      )}
    </section>
  );
}

function CompetitionView({ world, comp }: { world: GameWorld; comp: IntlComp }) {
  const rounds = [...new Set(comp.matches.filter((m) => m.round).map((m) => m.round!))];
  const leagues = comp.kind === "nl" ? [...new Set(comp.groups.map((g) => g.name[0]))] : [""];
  const name = (c: string) => world.intl!.nations[c]?.name ?? c;
  return (
    <>
      {comp.qualified && comp.qualified.length > 0 && (
        <section>
          <h2 className="mb-2 text-2xl">{comp.kind === "wcPO" || comp.done ? "Qualified" : "Qualified so far"}</h2>
          <ul className="flex flex-wrap gap-1.5">
            {comp.qualified.map((c) => (
              <li key={c} className="flex items-center gap-2 rounded-[3px] bg-card px-2.5 py-1.5 font-semibold"><Flag code={c} name={name(c)} height={16} />{name(c)}</li>
            ))}
          </ul>
          {comp.playoff && comp.playoff.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-muted">To the intercontinental play-off: {comp.playoff.map((c) => <Chip key={c}><Flag code={c} name={name(c)} height={12} className="mr-1.5" />{name(c)}</Chip>)}</p>
          )}
        </section>
      )}
      {[...rounds].reverse().map((r) => <RoundPanel key={r} world={world} comp={comp} round={r} />)}
      {comp.koMade < comp.plan.length && comp.plan.length > 0 && (
        <section>
          <h2 className="mb-2 text-2xl">Still to come</h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {comp.plan.slice(comp.koMade).map((p) => (
              <li key={p.name} className="rounded-[3px] bg-card px-4 py-3">
                <p className="font-display text-xl font-bold">{p.name}</p>
                <p className="num text-sm text-muted">{formatDate(p.dates[0])}{p.dates.length > 1 ? ` to ${formatDate(p.dates[p.dates.length - 1])}` : ""}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {leagues.map((l) => (
        <div key={l} className="grid gap-4 md:grid-cols-2">
          {comp.groups.filter((g) => g.name.startsWith(l)).map((g) => <GroupPanel key={g.name} world={world} comp={comp} group={g.name} />)}
        </div>
      ))}
    </>
  );
}

/** A group: a strip per team, points big. */
function GroupPanel({ world, comp, group }: { world: GameWorld; comp: IntlComp; group: string }) {
  const rows = groupTable(world, comp, group);
  const title = comp.kind === "nl" ? `League ${group[0]}, group ${group.slice(1)}` : `Group ${group}`;
  const matches = comp.matches.filter((m) => m.group === group);
  return (
    <section className="rounded-[3px] bg-card p-3">
      <h3 className="mb-2 text-xl">{title}</h3>
      <ol className="grid gap-1">
        {rows.map((r, i) => {
          const gd = r.gf - r.ga;
          return (
            <li key={r.code} className={`flex items-center gap-2.5 rounded-[3px] px-2 py-1.5 ${i < 2 ? "bg-white/[0.06]" : ""}`}>
              <span className="num w-5 text-center font-bold text-muted">{i + 1}</span>
              {world.intl!.nations[r.code] ? <Flag code={r.code} name={world.intl!.nations[r.code].name} height={16} /> : <span className="w-[21px]" />}
              <span className="min-w-0 flex-1 truncate font-semibold">{world.intl!.nations[r.code]?.name ?? slotName(r.code)}</span>
              <span className="num w-10 text-right text-xs text-muted" title="Played">{r.played} pl</span>
              <span className={`num w-10 text-right text-sm ${gd > 0 ? "text-pos" : gd < 0 ? "text-neg" : "text-muted"}`} title="Goal difference">{gd > 0 ? "+" : ""}{gd}</span>
              <span className="num w-10 text-right text-2xl font-extrabold leading-none" title="Points">{r.points}</span>
            </li>
          );
        })}
      </ol>
      <details className="mt-2">
        <summary className="cursor-pointer text-sm text-muted">Matches</summary>
        <ul className="mt-1 grid gap-1">
          {matches.map((m) => <li key={m.id}><MatchRow world={world} m={m} /></li>)}
        </ul>
      </details>
    </section>
  );
}

/** A knockout round: a card per tie, its legs inside. */
function RoundPanel({ world, comp, round }: { world: GameWorld; comp: IntlComp; round: string }) {
  const matches = comp.matches.filter((m) => m.round === round);
  const ties = [...new Set(matches.map((m) => m.tie ?? 0))];
  return (
    <section>
      <h2 className="mb-2 text-2xl">{round}</h2>
      <ul className="grid gap-2 md:grid-cols-2">
        {ties.map((t) => {
          const legs = matches.filter((m) => (m.tie ?? 0) === t);
          const r = tieResult(comp, round, t);
          return (
            <li key={t} className="grid gap-1 rounded-[3px] bg-card p-2">
              {legs.map((m) => <MatchRow key={m.id} world={world} m={m} winner={r?.winner} />)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function slotName(code: string): string {
  const m = /^([WL])-(QF\d)$/.exec(code);
  return m ? `${m[1] === "W" ? "Winner" : "Loser"} ${m[2]}` : code;
}

function MatchRow({ world, m, winner }: { world: GameWorld; m: IntlMatch; winner?: string }) {
  const intl = world.intl!;
  const name = (c: string) => intl.nations[c]?.name ?? slotName(c);
  const side = (c: string) => (winner ? (winner === c ? "font-bold" : "text-muted") : "");
  const scorers = (s: 0 | 1) => {
    const goals = new Map<string, number>();
    for (const x of m.scorers ?? []) if (x.side === s && world.players[x.id]) goals.set(world.players[x.id].name, (goals.get(world.players[x.id].name) ?? 0) + 1);
    return [...goals].map(([n, g]) => (g > 1 ? `${n} ${g}` : n));
  };
  return (
    <div className="rounded-[3px] px-2 py-1.5 text-sm">
      <p className="num text-[11px] text-dim">{formatDate(m.date)}</p>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <span className={`flex min-w-0 items-center justify-end gap-2 text-right ${side(m.home)}`}>
          <span className="truncate">{name(m.home)}</span>{intl.nations[m.home] && <Flag code={m.home} name={name(m.home)} height={14} />}
        </span>
        <span className={`num min-w-14 rounded-[3px] px-2 py-0.5 text-center text-base font-extrabold ${m.score ? "bg-white/10" : "text-dim"}`}>
          {m.score ? `${m.score[0]}-${m.score[1]}` : "v"}
        </span>
        <span className={`flex min-w-0 items-center gap-2 ${side(m.away)}`}>
          {intl.nations[m.away] && <Flag code={m.away} name={name(m.away)} height={14} />}<span className="truncate">{name(m.away)}</span>
        </span>
      </div>
      {(m.aet || m.pens || m.real) && (
        <p className="text-center text-[11px] text-dim">{m.pens ? `${m.pens[0]}-${m.pens[1]} on penalties` : m.aet ? "after extra time" : ""}{m.real ? "real result" : ""}</p>
      )}
      {m.scorers && m.scorers.length > 0 && (
        <p className="grid grid-cols-2 gap-6 text-[11px] text-muted">
          <span className="truncate text-right">{scorers(0).join(", ")}</span>
          <span className="truncate">{scorers(1).join(", ")}</span>
        </p>
      )}
    </div>
  );
}
