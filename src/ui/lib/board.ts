/** The board's league target in words, shared by the club picker and the board panel. */
import { lowestTarget } from "../../engine/expectations";
import type { League } from "../../engine/types";

export type Tone = "high" | "mid" | "low";

const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** What the target asks for, and how demanding it is. */
export function targetWords(target: number, league: League): [string, Tone] {
  const n = league.clubIds.length;
  const safe = lowestTarget(league);
  if (league.tier > 1) {
    if (target <= 2) return ["Win promotion", "high"];
    if (target <= 6) return ["Reach the play-offs", "high"];
    if (target >= safe - 2) return ["Avoid relegation", "low"];
    return target <= n / 2 ? ["Top half", "mid"] : ["Mid-table", "mid"];
  }
  const europe = [...league.europe.ucl, ...league.europe.uel, ...league.europe.uecl];
  if (target === 1) return ["Win the title", "high"];
  if (league.europe.ucl.includes(target)) return ["Champions League places", "high"];
  if (target <= Math.max(0, ...europe)) return ["Qualify for Europe", "mid"];
  if (target >= safe - 2) return ["Avoid relegation", "low"];
  return target <= n / 2 ? ["Top half", "mid"] : ["Mid-table", "mid"];
}

/** The target as a finish: "Finish 1st", or "Finish 17th or higher" (a board's target is the least it accepts). */
export function targetLine(target: number, league: League): string {
  if (target === 1) return "Finish 1st";
  if (target === lowestTarget(league)) return `Stay up: finish ${nth(target)} or higher`;
  return `Finish ${nth(target)} or higher`;
}
