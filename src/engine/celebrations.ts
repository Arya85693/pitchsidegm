/**
 * Trophies the user's club has won this season, for the celebration screen: the league once
 * every league match has been played and it tops the table (the final day, never the day the
 * title is safe), and every cup, European trophy or super cup whose final it has won. A
 * promotion play-off isn't a trophy. Each has a key, so the screen shows it once.
 */
import type { CompWorld } from "./competitions";
import { leagueTable } from "./season";

export interface Trophy {
  key: string;
  name: string; // "Bundesliga", "DFB-Pokal"
  kind: "league" | "cup";
}

export function trophiesWon(world: CompWorld): Trophy[] {
  const clubId = world.meta.userClubId;
  const club = world.clubs[clubId];
  if (!club) return [];
  const season = world.meta.season;
  const out: Trophy[] = [];
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const fixtures = world.fixtures.filter((f) => f.competitionId === club.leagueId);
  if (league && fixtures.length && fixtures.every((f) => f.result) && leagueTable(world, league.id)[0]?.clubId === clubId) {
    out.push({ key: `${season}|${league.id}`, name: league.name, kind: "league" });
  }
  for (const comp of world.competitions ?? []) {
    if (comp.season === season && comp.winnerId === clubId && !comp.promotion) {
      out.push({ key: `${season}|${comp.id}`, name: comp.name, kind: "cup" });
    }
  }
  return out;
}
