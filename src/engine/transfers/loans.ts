/**
 * Loans: young or fringe players spend a season at a smaller club to play regularly.
 *
 * - The owning club keeps the contract. The borrowing club pays a share of the wage
 *   (at least half; three quarters for a player the owner didn't put on the loan list).
 * - Owners lend players they want playing elsewhere (the loan list) and, if asked, young
 *   players outside their first team. They don't lend first-team regulars.
 * - Players go where they will play: a loan to a club where he'd sit on the bench is
 *   turned down.
 * - Every loan ends on 30 June, when the player returns (`endLoans` in market.ts).
 */
import { weeklyWageBill } from "../finance";
import { ageOn, overall } from "../ratings";
import { POSITION_GROUP, type Club, type Player } from "../types";
import type { GameWorld } from "../world";
import { newId } from "../world";
import { startLoan, windowOpen, type TransferOffer } from "./market";
import { isFirstTeam } from "./policy";
import { noticeSquadLimit, signingBlock, squadLimitBlock } from "../registration";
import { startersByGroup } from "./pricing";
import { sellerPosition } from "./negotiation";
import { roundMoney } from "../value";

export const LOAN_TUNING = {
  /** Most players a club can have in on loan at once. */
  maxLoansIn: 3,
  /** Share of the wage the borrower must pay: loan-listed player / any other. */
  minShareListed: 0.5,
  minShareOther: 0.75,
  /** Oldest player an owner will lend without him being loan-listed. */
  maxAgeUnlisted: 23,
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
  const p = world.players[playerId];
  const borrower = world.clubs[borrowerId];
  const owner = p.clubId ? world.clubs[p.clubId] : null;
  const listed = p.transferStatus === "loanListed";
  const minShare = listed ? LOAN_TUNING.minShareListed : LOAN_TUNING.minShareOther;
  if (!owner) return { blocked: "Free agents can't be loaned: offer him a contract instead.", refuses: null, minShare };
  if (owner.id === borrower.id) return { blocked: `${p.name} already plays for you.`, refuses: null, minShare };
  if (p.loanFrom) return { blocked: `${p.name} is already out on loan.`, refuses: null, minShare };
  const squad = Object.values(world.players).filter((q) => q.clubId === owner.id && !q.retired);
  const age = ageOn(p.birthDate, world.meta.date);
  let blocked: string | null = null;
  if (!listed && isFirstTeam(p, squad)) blocked = `${owner.shortName} won't loan out a first-team player.`;
  else if (!listed && age > LOAN_TUNING.maxAgeUnlisted) blocked = `${owner.shortName} only loan out young players unless they're on the loan list.`;
  // The league's rules come first (quotas, FIFA's rules on minors, Athletic's policy), and for the
  // user a place on his league list.
  const limit = borrower.id === world.meta.userClubId ? squadLimitBlock(world, borrower, p) : null;
  blocked = signingBlock(world, borrower, p) ?? limit?.text ?? blocked;
  const refuses = wouldPlay(world, p, borrower) ? null : `${p.name} wants regular football and wouldn't get it at ${borrower.shortName}.`;
  return { blocked, refuses, minShare };
}

/**
 * The user asks to take a player on loan, paying `wageShare` of his wage, perhaps with an option
 * or an obligation to buy him at the end. An obligation is a sale put off to the summer, so the
 * owner's selling rules apply and it wants at least its floor; an option, a little more.
 */
export function userLoanBid(world: GameWorld, playerId: string, wageShare: number, buy?: { fee: number; obligation: boolean } | null): TransferOffer {
  const p = world.players[playerId];
  const borrower = world.clubs[world.meta.userClubId];
  const share = Math.max(0, Math.min(1, Math.round(wageShare * 4) / 4));
  const offer: TransferOffer = {
    id: newId(world, "o"),
    playerId: p.id,
    buyerId: borrower.id,
    sellerId: p.clubId,
    fee: 0,
    wage: Math.round(p.contract.wage * share),
    years: 0,
    status: "rejected",
    date: world.meta.date,
    loan: { wageShare: share },
  };
  (world.offers ??= []).push(offer);
  const finish = (status: TransferOffer["status"], reason: string) => {
    offer.status = status;
    offer.reason = reason;
    return offer;
  };
  const t = loanTerms(world, p.id, borrower.id);
  const limit = squadLimitBlock(world, borrower, p);
  if (limit) noticeSquadLimit(world, p, limit);
  let deal: { fee: number; obligation: boolean } | null = null;
  if (buy && p.clubId && buy.fee > 0) {
    const owner = world.clubs[p.clubId];
    const squad = Object.values(world.players).filter((q) => q.clubId === owner.id && !q.retired);
    const pos = sellerPosition(world, p, borrower, squad);
    // An obligation is a sale, so a first-team player can go if the club would sell him.
    if (buy.obligation && !pos.blocked) t.blocked = signingBlock(world, borrower, p);
    const want = buy.obligation ? pos.floor : roundMoney(pos.floor * 1.1);
    if (!t.blocked && buy.fee < want) {
      return finish("countered", `${owner.shortName} want at least €${(want / 1e6).toFixed(1)}M for ${buy.obligation ? "an obligation" : "an option"} to buy.`);
    }
    if (buy.fee > borrower.finances.transferBudget) return finish("rejected", "The board won't commit a fee above your transfer budget.");
    deal = { fee: roundMoney(buy.fee), obligation: buy.obligation };
    offer.fee = deal.fee;
  }
  if (!windowOpen(world.meta.date)) return finish("rejected", "Loans can only be agreed while a transfer window is open.");
  if (borrower.transferBanUntil && borrower.transferBanUntil > world.meta.date) return finish("rejected", `You are under a transfer ban until ${borrower.transferBanUntil}.`);
  if (t.blocked) return finish("rejected", t.blocked);
  const loansIn = Object.values(world.players).filter((q) => q.clubId === borrower.id && q.loanFrom).length;
  if (loansIn >= LOAN_TUNING.maxLoansIn) return finish("rejected", `You already have ${loansIn} players on loan, the most allowed.`);
  if (share < t.minShare) {
    offer.counterFee = undefined;
    return finish("countered", `${world.clubs[p.clubId!].shortName} want you to pay at least ${Math.round(t.minShare * 100)}% of his wages.`);
  }
  if (weeklyWageBill(world, borrower.id) + offer.wage > borrower.finances.wageBudget * 1.02) return finish("rejected", "The board won't let the wage bill go over budget.");
  if (t.refuses) return finish("refused", t.refuses);
  startLoan(world, p, borrower, share);
  if (deal && p.loan) p.loan.buy = deal;
  return finish("completed", `${p.name} joins on loan until the end of the season${deal ? (deal.obligation ? `, then for €${(deal.fee / 1e6).toFixed(1)}M` : ` with an option to buy for €${(deal.fee / 1e6).toFixed(1)}M`) : ""}.`);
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
