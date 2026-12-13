/**
 * Match report: score, timeline, team stats and player ratings.
 */
import { Link, useParams } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import type { MatchEvent, TeamMatchStats } from "../../engine/types";
import { fixtureLabel } from "../lib/select";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, MatchRating, PageTitle, Panel } from "../components/bits";
import { GoalList } from "../components/GoalList";
import { kits, matchWash } from "../lib/theme";

export function MatchScreen() {
  const world = useWorld();
  const { fixtureId } = useParams();
  const f = world.fixtures.find((x) => x.id === fixtureId);
  const summary = fixtureId ? world.results[fixtureId] : undefined;
  if (!f || !summary) return <Empty>This match report isn't available.</Empty>;
  const home = world.clubs[f.homeId];
  const away = world.clubs[f.awayId];
  const kit = kits(home.colors, away.colors);
  const label = fixtureLabel(world, f);
  const name = (id: string | null) => (id ? world.players[id]?.name ?? "Unknown" : "");

  return (
    <div>
      <PageTitle kicker={`${label.comp} · ${label.stage} · ${formatDate(f.date)}`} title="Match report" />

      <section className="card overflow-hidden mb-5" style={{ backgroundImage: matchWash(kit.home, kit.away) }}>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-6 px-6 py-8">
          <Link to={`/club/${home.id}`} className="flex flex-row-reverse items-center gap-4 text-right">
            <ClubBadge club={home} size={72} />
            <span className="font-display text-3xl font-bold">{home.name}</span>
          </Link>
          <div className="text-center">
            <div className="num text-6xl font-bold tracking-tight">
              {summary.homeGoals}<span className="text-dim mx-2">-</span>{summary.awayGoals}
            </div>
            <div className="label mt-1">Full time</div>
          </div>
          <Link to={`/club/${away.id}`} className="flex items-center gap-4">
            <ClubBadge club={away} size={72} />
            <span className="font-display text-3xl font-bold">{away.name}</span>
          </Link>
        </div>
        <div className="grid grid-cols-2 gap-6 px-6 pb-6 text-sm">
          <GoalList events={summary.keyEvents} side="home" name={name} align="right" />
          <GoalList events={summary.keyEvents} side="away" name={name} />
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Stats">
          <StatsCompare home={summary.home} away={summary.away} />
        </Panel>
        <Panel title="Timeline">
          <ul className="space-y-1.5 text-sm">
            {summary.keyEvents.map((e, i) => (
              <li key={i} className={`flex gap-2 ${e.side === "away" ? "flex-row-reverse text-right" : ""}`}>
                <span className="num text-muted w-10 shrink-0">{minute(e)}</span>
                <span>{icon(e)} {describe(e, name)}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Player ratings">
          <div className="grid grid-cols-2 gap-4 text-sm">
            {(["home", "away"] as const).map((side) => {
              // Substitutions: who came on (with his rating) and when, and when starters went off.
              const subs = summary.keyEvents.filter((e) => e.type === "sub" && e.side === side && e.otherPlayerId);
              const off = new Map(subs.map((e) => [e.playerId!, e]));
              return (
                <ul key={side} className="space-y-1">
                  {(summary.lineups?.[side] ?? []).map((id) => (
                    <li key={id} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Link to={`/player/${id}`} className="truncate hover:text-accent">{name(id)}</Link>
                        {off.has(id) && <span className="num text-xs text-neg shrink-0" title="Substituted">↓{minute(off.get(id)!)}</span>}
                      </span>
                      {summary.ratings[id] !== undefined && <MatchRating value={summary.ratings[id]} />}
                    </li>
                  ))}
                  {subs.length > 0 && <li className="label pt-2">Substitutes</li>}
                  {subs.map((e) => (
                    <li key={e.otherPlayerId} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <Link to={`/player/${e.otherPlayerId}`} className="truncate hover:text-accent">{name(e.otherPlayerId)}</Link>
                        <span className="num text-xs text-pos shrink-0" title="Came on">↑{minute(e)}</span>
                        {off.has(e.otherPlayerId!) && <span className="num text-xs text-neg shrink-0" title="Substituted">↓{minute(off.get(e.otherPlayerId!)!)}</span>}
                      </span>
                      {summary.ratings[e.otherPlayerId!] !== undefined && <MatchRating value={summary.ratings[e.otherPlayerId!]} />}
                    </li>
                  ))}
                </ul>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function minute(e: MatchEvent): string {
  return e.addedTime ? `${e.minute}+${e.addedTime}'` : `${e.minute}'`;
}

function icon(e: MatchEvent): string {
  switch (e.type) {
    case "goal": case "penalty_goal": case "own_goal": return "⚽";
    case "penalty_miss": return "✕";
    case "yellow": return "🟨";
    case "red": return "🟥";
    case "sub": return "⇄";
    case "injury": return "✚";
    default: return "•";
  }
}

function describe(e: MatchEvent, name: (id: string | null) => string): string {
  switch (e.type) {
    case "goal": return `${name(e.playerId)}${e.otherPlayerId ? ` (assist ${name(e.otherPlayerId)})` : ""}`;
    case "penalty_goal": return `${name(e.playerId)} (penalty)`;
    case "own_goal": return `${name(e.playerId)} (own goal)`;
    case "penalty_miss": return `${name(e.playerId)} misses a penalty`;
    case "sub": return `${name(e.otherPlayerId)} on, ${name(e.playerId)} off`;
    case "injury": return `${name(e.playerId)} injured`;
    default: return name(e.playerId);
  }
}

function StatsCompare({ home, away }: { home: TeamMatchStats; away: TeamMatchStats }) {
  const rows: [string, number, number, boolean?][] = [
    ["Possession", home.possession, away.possession, true],
    ["xG", home.xg, away.xg],
    ["Shots", home.shots, away.shots],
    ["On target", home.shotsOnTarget, away.shotsOnTarget],
    ["Passes", home.passes, away.passes],
    ["Pass accuracy", home.passAccuracy, away.passAccuracy, true],
    ["Corners", home.corners, away.corners],
    ["Fouls", home.fouls, away.fouls],
    ["Yellow cards", home.yellow, away.yellow],
    ["Red cards", home.red, away.red],
  ];
  return (
    <ul className="space-y-3 text-sm">
      {rows.map(([label, h, a, isPct]) => {
        const total = h + a || 1;
        const fmt = (n: number) => (label === "xG" ? n.toFixed(2) : isPct ? `${Math.round(n)}%` : String(n));
        return (
          <li key={label}>
            <div className="flex justify-between num"><span className="font-semibold">{fmt(h)}</span><span className="label">{label}</span><span className="font-semibold">{fmt(a)}</span></div>
            <div className="mt-1 flex h-1.5 gap-0.5">
              <span className="rounded-l-full bg-accent" style={{ width: `${(h / total) * 100}%` }} />
              <span className="rounded-r-full bg-line-strong" style={{ width: `${(a / total) * 100}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
