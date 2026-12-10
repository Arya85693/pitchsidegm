/**
 * One side's goals under a scoreboard: scorer and minute, with the assist underneath.
 * Used by the live match and the match report. An own goal is listed under the side it
 * counted for, as on a real scoreboard.
 */
import type { MatchEvent } from "../../engine/types";

const GOAL_TYPES = new Set<MatchEvent["type"]>(["goal", "penalty_goal", "own_goal"]);

export function isGoal(e: MatchEvent): boolean {
  return GOAL_TYPES.has(e.type);
}

export function eventMinute(e: MatchEvent): string {
  return e.addedTime ? `${e.minute}+${e.addedTime}'` : `${e.minute}'`;
}

export function GoalList({ events, side, name, align = "left" }: {
  events: MatchEvent[];
  side: "home" | "away";
  name: (id: string | null) => string;
  align?: "left" | "right";
}) {
  const goals = events.filter((e) => isGoal(e) && e.side === side);
  return (
    <ul className={`space-y-1.5 text-sm min-w-0 ${align === "right" ? "text-right" : ""}`}>
      {goals.map((g, i) => (
        <li key={i} className="leading-tight">
          <span className="font-semibold">{name(g.playerId)}</span>{" "}
          <span className="num text-muted">{eventMinute(g)}</span>
          {g.type === "penalty_goal" && <span className="text-muted"> (pen)</span>}
          {g.type === "own_goal" && <span className="text-muted"> (og)</span>}
          {g.type === "goal" && g.otherPlayerId && (
            <span className="block text-xs text-muted">Assist: {name(g.otherPlayerId)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
