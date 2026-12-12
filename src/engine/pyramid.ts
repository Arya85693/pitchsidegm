/**
 * Phase 12: promotion and relegation between each country's top two divisions.
 *
 *   England, Spain, Italy:  bottom three go down; the top two of the second tier go up,
 *                           and 3rd to 6th play off (two-legged semis, one-match final)
 *                           for the last place. (Serie B really uses 3rd to 8th.)
 *   Germany, France:        bottom two go down; the top two of the second tier go up;
 *                           16th of the top tier plays 3rd of the second tier over two
 *                           legs for a place in the top tier. (Ligue 2 really plays a
 *                           small play-off first to find its challenger.)
 *
 * The second tiers are closed at the bottom: there is no third tier in the game, so
 * nobody goes down from them.
 *
 * Reserve sides ("Real Sociedad B") can't be promoted into their first team's league, so
 * they are skipped: the next club in the table takes their promotion or play-off place.
 */
import { createPlayoff, type Competition, type CompWorld } from "./competitions";
import { postNews } from "./news";
import { startParachute } from "./finance";
import { relegationExodus } from "./transfers/exodus";
import type { League, TableRow } from "./types";
import type { SeasonRecord } from "./world";
import { playedLeagues } from "./world";

type PlayoffRule =
  | { kind: "second-tier"; positions: number[] }
  | { kind: "cross"; secondTierPosition: number; topTierPosition: number };

export const PYRAMID: Record<string, { autoUp: number; playoff: PlayoffRule }> = {
  ENG: { autoUp: 2, playoff: { kind: "second-tier", positions: [3, 4, 5, 6] } },
  ESP: { autoUp: 2, playoff: { kind: "second-tier", positions: [3, 4, 5, 6] } },
  ITA: { autoUp: 2, playoff: { kind: "second-tier", positions: [3, 4, 5, 6] } },
  GER: { autoUp: 2, playoff: { kind: "cross", secondTierPosition: 3, topTierPosition: 16 } },
  FRA: { autoUp: 2, playoff: { kind: "cross", secondTierPosition: 3, topTierPosition: 16 } },
};

const PLAYOFF_NAMES: Record<string, string> = {
  ENG: "Championship play-off",
  ESP: "Segunda play-off",
  ITA: "Serie B play-off",
  GER: "Relegation play-off",
  FRA: "Barrage",
};

/** "the Premier League" but "LaLiga", "Serie A", "Ligue 1", as English reports write them. */
function withArticle(leagueName: string): string {
  return /^(Premier League|Championship|Bundesliga|2\. Bundesliga)$/.test(leagueName) ? `the ${leagueName}` : leagueName;
}

export interface Move {
  clubId: string;
  from: string;
  to: string;
  how: "relegated" | "promoted" | "play-off";
}

/** The top two divisions of each country that has both. */
export function pyramids(world: CompWorld): { country: string; top: League; second: League }[] {
  const out: { country: string; top: League; second: League }[] = [];
  for (const country of new Set(playedLeagues(world).map((l) => l.country))) {
    const top = world.leagues.find((l) => l.country === country && l.tier === 1);
    const second = world.leagues.find((l) => l.country === country && l.tier === 2);
    if (top && second && PYRAMID[country]) out.push({ country, top, second });
  }
  return out;
}

/** A reserve side ("... B", "... II") can never go up. */
export function canGoUp(world: CompWorld, clubId: string): boolean {
  return !/\s(B|II)$/.test(world.clubs[clubId]?.name ?? "");
}

/** The second-tier table in promotion order: reserve sides left out. */
function promotionOrder(world: CompWorld, table: TableRow[]): string[] {
  return table.map((r) => r.clubId).filter((id) => canGoUp(world, id));
}

function leagueDone(world: CompWorld, leagueId: string): boolean {
  const fx = world.fixtures.filter((f) => f.competitionId === leagueId);
  return fx.length > 0 && fx.every((f) => f.result);
}

function lastDate(world: CompWorld, leagueIds: string[]): string {
  return world.fixtures.filter((f) => leagueIds.includes(f.competitionId)).reduce((m, f) => (f.date > m ? f.date : m), "");
}

/**
 * Called after every day: once the divisions involved have finished, start that
 * country's play-off. Takes the tables from `table` so this module needs no season import.
 */
