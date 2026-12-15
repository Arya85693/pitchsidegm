/**
 * Pieces shared by the Home, Board, Inbox and News screens: results as big squares, a short
 * league ladder of roomy strips, and a colour for each kind of inbox message.
 */
import { Link } from "react-router-dom";
import type { InboxKind } from "../../engine/inbox";
import type { GameWorld } from "../../engine/world";
import { leagueTable } from "../../engine/season";
import { inkOn } from "../lib/theme";
import { ClubBadge } from "./bits";

export const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;

/** Results as solid squares, newest last, big enough to read across a room. */
export function FormRow({ results, size = 30 }: { results: ("W" | "D" | "L")[]; size?: number }) {
  if (!results.length) return <span className="opacity-60">No games yet</span>;
  return (
    <span className="inline-flex gap-1" aria-label={`Form: ${results.join(" ")}`}>
      {results.map((r, i) => (
        <span
          key={i}
          title={r === "W" ? "Win" : r === "D" ? "Draw" : "Loss"}
          className="num inline-grid place-items-center font-extrabold"
          style={{
            width: size, height: size, fontSize: size * 0.5,
            background: r === "W" ? "var(--color-pos)" : r === "D" ? "#8A8F96" : "var(--color-neg)",
            color: "#0B0D0F",
          }}
        >
          {r}
        </span>
      ))}
    </span>
  );
}

/** Solid colour for each kind of message: medical red or green, transfers in the accent, the club blue. */
export const KIND_COLOUR: Record<InboxKind, string> = {
  injury: "var(--color-neg)",
  fit: "var(--color-pos)",
  request: "var(--color-neg)",
  unhappy: "var(--color-warn)",
  offer: "var(--color-accent)",
  "loan-offer": "var(--color-accent)",
  arrival: "var(--color-pos)",
  departure: "#8A8F96",
  contracts: "var(--color-warn)",
  club: "#4C8BF0",
  board: "#4C8BF0",
  season: "var(--color-accent)",
  international: "var(--color-pos)",
  training: "var(--color-pos)",
};

/**
 * A few rows of the league table as strips: position, crest, club, games, goal difference and
 * points, the chosen club in its own colours.
 */
export function Ladder({ world, leagueId, focusId, rows: pick }: { world: GameWorld; leagueId: string; focusId: string; rows: number[] }) {
  const table = leagueTable(world, leagueId);
  return (
    <ol className="grid gap-[3px]">
      {pick.map((i) => {
        const r = table[i];
        if (!r) return null;
        const c = world.clubs[r.clubId];
        const mine = r.clubId === focusId;
        const style = mine ? { background: c.colors.primary, color: inkOn(c.colors.primary) } : undefined;
        return (
          <li key={r.clubId}>
            <Link
              to={`/club/${c.id}`}
              className={`grid grid-cols-[2rem_auto_1fr_auto_auto_2.6rem] items-center gap-2.5 px-2.5 py-2 ${mine ? "" : "bg-card hover:bg-card-hover"}`}
              style={style}
            >
              <span className="num text-lg font-bold opacity-70 text-right">{i + 1}</span>
              <ClubBadge club={c} size={24} />
              <span className="truncate font-semibold">{c.shortName}</span>
              <span className="num text-sm opacity-60 w-6 text-right" title="Played">{r.played}</span>
              <span className="num text-sm opacity-60 w-8 text-right" title="Goal difference">{r.goalsFor - r.goalsAgainst > 0 ? "+" : ""}{r.goalsFor - r.goalsAgainst}</span>
              <span className="num text-2xl font-extrabold text-right leading-none" title="Points">{r.points}</span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/** Seven rows of the table around a club. */
export function ladderAround(world: GameWorld, leagueId: string, clubId: string, size = 7): number[] {
  const table = leagueTable(world, leagueId);
  const me = table.findIndex((r) => r.clubId === clubId);
  const start = Math.max(0, Math.min(me - Math.floor(size / 2), table.length - size));
  return Array.from({ length: Math.min(size, table.length) }, (_, k) => start + k);
}
