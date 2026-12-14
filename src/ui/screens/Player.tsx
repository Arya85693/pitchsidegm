/**
 * Player profile: ratings, attributes, contract, season stats and a scout's note. Academy
 * prospects get the same page with a scouts' potential range in place of the market panels.
 */
import { lastAgeFor } from "../../engine/academy";
import { potentialRange, RealTag } from "./Academy";
import { settlingNote } from "../../engine/settling";
import { fitLabel, fitReason, systemFit } from "../../engine/managers";
import { Link, useParams } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { overallAt } from "../../engine/ratings";
import { ATTRIBUTE_KEYS, type Attributes, type Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { Bar, ClubBadge, Empty, Panel, PosTag, Rating, StatusTag } from "../components/bits";
import { TransferPanel } from "../components/TransferPanel";
import { TalkPanel } from "../components/Talk";
import { money, wage } from "../lib/format";
import { clubBand, clubWash, themeVars } from "../lib/theme";
import { age, ovr, seasonTotals } from "../lib/select";

const LABELS: Record<keyof Attributes, string> = {
  pace: "Pace", finishing: "Finishing", longShots: "Long shots", passing: "Passing", vision: "Vision",
  crossing: "Crossing", dribbling: "Dribbling", tackling: "Tackling", positioning: "Positioning",
  aerial: "Aerial", strength: "Strength", stamina: "Stamina", goalkeeping: "Goalkeeping",
};

export function PlayerScreen() {
  const world = useWorld();
  const { run } = useGame();
  const { playerId } = useParams();
  const prospect = !!playerId && !world.players[playerId] && !!world.prospects?.[playerId];
  const p = playerId ? world.players[playerId] ?? world.prospects?.[playerId] : undefined;
  if (!p) return <Empty>Player not found.</Empty>;
  const starred = world.shortlist?.includes(p.id);
  const club = p.clubId ? world.clubs[p.clubId] : null;
  const totals = seasonTotals(p, world.meta.season);
  const isGk = p.positions[0] === "GK";
  const attrs = ATTRIBUTE_KEYS.filter((k) => (isGk ? true : k !== "goalkeeping"));
  const seasons = [...new Set(p.stats.map((s) => s.season))].sort().reverse();
  const leagueApps = p.stats.filter((s) => s.season === world.meta.season && s.clubId === p.clubId && s.competitionId === club?.leagueId).reduce((n, s) => n + s.apps, 0);
  const settling = settlingNote(p, world.meta.date, leagueApps);

  return (
    // The club's colours on the player's page, as on the club's own.
    <div style={club ? themeVars(club.colors) : undefined}>
      <div className="card mb-5 overflow-hidden" style={club ? { backgroundImage: clubWash(club.colors) } : undefined}>
      {club && <div className="h-2" style={{ background: clubBand(club.colors) }} />}
      <div className="p-5 flex flex-wrap items-center gap-6">
        <div className="flex items-center gap-4">
          <div className="text-center">
            <Rating value={ovr(p)} size="lg" />
            <p className="label">Overall</p>
          </div>
          <div className="text-center">
            <span className="num text-4xl font-bold text-muted">{prospect && club ? potentialRange(p, age(world, p), lastAgeFor(club)) : p.potential}</span>
            <p className="label">{prospect ? "Potential (scouts' range)" : "Potential"}</p>
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">{p.positions.map((x) => <PosTag key={x} pos={x} />)}</div>
          <h1 className="text-5xl leading-none mt-1">{p.name}</h1>
          <p className="text-muted mt-1">
            {age(world, p)} years · {p.nationalityName}
            {p.height ? ` · ${p.height} cm` : ""}
            {p.shirtNumber ? ` · #${p.shirtNumber}` : ""}
            {p.captain ? " · Captain" : ""}
            {p.academy && !prospect ? " · Academy graduate" : ""}
          </p>
          {prospect && (
            <p className="mt-1 text-sm text-muted">
              Academy prospect{p.realYouth ? <RealTag /> : null} · not yet in the first team
            </p>
          )}
          {(p.loanFrom || p.transferStatus !== "none") && !p.retired && (
            <p className="mt-2"><StatusTag player={p} withReason /></p>
          )}
          {p.loanFrom && p.loan && (
            <p className="mt-1 text-sm text-muted">
              On loan from <Link to={`/club/${p.loanFrom}`} className="hover:text-accent">{world.clubs[p.loanFrom].name}</Link> until {formatDay(p.loan.until)}
            </p>
          )}
          {settling && <p className="mt-1 text-sm text-muted">{settling}</p>}
          {!p.retired && p.retirePlan?.retire && p.retirePlan.season === world.meta.season && (
            <p className="mt-1 text-sm font-semibold text-warn">Retires at the end of the season</p>
          )}
          {p.retired && (
            <p className="mt-1 text-sm font-semibold text-neg">
              {p.leftFor === "abroad" ? `Moved abroad in ${p.retired}` : `Retired in ${p.retired}`}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Link to={`/scout?like=${p.id}`} className="btn text-sm">Find similar</Link>
          {p.clubId !== world.meta.userClubId && !p.retired && !prospect && (
            <button className={`btn text-sm ${starred ? "btn-primary" : ""}`} onClick={() => run({ type: "toggleShortlist", playerId: p.id })}>
              {starred ? "★ Shortlisted" : "☆ Shortlist"}
            </button>
          )}
        </div>
        {club && (
          <Link to={`/club/${club.id}`} className="ml-auto flex items-center gap-3 hover:text-accent">
            <ClubBadge club={club} size={52} />
            <span className="font-display text-2xl font-bold">{club.name}</span>
          </Link>
        )}
      </div>
      </div>

      {p.injury && p.injury.until > world.meta.date && (
        <div className="card border-neg p-3 mb-5 text-sm">
          <span className="text-neg font-semibold">Injured:</span> {p.injury.description}. Expected back {formatDay(p.injury.until)}.
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Attributes">
          <ul className="space-y-2">
            {attrs.map((k) => (
              <li key={k} className="grid grid-cols-[110px_1fr_32px] items-center gap-3 text-sm">
                <span className="text-muted">{LABELS[k]}</span>
                <Bar value={p.attrs[k]} />
                <span className="num text-right font-semibold">{p.attrs[k]}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted">
            {p.realYouth
              ? "A real academy player. His ratings are estimated from his age, his academy and how highly the press rates him."
              : p.generated
              ? "Academy player created by the game."
              : "Starting attributes were calculated from this player's real per-90 statistics, not copied from any game."}
          </p>
        </Panel>

        <div className="grid gap-5 content-start">
          {club?.id === world.meta.userClubId && !p.loanFrom && !p.retired && !prospect && <TalkPanel player={p} />}
          <Panel title="Contract & value">
            {prospect ? (
              <p className="text-sm text-muted">Academy player: no professional contract yet. He can be promoted to the first team from the Academy screen.</p>
            ) : p.retired ? (
              <p className="text-sm text-muted">No longer playing in the five leagues this game covers.</p>
            ) : (
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">Market value</dt><dd className="num text-right font-semibold">{money(p.value)}</dd>
              <dt className="text-muted">Wage</dt><dd className="num text-right">{wage(p.contract.wage)}</dd>
              <dt className="text-muted">Contract ends</dt><dd className="num text-right">June {p.contract.expires}</dd>
              <dt className="text-muted">At club since</dt><dd className="num text-right">{p.joined.slice(0, 4)}</dd>
              <dt className="text-muted">Condition</dt><dd className="num text-right">{p.condition}%</dd>
              {p.sharpness !== undefined && <><dt className="text-muted" title="Short of games after a long injury: back to 100% with match minutes">Match sharpness</dt><dd className="num text-right text-warn">{Math.floor(p.sharpness)}%</dd></>}
              <dt className="text-muted">Morale</dt><dd className="num text-right">{p.morale}</dd>
              {p.away && p.away.until > world.meta.date && <><dt className="text-muted">{p.away.holiday ? "On holiday" : `With ${world.intl?.nations[p.away.nation]?.name ?? p.away.nation}`}</dt><dd className="num text-right text-warn">back {formatDay(p.away.until)}</dd></>}
              {p.intl && <><dt className="text-muted" title="For his country in this save">Caps · goals</dt><dd className="num text-right"><Link to="/international" className="hover:text-accent">{p.intl.caps} · {p.intl.goals}</Link></dd></>}
              {p.intl?.honours?.length ? <><dt className="text-muted">Won</dt><dd className="text-right">{p.intl.honours.join(", ")}</dd></> : null}
            </dl>
            )}
          </Panel>
          {!prospect && <TransferPanel player={p} />}
          <Panel title="Best positions">
            <ul className="grid grid-cols-3 gap-2 text-sm">
              {bestPositions(p).map(({ pos, r }) => (
                <li key={pos} className="flex items-center gap-2"><PosTag pos={pos} /><span className="num font-semibold">{r}</span></li>
              ))}
            </ul>
          </Panel>
          {world.managers && (
            <Panel title="System fit">
              {p.clubId && (
                <p className="text-sm">
                  {p.clubId === world.meta.userClubId ? "With your tactics: " : "At his club: "}
                  <span className="font-semibold">{fitLabel(systemFit(world, p))}</span> <span className="text-muted">{fitReason(world, p)}</span>
                </p>
              )}
              {p.clubId !== world.meta.userClubId && (
                <p className="text-sm mt-1">
                  With your tactics: <span className="font-semibold">{fitLabel(systemFit(world, p, world.meta.userClubId, false))}</span>{" "}
                  <span className="text-muted">(the scout's estimate; how he gets on with you only shows once he plays)</span>
                </p>
              )}
            </Panel>
          )}
          <Panel title="Scout's note">
            <p className="text-sm text-muted">{scoutNote(p)}</p>
            <ul className="mt-3 flex flex-wrap gap-2 text-xs">
              {personalityTags(p).map((t) => (
                <li key={t} className="rounded bg-white/5 px-2 py-1">{t}</li>
              ))}
            </ul>
          </Panel>
        </div>

        <Panel title={`Season ${world.meta.season}`}>
          {prospect && <p className="text-sm text-muted mb-3">Youth matches aren't simulated: his first-team record starts when he is promoted.</p>}
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">Appearances</dt><dd className="num text-right">{totals.apps} ({totals.starts} starts)</dd>
            <dt className="text-muted">Minutes</dt><dd className="num text-right">{totals.minutes}</dd>
            {isGk ? (
              <>
                <dt className="text-muted">Clean sheets</dt><dd className="num text-right">{totals.cleanSheets}</dd>
                <dt className="text-muted">Saves</dt><dd className="num text-right">{totals.saves}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted">Goals</dt><dd className="num text-right">{totals.goals}</dd>
                <dt className="text-muted">Assists</dt><dd className="num text-right">{totals.assists}</dd>
                <dt className="text-muted">xG</dt><dd className="num text-right">{totals.xg}</dd>
                <dt className="text-muted">Shots (on target)</dt><dd className="num text-right">{totals.shots} ({totals.shotsOnTarget})</dd>
                <dt className="text-muted">Key passes</dt><dd className="num text-right">{totals.keyPasses}</dd>
                <dt className="text-muted">Tackles + interceptions</dt><dd className="num text-right">{totals.tackles + totals.interceptions}</dd>
              </>
            )}
            <dt className="text-muted">Average rating</dt><dd className="num text-right font-semibold">{totals.apps ? totals.avgRating.toFixed(2) : "–"}</dd>
            <dt className="text-muted">Cards</dt><dd className="num text-right">{totals.yellow} Y · {totals.red} R</dd>
          </dl>
          {seasons.length > 1 && (
            <table className="table-broadcast text-sm mt-4">
              <thead><tr><th>Season</th><th className="text-right">Apps</th><th className="text-right">G</th><th className="text-right">A</th></tr></thead>
              <tbody>
                {seasons.map((s) => {
                  const t = seasonTotals(p, s);
                  return <tr key={s}><td className="num">{s}</td><td className="num text-right">{t.apps}</td><td className="num text-right">{t.goals}</td><td className="num text-right">{t.assists}</td></tr>;
                })}
              </tbody>
            </table>
          )}
        </Panel>
      </div>

      {((p.history && p.history.length > 0) || prospect) && <Progression player={p} current={ovr(p)} season={world.meta.season} hidePotential={prospect} />}
    </div>
  );
}

/** Overall and potential at the end of every season played in this save, plus today. */
function Progression({ player, current, season, hidePotential = false }: { player: Player; current: number; season: string; hidePotential?: boolean }) {
  const world = useWorld();
  const rows = [...(player.history ?? []), ...(player.retired ? [] : [{ season, clubId: player.clubId, overall: current, potential: player.potential, value: player.value }])];
  const w = 560;
  const h = 120;
  const lo = Math.min(...rows.map((r) => r.overall)) - 3;
  const hi = Math.max(...rows.map((r) => (hidePotential ? r.overall + 6 : r.potential))) + 3;
  const x = (i: number) => (rows.length === 1 ? w / 2 : 24 + (i * (w - 48)) / (rows.length - 1));
  const y = (v: number) => h - 16 - ((v - lo) / Math.max(1, hi - lo)) * (h - 32);
  const line = (key: "overall" | "potential") => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(" ");
  return (
    <Panel title="Career progression" className="mt-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Overall and potential by season">
          {!hidePotential && <path d={line("potential")} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={2} strokeDasharray="4 4" />}
          <path d={line("overall")} fill="none" stroke="var(--color-accent)" strokeWidth={2.5} />
          {rows.map((r, i) => (
            <g key={r.season}>
              <circle cx={x(i)} cy={y(r.overall)} r={3.5} fill="var(--color-accent)" />
              <text x={x(i)} y={y(r.overall) - 8} textAnchor="middle" className="num" fontSize={11} fill="currentColor">{r.overall}</text>
            </g>
          ))}
        </svg>
        <table className="table-broadcast text-sm">
          <thead><tr><th>Season</th><th>Club</th><th className="text-right">Ovr</th>{!hidePotential && <th className="text-right">Pot</th>}{!hidePotential && <th className="text-right">Value</th>}</tr></thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.season}>
                <td className="num">{r.season}{r.season === season && !player.retired ? " (now)" : ""}</td>
                <td>{r.clubId ? world.clubs[r.clubId]?.shortName ?? "–" : "Free agent"}</td>
                <td className="num text-right font-semibold">{r.overall}</td>
                {!hidePotential && <td className="num text-right text-muted">{r.potential}</td>}
                {!hidePotential && <td className="num text-right">{money(r.value)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

/** What the coaching staff can tell about a player's character, without exact numbers. */
function personalityTags(p: Player): string[] {
  const { loyalty, ambition, professionalism } = p.personality;
  const tags: string[] = [];
  if (professionalism >= 16) tags.push("Model professional");
  else if (professionalism <= 5) tags.push("Lax in training");
  if (loyalty >= 16) tags.push("Fiercely loyal");
  else if (loyalty <= 5) tags.push("Mercenary streak");
  if (ambition >= 16) tags.push("Hungry for trophies");
  else if (ambition <= 5) tags.push("Content where they are");
  if (!tags.length) tags.push("Steady character");
  return tags;
}

function bestPositions(p: Player) {
  const all = ["GK", "CB", "RB", "LB", "DM", "CM", "AM", "RM", "LM", "RW", "LW", "ST"] as const;
  return all
    .map((pos) => ({ pos, r: overallAt(p.attrs, pos) }))
    .sort((a, b) => b.r - a.r)
    .slice(0, 6);
}

/** A short plain-English summary from the player's top and bottom attributes. */
function scoutNote(p: Player): string {
  const keys = ATTRIBUTE_KEYS.filter((k) => k !== "goalkeeping" || p.positions[0] === "GK");
  const sorted = [...keys].sort((a, b) => p.attrs[b] - p.attrs[a]);
  const top = sorted.slice(0, 2).map((k) => LABELS[k].toLowerCase());
  const weak = sorted[sorted.length - 1];
  const growth = p.potential - ovr(p);
  const parts = [`Stands out for ${top[0]} and ${top[1]}.`];
  if (p.attrs[weak] < 55) parts.push(`${LABELS[weak]} is a weakness.`);
  if (growth >= 8) parts.push("Plenty of room to grow.");
  else if (growth <= 1) parts.push("At or near their peak.");
  return parts.join(" ");
}
