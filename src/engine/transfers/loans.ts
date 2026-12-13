/**
 * Loans: young or fringe players spend a season at a smaller club to play regularly.
 *
 * - The owning club keeps the contract. The borrowing club pays a share of the wage
 *   (at least half; three quarters for a player the owner didn't put on the loan list).
 * - Owners lend players they want playing elsewhere (the loan list) and, if asked, young
 *   players outside their first team. They don't lend first-team regulars...
 * - ...except to a bigger club: a smaller club lends a bigger one any player but its three
 *   best, whatever his age, if the borrower pays (nearly) all his wage (Italy's loans between
 *   clubs of different size). Rivals don't.
 * - Players go where they will play: a loan to a club where he'd sit on the bench is
 *   turned down.
 * - Every loan ends on 30 June, when the player returns (`endLoans` in market.ts).
 * - The user borrows a player through loan talks (`openLoanTalks` and `loanOffer` in
 *   negotiation.ts): the wage share, and for a loan-listed player an option or obligation to
 *   buy, are haggled like a transfer, with the same tension.
 */
import { ageOn, overall } from "../ratings";
import { POSITION_GROUP, type Club, type Player } from "../types";
import type { GameWorld } from "../world";
import { pull } from "../legacy";
import { isFirstTeam } from "./policy";
import { rivalryTier } from "./rivals";
import { signingBlock, squadLimitBlock } from "../registration";
import { isStarter, squadRank, startersByGroup } from "./pricing";

export const LOAN_TUNING = {
  /** Most players a club can have in on loan at once. */
  maxLoansIn: 3,
  /** Share of the wage the borrower must pay: loan-listed player / any other. */
  minShareListed: 0.5,
  minShareOther: 0.75,
  /** Oldest player an owner will lend without him being loan-listed. */
  maxAgeUnlisted: 23,
  /** A smaller club lending a first-team player to a bigger one wants this share of his wage. */
  minShareFirstTeam: 0.9,
  /** A smaller club still keeps its best players: this many, by squad rank. */
  keepBest: 3,
};

/** The player's place in the pecking order for his position group at a club (1 = first choice). */
export function rankAt(world: GameWorld, p: Player, clubId: string): number {
  const g = POSITION_GROUP[p.positions[0]];
  const o = overall(p);
  let rank = 1;
  for (const q of Object.values(world.players)) {
    if (q.id === p.id || q.clubId !== clubId || q.retired) continue;
    if (POSITION_GROUP[q.positions[0]] === g && overall(q) > o) rank++;
  }
  return rank;
}

/** Would he play regularly at this club? Within the starters for his group, plus one. */
export function wouldPlay(world: GameWorld, p: Player, club: Club): boolean {
  const starters = startersByGroup(club.tactics.formation)[POSITION_GROUP[p.positions[0]]];
  return rankAt(world, p, club.id) <= starters + 1;
}

export interface LoanTerms {
  /** Why the owner won't lend him, or null. */
  blocked: string | null;
  /** Why the player won't go, or null. */
  refuses: string | null;
  /** Smallest share of the wage the owner accepts. */
  minShare: number;
}

export function loanTerms(world: GameWorld, playerId: string, borrowerId: string): LoanTerms {
  const t = LOAN_TUNING;
  const p = world.players[playerId];
  const borrower = world.clubs[borrowerId];
  const owner = p.clubId ? world.clubs[p.clubId] : null;
  const listed = p.transferStatus === "loanListed";
  if (!owner) return { blocked: "Free agents can't be loaned: offer him a contract instead.", refuses: null, minShare: t.minShareOther };
  if (owner.id === borrower.id) return { blocked: `${p.name} already plays for you.`, refuses: null, minShare: t.minShareOther };
  if (p.loanFrom) return { blocked: `${p.name} is already out on loan.`, refuses: null, minShare: t.minShareOther };
  const squad = Object.values(world.players).filter((q) => q.clubId === owner.id && !q.retired);
  const age = ageOn(p.birthDate, world.meta.date);
  const firstTeam = isFirstTeam(p, squad);
  // A smaller club lends to a bigger one: anyone but its best players, if the wage is covered.
  const bigger = pull(borrower) > pull(owner) && !rivalryTier(owner.id, borrower.id);
  let minShare = listed ? t.minShareListed : t.minShareOther;
  let blocked: string | null = null;
  if (!listed && bigger) {
    if (squadRank(p, squad) <= t.keepBest) blocked = `${owner.shortName} won't loan out one of their best players.`;
    else if (firstTeam || isStarter(p, squad)) minShare = t.minShareFirstTeam;
  } else if (!listed && firstTeam) blocked = `${owner.shortName} won't loan out a first-team player.`;
  else if (!listed && age > t.maxAgeUnlisted) blocked = `${owner.shortName} only loan out young players unless they're on the loan list.`;
  // The league's rules come first (quotas, FIFA's rules on minors, Athletic's policy), and for the
  // user a place on his league list.
  const limit = borrower.id === world.meta.userClubId ? squadLimitBlock(world, borrower, p) : null;
  blocked = signingBlock(world, borrower, p) ?? limit?.text ?? blocked;
  const refuses = wouldPlay(world, p, borrower) ? null : `${p.name} wants regular football and wouldn't get it at ${borrower.shortName}.`;
  return { blocked, refuses, minShare };
}

/** The user takes up the option to buy a loanee: he joins for good when the loan ends. */
export function exerciseOption(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.players[playerId];
  const me = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== me.id || !p.loan?.buy) return { ok: false, reason: "There is no option to buy him." };
  if (p.loan.buy.exercised || p.loan.buy.obligation) return { ok: false, reason: "The deal is already agreed." };
  if (p.loan.buy.fee > me.finances.transferBudget) return { ok: false, reason: "The fee is above your transfer budget." };
  p.loan.buy.exercised = true;
  return { ok: true, reason: `You take up the option: ${p.name} joins for €${(p.loan.buy.fee / 1e6).toFixed(1)}M when the loan ends.` };
}