export function startPlayoffs(world: CompWorld, table: (leagueId: string) => TableRow[]): Competition[] {
  const started: Competition[] = [];
  for (const { country, top, second } of pyramids(world)) {
    const id = `${country.toLowerCase()}-playoff`;
    if ((world.competitions ?? []).some((c) => c.id === id && c.season === world.meta.season)) continue;
    const rule = PYRAMID[country].playoff;
    if (!leagueDone(world, second.id)) continue;
    if (rule.kind === "cross" && !leagueDone(world, top.id)) continue;
    const order = promotionOrder(world, table(second.id));
    const clubs = rule.kind === "second-tier"
      ? rule.positions.map((p) => order[p - 1]).filter((x): x is string => !!x)
      : [table(top.id)[rule.topTierPosition - 1]?.clubId, order[rule.secondTierPosition - 1]].filter((x): x is string => !!x);
    if (clubs.length !== (rule.kind === "second-tier" ? rule.positions.length : 2)) continue;
    const comp = createPlayoff(world, {
      id, name: PLAYOFF_NAMES[country] ?? "Play-off", shortName: "Play-off", country, clubs,
      afterDate: lastDate(world, rule.kind === "cross" ? [top.id, second.id] : [second.id]),
      twoLegs: true,
      promotion: { fromLeagueId: second.id, toLeagueId: top.id, tier1Position: rule.kind === "cross" ? rule.topTierPosition : undefined },
    });
    postNews(world, {
      date: world.meta.date,
      category: "results",
      headline: `${comp.name}: ${clubs.map((c) => world.clubs[c]?.shortName).join(", ")} fight for a place in ${withArticle(top.name)}`,
      body: comp.rounds[0].ties.map((t) => `${world.clubs[t.aId]?.name} v ${world.clubs[t.bId ?? ""]?.name}`).join("; ") + ".",
      clubIds: clubs,
      playerIds: [],
      importance: clubs.includes(world.meta.userClubId) ? 3 : 1,
    });
    started.push(comp);
  }
  return started;
}

/**
 * At the end of the season: move clubs between divisions using the final tables in
 * `record` and the play-off winners. Relegated clubs get parachute payments and face
 * the relegation exodus. Returns the moves made.
 */
export function promoteAndRelegate(world: CompWorld, record: SeasonRecord): Move[] {
  const moves: Move[] = [];
  for (const { country, top, second } of pyramids(world)) {
    const rule = PYRAMID[country];
    const topTable = record.tables[top.id] ?? [];
    const secondTable = record.tables[second.id] ?? [];
    if (!topTable.length || !secondTable.length) continue;
    const down = top.relegation.map((p) => topTable[p - 1]?.clubId).filter((x): x is string => !!x);
    const up = promotionOrder(world, secondTable).slice(0, rule.autoUp);
    const playoff = (world.competitions ?? []).find((c) => c.id === `${country.toLowerCase()}-playoff` && c.season === record.season);
    const winner = playoff?.winnerId ?? null;
    let playoffUp: string | null = null;
    let playoffDown: string | null = null;
    if (winner && rule.playoff.kind === "second-tier") playoffUp = winner;
    if (winner && rule.playoff.kind === "cross" && second.clubIds.includes(winner)) {
      playoffUp = winner;
      playoffDown = topTable[rule.playoff.topTierPosition - 1]?.clubId ?? null;
    }

    const goingDown = [...down, ...(playoffDown ? [playoffDown] : [])];
    const goingUp = [...up, ...(playoffUp ? [playoffUp] : [])];
    for (const id of goingDown) moveClub(world, id, top, second);
    for (const id of goingUp) moveClub(world, id, second, top);
    for (const id of goingDown) moves.push({ clubId: id, from: top.id, to: second.id, how: id === playoffDown ? "play-off" : "relegated" });
    for (const id of goingUp) moves.push({ clubId: id, from: second.id, to: top.id, how: id === playoffUp ? "play-off" : "promoted" });

    for (const id of goingDown) {
      startParachute(world.clubs[id], top);
      relegationExodus(world, id);
    }

    const name = (id: string) => world.clubs[id]?.name ?? id;
    const userInvolved = [...goingDown, ...goingUp].includes(world.meta.userClubId);
    const userCountry = world.clubs[world.meta.userClubId]?.country === country;
    if (userInvolved || userCountry) {
      postNews(world, {
        date: world.meta.date,
        category: "results",
        headline: `${goingUp.map(name).join(", ")} up; ${goingDown.map(name).join(", ")} down`,
        body: `Promoted to ${withArticle(top.name)}: ${goingUp.map(name).join(", ")}${playoffUp ? ` (${name(playoffUp)} through the play-off)` : ""}. ` +
          `Relegated to ${withArticle(second.name)}: ${goingDown.map(name).join(", ")}${playoffDown ? ` (${name(playoffDown)} after losing the play-off)` : ""}.`,
        clubIds: [...goingUp, ...goingDown],
        playerIds: [],
        importance: userInvolved ? 3 : 2,
      });
    }
  }
  return moves;
}

export function moveClub(world: CompWorld, clubId: string, from: League, to: League): void {
  from.clubIds = from.clubIds.filter((id) => id !== clubId);
  if (!to.clubIds.includes(clubId)) to.clubIds.push(clubId);
  const club = world.clubs[clubId];
  if (club) club.leagueId = to.id;
}
