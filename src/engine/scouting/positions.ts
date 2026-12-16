/**
 * Searching by position: a player matches a spot as his main position, as another he can play
 * (one he is listed in, or one in his own group where his rating is within NEAR_BEST of his best),
 * or not at all. Shared by the transfer search and the scout.
 */
import { overallAt } from "../ratings";
import { POSITION_GROUP, type Player, type Position, type PositionGroup } from "../types";

/** A rating this close to his best counts as a position he can play, listed or not (unlisted: in his own group). */
export const NEAR_BEST = 2;

export type SpotMatch = { match: "main" | "also"; rating: number };

/** How he matches any of these spots, with his best rating among those that match. No spots: anyone. */
export function spotMatch(p: Player, ovr: number, spots: Position[]): SpotMatch | null {
  if (!spots.length || spots.includes(p.positions[0])) return { match: "main", rating: ovr };
  let best = -1;
  for (const x of spots) {
    const r = overallAt(p.attrs, x);
    // An unlisted spot counts only in his own group: a midfielder's attributes can rate him near
    // his best at full-back without his ever playing there.
    const near = r >= ovr - NEAR_BEST && POSITION_GROUP[x] === POSITION_GROUP[p.positions[0]];
    if (p.positions.includes(x) || near) best = Math.max(best, r);
  }
  return best >= 0 ? { match: "also", rating: best } : null;
}

/** The spots a search means: the exact ones if given, else every spot in its groups. */
export function spotsFor(positions: Position[] | undefined, groups: PositionGroup[] | undefined): Position[] {
  if (positions?.length) return positions;
  if (!groups?.length) return [];
  return (Object.keys(POSITION_GROUP) as Position[]).filter((x) => groups.includes(POSITION_GROUP[x]));
}

/** One position or one group, as the transfer search's tiles give it. */
export function positionMatch(p: Player, ovr: number, pos: Position | "", group: PositionGroup | ""): SpotMatch | null {
  return spotMatch(p, ovr, spotsFor(pos ? [pos] : undefined, group ? [group] : undefined));
}
