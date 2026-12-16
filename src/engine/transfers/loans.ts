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
import { createRng, hashSeed, next } from "../rng";
import { roundMoney } from "../value";
import { marketContext } from "./policy";
import { playingShare, shareContext } from "./listing";
import { pushNews } from "./market";

export const LOAN_TUNING = {
  /** Most players a club can have in on loan at once, as FIFA's rule for loans between countries
   *  (six from July 2024): players aged 21 or under don't count. Real squads have had up to nine. */
  maxLoansIn: 6,
  loanCapExemptAge: 21,
  /** Most loanees of any age a computer club takes on (the most a real squad had in 2026: nine). */
  maxLoansInAll: 9,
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

/**
 * Options to buy on the real loans a save starts with. Clubs don't publish them, so they are
 * estimated: CIES found only 30% of players loaned to the big five leagues (2009-2019) went back to
 * their clubs, the rest mostly joining the borrower or moving on. So older loanees (often a sale in
 * all but name) usually carry one, young ones (out to play) rarely. Some are obligations, more often
 * in Italy (the obbligo di riscatto), and only within what the borrower could pay.
 */
export const REAL_LOAN_OPTIONS = {
  /** Chance of an option by age: 20 or under / 21-23 / 24 and over. */
  chance: [0.15, 0.4, 0.6] as [number, number, number],
  /** The fee: his value plus up to this much more. */
  feeAbove: 0.3,
  /** Share of options that are obligations: Italian borrowers / others. */
  obligation: { ita: 0.4, other: 0.15 },
  /** At the end of the loan a computer borrower takes up an option for a player who played at
   *  least this share of its league minutes, if the fee is within its transfer budget. */
  regularShare: 0.5,
  maxAge: 31,
};

export function estimateLoanOptions(world: GameWorld): void {
  const t = REAL_LOAN_OPTIONS;
  for (const p of Object.values(world.players)) {
    if (!p.loanFrom || !p.loan || p.loan.buy || !p.clubId) continue;
    const borrower = world.clubs[p.clubId];
    if (!borrower) continue;
    const rng = createRng(hashSeed(world.meta.seed, "loan-option", p.id));
    const age = ageOn(p.birthDate, world.meta.date);
    if (next(rng) >= t.chance[age <= 20 ? 0 : age <= 23 ? 1 : 2]) continue;
    const fee = roundMoney(p.value * (1 + t.feeAbove * next(rng)));
    const italian = borrower.leagueId.startsWith("ita");
    const obligation = next(rng) < (italian ? t.obligation.ita : t.obligation.other) && fee <= borrower.finances.transferBudget;
    p.loan.buy = { fee, obligation };
  }
}

/**
 * End of season: computer clubs decide on their options to buy. A loanee who played regularly
 * (half the league minutes) and whom the club can afford stays for the fee when the loan ends.
 */
export function decideLoanOptions(world: GameWorld, played = marketContext(world).played): void {
  const t = REAL_LOAN_OPTIONS;
  const user = world.meta.userClubId;
  const sc = shareContext(world, played);
  // The fees are paid when the loans end (endLoans); until then, what each club has committed.
  const committed = new Map<string, number>();
  for (const p of Object.values(world.players)) {
    const buy = p.loan?.buy;
    if (!buy || buy.obligation || buy.exercised || !p.clubId || p.clubId === user || p.retired) continue;
    const club = world.clubs[p.clubId];
    const spent = committed.get(club?.id ?? "") ?? 0;
    if (!club || spent + buy.fee > club.finances.transferBudget || ageOn(p.birthDate, world.meta.date) > t.maxAge) continue;
    const share = playingShare(world, p, world.meta.date, sc);
    if (share === null || share < t.regularShare) continue;
    buy.exercised = true;
    committed.set(club.id, spent + buy.fee);
    if (p.loanFrom === user) {
      pushNews(world, {
        date: world.meta.date,
        category: "transfers",
        headline: `${club.shortName} take up their option on ${p.name}`,
        body: `${p.name} joins ${club.name} for good when his loan ends: €${(buy.fee / 1e6).toFixed(1)}M comes to you.`,
        clubIds: [user, club.id],
        playerIds: [p.id],
        importance: 3,
      });
    }
  }
}

/** Whether a loanee counts towards his borrower's limit: players aged 21 or under don't. */
export function countsTowardLoans(p: Player, date: string): boolean {
  return !!p.loanFrom && ageOn(p.birthDate, date) > LOAN_TUNING.loanCapExemptAge;
}

/** Players a club has in on loan who count towards the limit. */
export function loansInCount(world: GameWorld, clubId: string): number {
  return Object.values(world.players).filter((q) => q.clubId === clubId && countsTowardLoans(q, world.meta.date)).length;
}

/** The player's place in the pecking order for his position group at a club (1 = first choice). */
export function rankAt(world: GameWorld, p: Player, clubId: string, squad?: Player[]): number {
  const g = POSITION_GROUP[p.positions[0]];
  const o = overall(p);
  let rank = 1;
  // `squad`, when given, is the club's players already found (not retired), to save a search of everyone.
  for (const q of squad ?? Object.values(world.players)) {
    if (q.id === p.id || q.clubId !== clubId || q.retired) continue;
    if (POSITION_GROUP[q.positions[0]] === g && overall(q) > o) rank++;
  }
  return rank;
}

/** Would he play regularly at this club? Within the starters for his group, plus one. */
export function wouldPlay(world: GameWorld, p: Player, club: Club, squad?: Player[]): boolean {
  const starters = startersByGroup(club.tactics.formation)[POSITION_GROUP[p.positions[0]]];
  return rankAt(world, p, club.id, squad) <= starters + 1;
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
