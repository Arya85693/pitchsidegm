/**
 * A small made-up world for tests: leagues of fictional clubs with generated players,
 * plus a fake match simulator. It lets the season loop be tested without the real data
 * snapshot or the real match engine.
 */
import { addDays } from "../calendar";
import { createRng, hashSeed, int, next } from "../rng";
import { generateLeagueFixtures, standardCalendar } from "../schedule";
import type { MatchSimulator } from "../season";
import {
  ATTRIBUTE_KEYS, type Attributes, type Club, type League, type MatchResult, type Player, type Position,
  type TeamMatchStats, type WorldSnapshot,
} from "../types";

const SQUAD_SHAPE: Position[] = [
  "GK", "GK", "RB", "CB", "CB", "LB", "CB", "RB", "DM", "CM", "CM", "AM", "CM", "RW", "LW", "ST", "ST", "RW", "LB", "DM",
];

export function syntheticSnapshot(leagueCount = 2, clubsPerLeague = 6, seed = 1): WorldSnapshot {
  const rng = createRng(seed);
  const leagues: League[] = [];
  const clubs: Club[] = [];
  const players: Player[] = [];
  const season = "2026/2027";
  for (let l = 0; l < leagueCount; l++) {
    const leagueId = `L${l + 1}`;
    const clubIds: string[] = [];
    for (let c = 0; c < clubsPerLeague; c++) {
      const clubId = `c${l + 1}${c + 1}`;
      clubIds.push(clubId);
      const level = 62 + int(rng, 0, 18);
      clubs.push({
        id: clubId,
        name: `Club ${l + 1}-${c + 1}`,
        shortName: `C${l + 1}${c + 1}`,
        abbrev: `C${l + 1}${c + 1}`,
        leagueId,
        country: l === 0 ? "ENG" : "ESP",
        colors: { primary: "#336699", secondary: "#ffffff" },
        badgeUrl: null,
        stadium: null,
        capacity: null,
        reputation: level,
        finances: { balance: 50_000_000, transferBudget: 20_000_000, wageBudget: 1_000_000, revenueBase: 100_000_000 },
        tactics: { formation: "4-3-3", mentality: "balanced", pressing: "medium", tempo: "normal", width: "normal" },
        managerName: null,
        pointsAdjustment: 0,
        transferBanUntil: null,
      });
      SQUAD_SHAPE.forEach((pos, i) => {
        const attrs = Object.fromEntries(
          ATTRIBUTE_KEYS.map((k) => [k, Math.round(level + (next(rng) - 0.5) * 20)]),
        ) as unknown as Attributes;
        attrs.goalkeeping = pos === "GK" ? level + 5 : 10;
        players.push({
          id: `p${clubId}-${i}`,
          name: `Player ${clubId}-${i}`,
          birthDate: `${1992 + int(rng, 0, 14)}-0${int(rng, 1, 9)}-1${int(rng, 0, 9)}`,
          nationality: "ENG",
          nationalityName: "England",
          height: 180,
          positions: [pos],
          clubId,
          shirtNumber: i + 1,
          attrs,
          potential: level + 5,
          personality: { loyalty: 10, ambition: 10, professionalism: 10 },
          contract: { wage: 50_000, expires: 2028 },
          value: 10_000_000,
          injury: null,
          morale: 65,
          condition: 100,
          joined: "2024-07-01",
          academy: false,
          captain: i === 3,
          generated: false,
          loanFrom: null,
          transferStatus: "none",
          stats: [],
        });
      });
    }
    leagues.push({
      id: leagueId,
      name: `League ${l + 1}`,
      shortName: `L${l + 1}`,
      country: l === 0 ? "ENG" : "ESP",
      tier: 1,
      clubIds,
      europe: { ucl: [1], uel: [2], uecl: [] },
      relegation: [clubsPerLeague],
    });
  }
  const cal = standardCalendar(2026, (clubsPerLeague - 1) * 2);
  const fixtures = leagues.flatMap((lg) =>
    generateLeagueFixtures({
      competitionId: lg.id,
      season,
      clubIds: lg.clubIds,
      firstMatchday: cal.firstMatchday,
      breaks: cal.breaks,
      midweekRounds: cal.midweekRounds,
      seed,
    }),
  );
  const lastDate = fixtures.reduce((m, f) => (f.date > m ? f.date : m), "");
  return {
    version: "2026-12-10",
    generatedAt: "2026-12-10T00:00:00Z",
    season,
    seasonStart: cal.firstMatchday,
    seasonEnd: lastDate,
    leagues,
    clubs,
    players,
    fixtures,
    tables: {},
    adjustments: {},
  };
}

function emptyTeamStats(goals: number): TeamMatchStats {
  return { goals, shots: goals * 3 + 8, shotsOnTarget: goals + 3, xg: goals * 0.8 + 0.6, possession: 50, passes: 450, passAccuracy: 82, corners: 5, fouls: 11, yellow: 2, red: 0 };
}

/**
 * Fake simulator: picks the first 11 available players on each side and draws a score
 * from team strength. Every starter plays 90 minutes, the first starter of each side
 * scores the goals, and the first player of the home side gets a yellow card.
 */
export const fakeSimulator: MatchSimulator = (ctx) => {
  const rng = createRng(ctx.seed);
  const strength = (squad: Player[]) =>
    squad.slice(0, 11).reduce((s, p) => s + p.attrs.passing, 0) / Math.max(1, Math.min(11, squad.length));
  const hs = strength(ctx.homeSquad) + 2;
  const as = strength(ctx.awaySquad);
  const goals = (own: number, opp: number) => {
    const lambda = Math.max(0.2, 1.35 + (own - opp) / 25);
    let k = 0;
    let p = Math.exp(-lambda);
    let cum = p;
    const u = next(rng);
    while (u > cum && k < 9) {
      k++;
      p *= lambda / k;
      cum += p;
    }
    return k;
  };
  const homeGoals = goals(hs, as);
  const awayGoals = goals(as, hs);
  const home = ctx.homeSquad.slice(0, 11);
  const away = ctx.awaySquad.slice(0, 11);
  const result: MatchResult = {
    homeGoals,
    awayGoals,
    home: emptyTeamStats(homeGoals),
    away: emptyTeamStats(awayGoals),
    events: [
      ...Array.from({ length: homeGoals }, (_, i) => ({ minute: 10 + i * 10, type: "goal" as const, side: "home" as const, playerId: home[10]?.id ?? null, otherPlayerId: null })),
      ...Array.from({ length: awayGoals }, (_, i) => ({ minute: 15 + i * 10, type: "goal" as const, side: "away" as const, playerId: away[10]?.id ?? null, otherPlayerId: null })),
    ],
    players: [
      ...home.map((p, i) => line(p.id, "home", i === 10 ? homeGoals : 0, i === 1 ? 1 : 0)),
      ...away.map((p, i) => line(p.id, "away", i === 10 ? awayGoals : 0, 0)),
    ],
    injuries: hashSeed(ctx.seed) % 10 === 0 && home[5] ? [{ playerId: home[5].id, days: 10, description: "Knock" }] : [],
  };
  return { result, lineups: { home: home.map((p) => p.id), away: away.map((p) => p.id) } };
};

function line(playerId: string, side: "home" | "away", goals: number, yellow: number) {
  return {
    playerId, side, started: true, minutes: 90, goals, assists: 0, shots: goals + 1, shotsOnTarget: goals,
    xg: goals * 0.4, keyPasses: 0, tackles: 1, interceptions: 1, saves: 0, yellow, red: 0, rating: 6.5 + goals,
  };
}

export { addDays };
