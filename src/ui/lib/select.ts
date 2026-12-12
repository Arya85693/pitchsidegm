/**
 * Read-only helpers that work out what screens show from the GameWorld.
 */
import { ageOn, overall } from "../../engine/ratings";
import { isAvailable, leagueTable } from "../../engine/season";
import { form } from "../../engine/table";
import { POSITION_GROUP, type Fixture, type Player, type PositionGroup, type SeasonStats } from "../../engine/types";
import type { GameWorld } from "../../engine/world";

export function ovr(p: Player): number {
  return overall(p);
}

export function age(world: GameWorld, p: Player): number {
  return ageOn(p.birthDate, world.meta.date);
}

export function group(p: Player): PositionGroup {
  return POSITION_GROUP[p.positions[0]];
}

const GROUP_ORDER: Record<PositionGroup, number> = { GK: 0, DEF: 1, MID: 2, ATT: 3 };

export function squad(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.players)
    .filter((p) => p.clubId === clubId)
    .sort((a, b) => GROUP_ORDER[group(a)] - GROUP_ORDER[group(b)] || ovr(b) - ovr(a));
}

export function available(world: GameWorld, p: Player): boolean {
  return isAvailable(p, world.meta.date);
}

/** Why a player can't be picked today, in a few words. */
export function outReason(world: GameWorld, p: Player): string {
  if (p.injury && p.injury.until > world.meta.date) return p.injury.description;
  if (p.away && p.away.until > world.meta.date) {
    const nation = world.intl?.nations[p.away.nation]?.name ?? p.away.nation;
    return `${p.away.holiday ? "On holiday after the tournament" : `Away with ${nation}`} until ${p.away.until}`;
  }
  return "Suspended";
}

export function userClub(world: GameWorld) {
  return world.clubs[world.meta.userClubId];
}

export function userLeague(world: GameWorld) {
  return world.leagues.find((l) => l.clubIds.includes(world.meta.userClubId))!;
}

export function table(world: GameWorld, leagueId: string) {
  return leagueTable(world, leagueId);
}

export function clubForm(world: GameWorld, clubId: string, count = 5) {
  return form(clubId, world.fixtures, count);
}

export function clubFixtures(world: GameWorld, clubId: string): Fixture[] {
  return world.fixtures.filter((f) => f.homeId === clubId || f.awayId === clubId);
}

/** Totals for a player this season across competitions. */
export function seasonTotals(p: Player, season: string): Omit<SeasonStats, "clubId" | "competitionId" | "season"> & { avgRating: number } {
  const rows = p.stats.filter((s) => s.season === season);
  const sum = (k: keyof SeasonStats) => rows.reduce((t, s) => t + (s[k] as number), 0);
  const apps = sum("apps");
  const ratingSum = sum("ratingSum");
  return {
    apps, starts: sum("starts"), minutes: sum("minutes"), goals: sum("goals"), assists: sum("assists"),
    shots: sum("shots"), shotsOnTarget: sum("shotsOnTarget"), xg: Math.round(sum("xg") * 10) / 10,
    keyPasses: sum("keyPasses"), tackles: sum("tackles"), interceptions: sum("interceptions"),
    saves: sum("saves"), cleanSheets: sum("cleanSheets"), yellow: sum("yellow"), red: sum("red"),
    ratingSum, avgRating: apps ? Math.round((ratingSum / apps) * 100) / 100 : 0,
  };
}

/** Average overall of a club's best XI, a quick "team strength" number. */
export function teamStrength(world: GameWorld, clubId: string): number {
  const best = squad(world, clubId).map(ovr).sort((a, b) => b - a).slice(0, 11);
  return best.length ? Math.round(best.reduce((s, x) => s + x, 0) / best.length) : 0;
}

/**
 * What a fixture is part of, for labels: "Premier League · Round 12",
 * "FA Cup · Quarter-finals", "Champions League · League phase, matchday 3".
 */
export function fixtureLabel(world: GameWorld, f: Fixture): { comp: string; short: string; stage: string } {
  const league = world.leagues.find((l) => l.id === f.competitionId);
  if (league) return { comp: league.name, short: league.shortName, stage: `Round ${f.round}` };
  const comp = world.competitions?.find((c) => c.id === f.competitionId && c.season === f.season);
  if (!comp) return { comp: f.competitionId, short: f.competitionId, stage: `Round ${f.round}` };
  if (f.round < 100) return { comp: comp.name, short: comp.shortName, stage: `League phase, matchday ${f.round}` };
  const round = comp.rounds[f.round - 101];
  const tie = round?.ties.find((t) => t.legs.includes(f.id));
  const leg = tie && tie.legs.length > 1 ? `, leg ${tie.legs.indexOf(f.id) + 1}` : "";
  return { comp: comp.name, short: comp.shortName, stage: `${round?.name ?? "Knockout"}${leg}` };
}
