/**
 * Difficulty, chosen when a save starts. It changes only what the user's club gets: the money
 * the board gives him, how patient it is, and what selling clubs ask of him. Matches, other
 * clubs and players are the same at every level.
 */
import type { GameWorld } from "./world";

export type Difficulty = "easy" | "normal" | "hard";

export interface DifficultyLevel {
  label: string;
  /** One line for the new-game screen. */
  blurb: string;
  /** The transfer budget each summer (and at the start). On easy the owners put in the extra as cash. */
  budget: number;
  /** The wage budget. */
  wages: number;
  /**
   * The board (managers.ts userBoardRisk). Set from 1,802 real in-season sackings: Normal is the
   * typical board, Easy the most patient quarter, Hard the quickest quarter.
   */
  board: {
    /** Multiplies the chance per game of the sack during a bad run. */
    hazard: number;
    /** League games a bad run must last before it can cost the job. */
    minSlump: number;
    /** A first season in charge counts for more time. */
    firstSeason: boolean;
    /** Credit for past success counts this much (1 = in full; under 1, less). */
    credit: number;
    /** A bad run while still on course for the target: this share of the risk (0 = none). */
    onCourse: number;
    /** The end-of-season verdict, once it is a real chance (10% or more before difficulty). */
    summer: number;
  };
  /** What selling clubs ask the user for a player. */
  prices: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyLevel> = {
  easy: {
    label: "Easy",
    blurb: "A third more to spend, a little more for wages, clubs sell to you for 10% less, and a patient board: only a bad run of about three months puts your job at risk.",
    budget: 1.35,
    wages: 1.1,
    board: { hazard: 0.5, minSlump: 8, firstSeason: true, credit: 1, onCourse: 0, summer: 0.6 },
    prices: 0.9,
  },
  normal: {
    label: "Normal",
    blurb: "The club's real money, fair prices, and a board like a real one: a bad run of about two months puts your job at risk.",
    budget: 1,
    wages: 1,
    board: { hazard: 1, minSlump: 5, firstSeason: true, credit: 1, onCourse: 0, summer: 1 },
    prices: 1,
  },
  hard: {
    label: "Hard",
    blurb: "A quarter less to spend, tighter wages, clubs ask you 10% more, and an impatient board: six weeks of bad results can cost you the job, with no first-season grace.",
    budget: 0.75,
    wages: 0.95,
    board: { hazard: 1.3, minSlump: 3, firstSeason: false, credit: 0.6, onCourse: 0, summer: 1.25 },
    prices: 1.1,
  },
};

export function difficultyOf(world: Pick<GameWorld, "meta">): DifficultyLevel {
  return DIFFICULTY[world.meta.difficulty ?? "normal"];
}

/**
 * The user's budgets for a season, at the chosen level: called once the board has set them
 * (at the start, and each summer). On easy the extra transfer money arrives as owner cash, so
 * it can be spent without going into the red.
 */
export function applyBudgetDifficulty(world: GameWorld): void {
  const d = difficultyOf(world);
  const club = world.clubs[world.meta.userClubId];
  if (!club?.finances || (d.budget === 1 && d.wages === 1)) return;
  const f = club.finances;
  const extra = Math.round((f.transferBudget * (d.budget - 1)) / 500_000) * 500_000;
  if (extra > 0) {
    f.balance += extra;
    if (f.ledger) f.ledger.income.owner += extra;
  }
  f.transferBudget = Math.max(0, f.transferBudget + extra);
  f.wageBudget = Math.round((f.wageBudget * d.wages) / 1000) * 1000;
}
