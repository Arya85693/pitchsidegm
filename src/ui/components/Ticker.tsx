/**
 * Broadcast-style results ticker: the latest results from the user's league.
 */
import { useWorld } from "../../game/GameContext";
import { userLeague } from "../lib/select";

export function Ticker() {
  const world = useWorld();
  const league = userLeague(world);
  const recent = world.fixtures
    .filter((f) => f.competitionId === league.id && f.result)
    .slice(-10)
    .reverse();
  if (recent.length === 0) return null;
  return (
    <div className="border-b border-line bg-bg">
      <div className="mx-auto max-w-7xl px-4 flex items-center gap-3 h-9 overflow-hidden">
        <span className="shrink-0 bg-accent text-[#1a0d05] font-display font-bold uppercase text-xs tracking-wider px-2 py-0.5 rounded-sm">
          {league.shortName} results
        </span>
        <div className="flex gap-5 overflow-x-auto whitespace-nowrap text-sm [scrollbar-width:none]">
          {recent.map((f) => {
            const h = world.clubs[f.homeId];
            const a = world.clubs[f.awayId];
            return (
              <span key={f.id} className="num">
                <span className="text-muted">{h.abbrev}</span>{" "}
                <span className="font-semibold">{f.result!.homeGoals}-{f.result!.awayGoals}</span>{" "}
                <span className="text-muted">{a.abbrev}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
