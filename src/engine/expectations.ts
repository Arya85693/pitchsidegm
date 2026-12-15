/**
 * The board's league target. Before a ball is kicked it is the squad's rank in the league. Once
 * games are played it is where the club should finish from here: the points it has, plus the
 * points a squad of its rank usually takes from the games left. A side that starts badly gets
 * a lower target; one flying high, a higher one. No board asks for a relegation place: the
 * lowest target is the last place that stays up.
 */
export const EXPECT_TUNING = {
  /** Points per game a squad usually takes, from the best squad in a league to the worst (pulled
   *  a little towards the middle: the best squad doesn't always play like it). */
  topPpg: 2.1,
  bottomPpg: 0.9,
  /** Players whose ratings make up a squad's strength. */
  squad: 14,
  /** League games after which a club's own results count as much as its squad in what the board
   *  expects from the rest of the season: a strong squad stuck near the bottom halfway through is
   *  judged as the side it has been, not the one it looks like on paper. */
  formGames: 12,
};

/** Points a game a club should take from here: its squad's usual rate, moving towards its own
 *  rate this season as the games add up. */
export function projectedPpg(rank: number, n: number, played: number, points: number): number {
  const w = played / (played + EXPECT_TUNING.formGames);
  return (1 - w) * expectedPpg(rank, n) + (played ? w * (points / played) : 0);
}

/** The lowest place a board sets as its target: the last one above the relegation places (the
 *  bottom three where the game has none). */
export function lowestTarget(league: { clubIds: string[]; relegation: number[] }): number {
  const n = league.clubIds.length;
  return Math.max(1, (league.relegation.length ? Math.min(...league.relegation) : n - 2) - 1);
}

/** A squad's strength: the average overall of its best players. */
export function squadStrength(overalls: number[]): number {
  const top = [...overalls].sort((a, b) => b - a).slice(0, EXPECT_TUNING.squad);
  return top.reduce((s, x) => s + x, 0) / Math.max(1, top.length);
}

/** Points per game expected of the squad ranked `rank` (1 = best) of `n`. */
export function expectedPpg(rank: number, n: number): number {
  const t = EXPECT_TUNING;
  return t.topPpg - ((t.topPpg - t.bottomPpg) * (rank - 1)) / Math.max(1, n - 1);
}

/**
 * Each club's target: its place when the league is projected to the end of the season.
 * `table` may be empty (no games yet); `games` is how many league games each club plays.
 */
export function boardTargets(
  clubIds: string[],
  strength: (id: string) => number,
  table: { clubId: string; played: number; points: number }[],
  games: number,
  lowest = clubIds.length,
): Map<string, { target: number; squadRank: number }> {
  const n = clubIds.length;
  const byStrength = [...clubIds].sort((a, b) => strength(b) - strength(a));
  const row = new Map(table.map((r) => [r.clubId, r]));
  const projected = byStrength.map((id, i) => {
    const r = row.get(id);
    const played = r?.played ?? 0;
    return { id, rank: i, points: (r?.points ?? 0) + Math.max(0, games - played) * projectedPpg(i + 1, n, played, r?.points ?? 0) };
  });
  projected.sort((a, b) => b.points - a.points || a.rank - b.rank);
  return new Map(projected.map((x, i) => [x.id, { target: Math.min(i + 1, lowest), squadRank: x.rank + 1 }]));
}
