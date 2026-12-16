/**
 * Injury report: a banner with who is out, then a card for everyone injured (what is wrong,
 * how long, recovery so far and the matches he misses) and the suspended players.
 */
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { daysBetween, formatDay } from "../../engine/calendar";
import type { Fixture, Player } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, PlayerLink, PosTag } from "../components/bits";
import { Tile } from "../components/kit";
import { PageHead, RatingBlock } from "../components/SquadKit";
import { KitShirt } from "../components/KitShirt";
import { fixtureLabel, ovr, squad, userClub } from "../lib/select";
import { Tip } from "../components/Tip";

/** How bad an injury is, from its total length in days. */
export function severity(days: number): { label: string; tone: string } {
  if (days <= 14) return { label: "Minor", tone: "text-warn" };
  if (days <= 42) return { label: "Moderate", tone: "text-accent" };
  return { label: "Serious", tone: "text-neg" };
}

/** "3 days", "1 week", "5 weeks" */
function duration(days: number): string {
  if (days < 14) return `${days} day${days === 1 ? "" : "s"}`;
  const weeks = Math.round(days / 7);
  return `${weeks} week${weeks === 1 ? "" : "s"}`;
}

/** The club's unplayed fixtures from today up to (not including) the given date. */
function fixturesBefore(world: GameWorld, clubId: string, until: string): Fixture[] {
  return world.fixtures
    .filter((f) => !f.result && (f.homeId === clubId || f.awayId === clubId) && f.date >= world.meta.date && f.date < until)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function InjuriesScreen() {
  const world = useWorld();
  const club = userClub(world);
  const { hash } = useLocation();
  const players = squad(world, club.id);
  const injured = players
    .filter((p) => p.injury && p.injury.until > world.meta.date)
    .sort((a, b) => (a.injury!.until < b.injury!.until ? -1 : 1));
  const suspended = players.filter((p) => (p.suspendedMatches ?? 0) > 0);
  const keyPlayers = new Set([...players].sort((a, b) => ovr(b) - ovr(a)).slice(0, 3).map((p) => p.id));
  const keyOut = injured.filter((p) => keyPlayers.has(p.id)).length;
  const longest = injured.length ? daysBetween(world.meta.date, injured[injured.length - 1].injury!.until) : 0;

  // Arriving from the dashboard: bring the chosen player's card into view.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [hash]);

  return (
    <div data-injury-report>
      <Tip id="injuries">Who's out, what's wrong and roughly when he'll be back.</Tip>
      <PageHead title="Injury report" facts={[
        ["Injured", injured.length, injured.length || suspended.length ? `${players.length - injured.length - suspended.length} of ${players.length} available` : "Everyone is fit and available"],
        ["Suspended", suspended.length],
        ["Key players out", keyOut, "Of your best three"],
        ["Longest out", injured.length ? duration(longest) : "–", injured.length ? injured[injured.length - 1].name : undefined],
      ]} />

      {injured.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {injured.map((p) => (
            <InjuryCard key={p.id} player={p} key3={keyPlayers.has(p.id)} highlighted={hash === `#p-${p.id}`} />
          ))}
        </div>
      )}

      {suspended.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-2xl">Suspended</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suspended.map((p) => (
              <div key={p.id} id={`p-${p.id}`} className={`player-tile flex items-center gap-3 ${hash === `#p-${p.id}` ? "ring-2 ring-accent" : ""}`} style={{ "--group": "var(--color-neg)" } as React.CSSProperties}>
                <KitShirt player={p} club={club} size={40} />
                <div className="min-w-0 flex-1">
                  <PosTag pos={p.positions[0]} />
                  <span className="ml-2 font-semibold"><PlayerLink player={p} /></span>
                </div>
                <span className="text-right">
                  <span className="num block text-3xl font-extrabold leading-none text-neg">{p.suspendedMatches}</span>
                  <span className="text-xs text-muted">match{p.suspendedMatches === 1 ? "" : "es"} out</span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {injured.length === 0 && suspended.length === 0 && (
        <Tile className="py-10 text-center"><p className="font-display text-2xl">No injuries or suspensions</p></Tile>
      )}
    </div>
  );
}

const SEVERITY_TONE = { Minor: "var(--color-warn)", Moderate: "#F08A4B", Serious: "var(--color-neg)" } as Record<string, string>;

function InjuryCard({ player: p, key3, highlighted }: { player: Player; key3: boolean; highlighted: boolean }) {
  const world = useWorld();
  const injury = p.injury!;
  const today = world.meta.date;
  const left = daysBetween(today, injury.until);
  const total = injury.since ? daysBetween(injury.since, injury.until) : null;
  const sev = severity(total ?? left);
  const progress = total ? Math.min(100, Math.max(0, Math.round(((total - left) / total) * 100))) : null;
  const missing = fixturesBefore(world, p.clubId!, injury.until);
  const origin = injury.fixtureId ? world.fixtures.find((f) => f.id === injury.fixtureId) : undefined;
  const originOpponent = origin ? world.clubs[origin.homeId === p.clubId ? origin.awayId : origin.homeId] : undefined;
  const club = p.clubId ? world.clubs[p.clubId] : null;

  return (
    <section id={`p-${p.id}`} className={`tile overflow-hidden !p-0 ${highlighted ? "ring-2 ring-accent" : ""}`} style={{ background: "var(--color-card)" }}>
      <div className="flex items-center gap-3 px-4 py-3" style={{ background: `color-mix(in oklab, ${SEVERITY_TONE[sev.label]} 26%, var(--color-card))` }}>
        <KitShirt player={p} club={club} size={44} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-xs">
            <PosTag pos={p.positions[0]} />
            {key3 && <span className="font-bold text-accent">Key player</span>}
          </p>
          <h2 className="truncate font-display text-2xl font-bold uppercase leading-tight"><PlayerLink player={p} /></h2>
        </div>
        <RatingBlock value={ovr(p)} size="sm" />
      </div>

      <div className="grid gap-4 p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-display text-2xl font-bold leading-tight">{injury.description}</p>
            <p className="text-sm font-semibold" style={{ color: SEVERITY_TONE[sev.label] }}>{sev.label}{total ? `, ${duration(total)}` : ""}</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-muted">Back in</p>
            <p className="num text-4xl font-extrabold leading-none">{duration(left)}</p>
            <p className="text-sm text-muted">{formatDay(injury.until)}</p>
          </div>
        </div>

        {progress !== null && (
          <div>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-muted">Recovery</span>
              <span className="num font-semibold">{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden bg-line">
              <div className="h-full bg-pos" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        <p className="text-sm text-muted">
          Injured {injury.since ? formatDay(injury.since) : "before the save began"}
          {origin && originOpponent && (
            <>
              {", "}
              <Link to={`/match/${origin.id}`} className="text-text hover:text-accent">
                vs {originOpponent.shortName}, {fixtureLabel(world, origin).short}
              </Link>
            </>
          )}
        </p>

        <div>
          <p className="mb-2 font-display text-lg font-bold">
            {missing.length === 0 ? "Misses no matches" : `Will miss ${missing.length} match${missing.length === 1 ? "" : "es"}`}
          </p>
          {missing.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {missing.slice(0, 6).map((f) => {
                const home = f.homeId === p.clubId;
                const opp = world.clubs[home ? f.awayId : f.homeId];
                return (
                  <li key={f.id} className="flex items-center gap-2 rounded-sm bg-raised px-2 py-1.5 text-sm" title={`${formatDay(f.date)}, ${fixtureLabel(world, f).short}`}>
                    <ClubBadge club={opp} size={20} />
                    <span>
                      <span className="block leading-tight">{opp.shortName} ({home ? "H" : "A"})</span>
                      <span className="num block text-xs text-muted">{formatDay(f.date)}</span>
                    </span>
                  </li>
                );
              })}
              {missing.length > 6 && <li className="self-center text-sm text-muted">and {missing.length - 6} more</li>}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
