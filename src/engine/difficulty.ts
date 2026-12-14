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
  /** The board's weekly risk of the sack and its end-of-season chance. */
  board: number;
  /** What selling clubs ask the user for a player. */
  prices: number;
}

export const DIFFICULTY: Record<Difficulty, DifficultyLevel> = {
  easy: {
    label: "Easy",
    blurb: "A third more to spend, a little more for wages, a patient board, and clubs sell to you for 10% less.",
    budget: 1.35,
    wages: 1.1,
    board: 0.6,
    prices: 0.9,
  },
  normal: {
    label: "Normal",
    blurb: "The real thing: the club's real money, a board as patient as it really is, and fair prices.",
    budget: 1,
    wages: 1,
    board: 1,
    prices: 1,
  },
  hard: {
    label: "Hard",
    blurb: "A quarter less to spend, tighter wages, an impatient board, and clubs ask you 10% more.",
    budget: 0.75,
    wages: 0.95,
    board: 1.5,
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
