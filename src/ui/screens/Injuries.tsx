/**
 * Injury report: everyone at the user's club who is injured or suspended, what is wrong,
 * when they are due back and which matches they will miss.
 */
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { daysBetween, formatDay } from "../../engine/calendar";
import type { Fixture, Player } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, Panel, PlayerLink, PosTag, Rating } from "../components/bits";
import { fixtureLabel, ovr, squad, userClub } from "../lib/select";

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

  // Arriving from the dashboard: bring the chosen player's card into view.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [hash]);

  return (
    <div className="grid gap-5">
      <Panel title="Injury report">
        <p className="text-sm text-muted">
          {injured.length === 0 && suspended.length === 0
            ? "Everyone is fit and available."
            : [
                injured.length && `${injured.length} injured`,
                suspended.length && `${suspended.length} suspended`,
              ].filter(Boolean).join(" · ")}
        </p>
      </Panel>

      {injured.length > 0 && (
        <div className="grid gap-5 md:grid-cols-2">
          {injured.map((p) => (
            <InjuryCard key={p.id} player={p} key3={keyPlayers.has(p.id)} highlighted={hash === `#p-${p.id}`} />
          ))}
        </div>
      )}

      {suspended.length > 0 && (
        <Panel title="Suspended">
          <ul className="space-y-2 text-sm">
            {suspended.map((p) => (
              <li key={p.id} id={`p-${p.id}`} className="flex items-center gap-2">
                <span className="inline-block h-3 w-2 bg-neg rounded-[1px] shrink-0" />
                <PosTag pos={p.positions[0]} />
                <span className="whitespace-nowrap font-semibold"><PlayerLink player={p} /></span>
                <span className="text-muted">
                  out for the next {p.suspendedMatches} match{p.suspendedMatches === 1 ? "" : "es"}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {injured.length === 0 && suspended.length === 0 && <Empty>No injuries or suspensions.</Empty>}
    </div>
  );
}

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

  return (
    <section id={`p-${p.id}`} className={`card ${highlighted ? "ring-2 ring-accent" : ""}`}>
      <header className="flex items-center gap-3 px-4 pt-3 pb-2 border-b border-line">
        <PosTag pos={p.positions[0]} />
        <h2 className="text-lg font-semibold whitespace-nowrap truncate min-w-0"><PlayerLink player={p} /></h2>
        {key3 && <span className="label text-accent shrink-0">Key player</span>}
        <span className="ml-auto shrink-0"><Rating value={ovr(p)} size="sm" /></span>
      </header>

      <div className="p-4 grid gap-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div>
            <dt className="label">Injury</dt>
            <dd className="font-semibold">{injury.description}</dd>
          </div>
          <div>
            <dt className="label">Severity</dt>
            <dd className={`font-semibold ${sev.tone}`}>{sev.label}{total ? ` (${duration(total)})` : ""}</dd>
          </div>
          <div>
            <dt className="label">Injured</dt>
            <dd>
              {injury.since ? formatDay(injury.since) : "Before the save began"}
              {origin && originOpponent && (
                <span className="block text-muted">
                  <Link to={`/match/${origin.id}`} className="hover:text-accent">
                    vs {originOpponent.shortName}, {fixtureLabel(world, origin).short}
                  </Link>
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="label">Expected back</dt>
            <dd className="font-semibold">{formatDay(injury.until)}</dd>
            <dd className="text-muted">in {duration(left)}</dd>
          </div>
        </dl>

        {progress !== null && (
          <div>
            <div className="flex justify-between text-xs text-muted mb-1">
              <span>Recovery</span>
              <span className="num">{progress}%</span>
            </div>
            <div className="h-1.5 rounded bg-line overflow-hidden">
              <div className="h-full bg-pos" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        <div>
          <p className="label mb-1.5">
            {missing.length === 0 ? "Misses no matches" : `Will miss ${missing.length} match${missing.length === 1 ? "" : "es"}`}
          </p>
          {missing.length > 0 && (
            <ul className="divide-y divide-line text-sm">
              {missing.slice(0, 6).map((f) => {
                const home = f.homeId === p.clubId;
                const opp = world.clubs[home ? f.awayId : f.homeId];
                return (
                  <li key={f.id} className="flex items-center gap-2 py-1.5">
                    <span className="num text-muted w-24 shrink-0">{formatDay(f.date)}</span>
                    <ClubBadge club={opp} size={18} />
                    <span className="truncate min-w-0">{opp.shortName} ({home ? "H" : "A"})</span>
                    <span className="ml-auto text-muted shrink-0">{fixtureLabel(world, f).short}</span>
                  </li>
                );
              })}
              {missing.length > 6 && <li className="py-1.5 text-muted">and {missing.length - 6} more</li>}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
