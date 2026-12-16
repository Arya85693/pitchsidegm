/**
 * Transfer negotiations: rounds of bids with a selling club, then the player's personal terms.
 *
 * The selling club has a valuation (pricing.ts: value, age, contract, importance), opens above
 * it and has a walk-away price (its floor) a little below it, lower when it wants the player
 * gone or needs money. The user never sees the floor: the scout gives a range that is narrower
 * for leagues he knows. Each bid is answered with a yes, a counter that moves towards the bid,
 * or a no. Bids below its walk-away price make it angry, more the further below they are (a
 * lowball still gets a counter; a bid just under the price barely registers), and when its
 * anger reaches 100 talks end for a while. Quiet days calm it down. On deadline day clubs drop the price of players they want
 * gone and hold out for the ones they would have to replace.
 *
 * A bid is a package: the fee, paid at once or in yearly instalments (worth less to the
 * seller), an add-on paid if something happens (counted at its chance), a sell-on share of the
 * next fee, and one of the buyer's players in part-exchange. A release clause (every contract
 * in Spain has one) can't be refused when it is paid in one go.
 *
 * Personal terms follow: wage, length, signing-on fee, release clause and a promise of playing
 * time. A broken promise costs morale (promises.ts). Renewals use the same talks.
 *
 * Rival clubs can join the race for a player while talks drag on, and take him if the user
 * doesn't close the deal in time.
 *
 * Loan talks work the same way (the same anger, counters and cooling off): the lending club has
 * a share of the wage it wants paid and a lowest share it takes. For a player on its loan list
 * the deal can include an option or an obligation to buy him when the loan ends, at a fee
 * haggled like a transfer fee (an option costs a little more).
 *
 * Calibrated on real fees: see FEE_MODEL in pricing.ts and docs/How the World Works.md §5.
 */
import { addDays, daysBetween } from "../calendar";
import { bookTransfer, weeklyWageBill } from "../finance";
import { pull } from "../legacy";
import { ageOn, overall } from "../ratings";
import { noticeSquadLimit, signingBlock, squadLimitBlock } from "../registration";
import { createRng, hashSeed, next, type Rng } from "../rng";
import { POSITION_GROUP, type Club, type Player } from "../types";
import { roundMoney } from "../value";
import type { GameWorld } from "../world";
import { newId } from "../world";
import {
  completeTransfer, pushNews, seasonEndYear, startLoan, windowOpen, type TransferOffer, type TransferRecord,
} from "./market";
import { isFirstTeam, marketContext, sellerTerms, type MarketContext } from "./policy";
import { ageFeeFactor, askingPrice, dampBigFee, contractYears, refusesToJoin, roundWage, startersByGroup, wageDemand } from "./pricing";
import { LOAN_TUNING, countsTowardLoans, loanTerms, loansInCount, rankAt } from "./loans";
import { isExternalClub } from "../world";

export const NEGOTIATION_TUNING = {
  /** The seller opens this far above its valuation (lowest, highest; fixed per player, buyer and window). */
  askMarkup: [1.08, 1.25] as const,
  /** Its walk-away price as a share of the valuation: centre and ± spread. */
  floorShare: 0.9,
  floorSpread: 0.07,
  /** Lower when it wants him gone (listed, asked to leave, outside the first team) or is short of money. */
  keenDiscount: 0.03,
  brokeDiscount: 0.07,
  /** The last days of a window. */
  deadlineDays: 3,
  deadlineDiscount: 0.08,
  deadlinePremium: 0.06,
  /** A bid under this share of the floor offends. */
  lowball: 0.7,
  /** A raise smaller than this share of the ask is a token one. */
  smallRaise: 0.02,
  /** Days before talks can start again after they break down. */
  cooldownDays: 10,
  /** Share of the gap between ask and bid the seller gives up per round (bid over its floor). */
  concession: [0.35, 0.6] as const,
  /** …and below its floor, so it still moves a little. */
  concessionBelow: 0.15,
  /** Over the floor and within this share of the gap to the ask, the seller takes the bid. */
  closeEnough: 0.25,
  /** Each year a payment is put off is worth this much less to the seller. */
  deferDiscount: 0.07,
  maxInstalments: 4,
  /** A seller counts an add-on at its chance of being paid, times this, and at most this share of the fixed fee. */
  addOnTrust: 0.85,
  addOnCap: 0.5,
  /** Appearances (all competitions) that trigger an appearance add-on. */
  addOnApps: 25,
  maxSellOn: 0.3,
  /** The next fee as a share of this one, by age now (≤21, ≤24, ≤27, older), and the chance of one. */
  resale: [[21, 1.2], [24, 0.8], [27, 0.45], [99, 0.15]] as const,
  resaleChance: 0.5,
  /** A player offered in part-exchange is worth this share of his valuation to a club that wants him. */
  exchangeShare: 0.85,
  /** He must make their best this many to be wanted. */
  exchangeRank: 18,
  /** Half-width of the scout's estimate of the walk-away price, by what he knows. */
  scoutWidth: { league: 0.05, country: 0.09, other: 0.14, shortlisted: -0.02 },
  /** The board lets instalments and add-ons still owed reach this share of the transfer budget. */
  deferredCap: 1,
  // Personal terms.
  /** The player's agent opens this far above what he expects (lowest, highest). */
  wageMarkup: [1.04, 1.14] as const,
  /** …and he would sign for this share of it. */
  wageFloor: [0.9, 0.98] as const,
  termsPatience: 3,
  /** A promise is worth this share of the wage to a player (more to an ambitious one). */
  promiseValue: { none: 0, rotation: 0.03, starter: 0.07 } as Record<Promise, number>,
  /** A release clause he could leave for (at most this multiple of his value) is worth this much. */
  clauseExit: 2.5,
  clauseValue: 0.04,
  /** Release clauses for contracts at Spanish clubs, as a multiple of value, by club reputation. */
  spanishClause: [[85, 6], [75, 4], [0, 3]] as const,
  // Computer clubs' bids for the user's players.
  /** A buyer's most is this multiple of the seller's valuation (lowest, highest), within its budget. */
  buyerHeadroom: [0.98, 1.2] as const,
  /** …and for one of the seller's key men (a first-team player it isn't keen to sell), as real
   *  clubs stretch to prise a starter away. */
  keyHeadroom: [1.1, 1.3] as const,
  /** Rounds of counters a buyer takes before walking away. */
  counterRounds: 2,
  /** A counter this far over the buyer's most ends talks. */
  counterTooFar: 1.25,
  // Rival clubs.
  /** Chance per day that a rival joins the race for a player in open talks, worth at least this. */
  rivalChance: 0.05,
  rivalMinValue: 8_000_000,
  /** Days the user then has to close the deal, and how much the price and his wage demand rise. */
  rivalDays: 3,
  rivalRise: 0.08,
  // Anger (0 to 100; talks end at 100).
  anger: {
    /** A bid just under the walk-away price, and how much more for each share of it missing. */
    below: 5,
    perShort: 120,
    /** An insulting bid; the first one is a warning. */
    insult: 45,
    firstInsult: 30,
    /** A token raise (under smallRaise). */
    token: 10,
    /** A real raise (at least this share of the ask) halves the anger a bid causes. */
    bigRaise: 0.05,
    /** A key player's club angers faster, one keen to sell slower, and everyone in the last days. */
    key: 1.4,
    keen: 0.7,
    deadline: 1.2,
    /** At this anger a bid over the walk-away price is simply taken. */
    takeIt: 75,
    /** Calming per day without a bid. */
    calmPerDay: 8,
  },
  /** The player's agent: anger at a fair counter, and per share of his floor missing. */
  termsAnger: { counter: 15, below: 8, perShort: 200, lowball: 0.85 },
  // Loan talks.
  loan: {
    /** The lowest wage share the lender takes moves this much either way, by player, buyer and window. */
    shareSpread: 0.1,
    /** …up when the lender is short of money, down for a loan-listed player in the last days. */
    brokeShare: 0.1,
    deadlineShare: 0.1,
    /** The lender opens this far above its lowest share (lowest, highest). */
    shareMarkup: [0.1, 0.3] as const,
    /** An option to buy costs this much more than an obligation. */
    optionPremium: 1.1,
    /** Half-width of the scout's estimate of the lowest share. */
    scoutShare: 0.1,
  },
};

export type Promise = "none" | "rotation" | "starter";

export interface DealPackage {
  /** The fixed fee, all instalments together. */
  fee: number;
  /** Yearly payments: 1 = all now. */
  instalments: number;
  addOn?: { amount: number; condition: "apps" | "title" } | null;
  /** Share of the next fee that goes to the selling club (0 to 0.3). */
  sellOn?: number;
  /** One of the buyer's players offered in part-exchange. */
  exchangeId?: string | null;
}

export interface PersonalTerms {
  wage: number;
  years: number;
  signingFee: number;
  releaseClause: number | null;
  promise: Promise;
}

export interface TalkLine {
  date: string;
  who: "you" | "club" | "player" | "news";
  text: string;
}

export interface Negotiation {
  id: string;
  playerId: string;
  buyerId: string;
  sellerId: string | null;
  kind: "transfer" | "free" | "renewal" | "loan";
  /** fee: agreeing the fee · terms: the player's contract · done · off: broken down or lost. */
  stage: "fee" | "terms" | "done" | "off";
  opened: string;
  seed: number;
  /** Hidden: the seller's valuation and walk-away price, as when talks opened. */
  valuation: number;
  floor: number;
  /** The seller's current price, as a fee paid at once. */
  ask: number;
  /** 0 calm to 100 talks end: the selling club, then the player's agent. */
  anger?: number;
  termsAnger?: number;
  /** How quickly the seller angers (key player, keen to sell, deadline). */
  temper?: number;
  /** Older saves: rounds of patience instead of anger. */
  patience?: number;
  patienceMax?: number;
  /** Value of the best bid so far. */
  best?: number;
  /** The fee package agreed. */
  agreed?: DealPackage;
  /** Hidden: what the player would sign for, and his agent's current demand (weekly). */
  wageFloor?: number;
  wageAsk?: number;
  /** Older saves. */
  termsPatience?: number;
  /** Value of the best terms offered so far (weekly). */
  bestTerms?: number;
  rival?: { clubId: string; until: string } | null;
  /** Talks can't restart before this date after breaking down. */
  coolUntil?: string;
  log: TalkLine[];
  /** How the deal graded (grade.ts), once done. */
  grade?: string;
  /** Last day the other side's anger was eased. */
  calmedOn?: string;
  /**
   * Loan talks: the lender's wanted and lowest share of the wage (0 to 1) and the best offered.
   * For a buy clause, valuation, floor and ask above are the fee for an obligation; `buyBlocked`
   * says why there can't be one.
   */
  loan?: { shareAsk: number; shareFloor: number; bestShare?: number; buyBlocked: string | null };
}

export interface Tension {
  /** 0 calm to 100 about to walk away. */
  level: number;
  label: string;
  hint: string;
}

/** The selling club's anger (0–100), or older saves' rounds of patience turned into it. */
export function feeAnger(neg: Negotiation): number {
  if (neg.anger != null) return neg.anger;
  const max = neg.patienceMax ?? 3;
  return max > 0 ? Math.round(90 * (1 - (neg.patience ?? max) / max)) : 0;
}

/** The agent's anger (0–100). */
export function termsAngerOf(neg: Negotiation): number {
  if (neg.termsAnger != null) return neg.termsAnger;
  return neg.termsPatience != null ? Math.round(90 * (1 - neg.termsPatience / 3)) : 0;
}

/**
 * How tense talks are: the other side's anger, and more with a rival in the race. Low bids
 * anger it, more the further below its price they are; a few quiet days calm it.
 */
export function tension(neg: Negotiation): Tension {
  const t = NEGOTIATION_TUNING;
  const fee = neg.stage === "fee";
  const anger = fee ? feeAnger(neg) : termsAngerOf(neg);
  const level = Math.round(Math.min(100, anger + (neg.rival ? 15 : 0)));
  const bids = neg.log.filter((l) => l.who === "you").length;
  const who = fee ? "The club" : "His agent";
  if (anger >= t.anger.takeIt) return { level, label: "Breaking point", hint: `${who} ${fee ? "are" : "is"} close to walking away. One more low offer could end it; a fair one will probably be taken. Or wait a few days for things to cool.` };
  if (anger >= 45) return { level, label: "Tense", hint: `${who} ${fee ? "are" : "is"} losing patience. Bids far below the price and tiny raises make it worse; getting close doesn't.` };
  if (anger >= 20) return { level, label: "Businesslike", hint: "Normal haggling. There is room to move." };
  return { level, label: "Calm", hint: bids ? "No harm done yet." : "Talks have just opened. A first bid under the asking price is normal; an insulting one is not." };
}

/**
 * How much angrier a bid makes the other side. Below its price: a little when close, more the
 * further below (an insult most); a real raise halves it, a token raise adds to it.
 */
function angerFrom(value: number, prior: number, floor: number, ask: number, o: { below: number; perShort: number; lowball: number; insult: number; firstInsult: number }): number {
  const t = NEGOTIATION_TUNING;
  const raise = prior > 0 ? value - prior : Infinity;
  let add = 0;
  if (value < floor) {
    const short = (floor - value) / Math.max(1, floor);
    add = value < floor * o.lowball ? (prior > 0 ? o.insult : o.firstInsult) : o.below + o.perShort * short;
  }
  if (prior > 0 && raise >= ask * t.anger.bigRaise) add *= 0.5;
  if (prior > 0 && raise < ask * t.smallRaise) add += t.anger.token;
  return add;
}

// ---------------------------------------------------------------------------
// The selling club's position
// ---------------------------------------------------------------------------

/** "2027S" or "2028W": the window a date falls in, so a club's stance holds for a window. */
function windowKey(date: string): string {
  const m = Number(date.slice(5, 7));
  const y = Number(date.slice(0, 4));
  return m === 1 ? `${y}W` : `${y}S`;
}

function u(seed: number, ...parts: (string | number)[]): number {
  return next(createRng(hashSeed(seed, ...parts)));
}

export function lastDaysOfWindow(date: string): boolean {
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const last = m === 1 ? 31 : m === 8 ? 31 : 0;
  return last > 0 && d > last - NEGOTIATION_TUNING.deadlineDays;
}

export interface SellerPosition {
  /** What the club thinks he is worth to this buyer (any premium for a smaller buyer included). */
  valuation: number;
  floor: number;
  ask: number;
  /** How quickly it angers in talks. */
  temper: number;
  /** The club would be glad to move him on. */
  keen: boolean;
  firstTeam: boolean;
  blocked: string | null;
}

/** The selling club's stance on selling `p` to `buyer` this window. */
export function sellerPosition(
  world: GameWorld, p: Player, buyer: Club, squad: Player[], ctx: MarketContext = marketContext(world), date = world.meta.date,
): SellerPosition {
  const seller = world.clubs[p.clubId!];
  const terms = sellerTerms(world, p, squad, seller, buyer, ctx);
  const valuation = askingPrice(p, squad, seasonEndYear(world), seller.finances.ownerWealth) * terms.premium;
  return { ...stance(world, p, buyer, seller, valuation, isFirstTeam(p, squad), date), blocked: terms.block };
}

/** Floor, ask and temper from a valuation: fixed per player, buyer and window, moved by deadline day. */
export function stance(
  world: GameWorld, p: Player, buyer: Club, seller: Club, valuation: number, firstTeam: boolean, date = world.meta.date,
): Omit<SellerPosition, "blocked"> {
  const t = NEGOTIATION_TUNING;
  valuation = dampBigFee(valuation, p.value);
  const keen = p.transferStatus === "listed" || p.transferStatus === "requested" || !firstTeam;
  const key = `${p.id}|${buyer.id}|${windowKey(date)}`;
  let floorShare = t.floorShare + (u(world.meta.seed, "floor", key) - 0.5) * 2 * t.floorSpread;
  if (keen) floorShare -= t.keenDiscount;
  if (seller.finances.balance < 0) floorShare -= t.brokeDiscount;
  const deadline = lastDaysOfWindow(date);
  if (deadline) floorShare += firstTeam && !keen ? t.deadlinePremium : -t.deadlineDiscount;
  const markup = t.askMarkup[0] + u(world.meta.seed, "ask", key) * (t.askMarkup[1] - t.askMarkup[0]);
  const floor = roundMoney(valuation * Math.min(floorShare, markup - 0.02));
  const ask = roundMoney(valuation * markup);
  const temper = (keen ? t.anger.keen : firstTeam ? t.anger.key : 1) * (deadline ? t.anger.deadline : 1);
  return { valuation: roundMoney(valuation), floor, ask, temper, keen, firstTeam };
}

/**
 * A fee two computer clubs agree: somewhere between the seller's floor and its ask, nearer the
 * floor when the seller is keen to sell. This spreads fees around value as real ones are.
 */
export function agreedFee(pos: Pick<SellerPosition, "floor" | "ask" | "keen">, rng: Rng): number {
  const x = next(rng);
  const w = pos.keen ? x ** 1.5 : Math.sqrt(x);
  return roundMoney(pos.floor + (pos.ask - pos.floor) * w);
}

// ---------------------------------------------------------------------------
// Release clauses
// ---------------------------------------------------------------------------

/** Spanish clubs must put a release clause in every contract. */
export function clauseRequired(club: Club | null | undefined): boolean {
  return !!club && club.leagueId.startsWith("esp");
}

/** The usual clause for a contract at this club: a multiple of the player's value by the club's standing. */
export function defaultClause(p: Player, club: Club): number {
  const row = NEGOTIATION_TUNING.spanishClause.find(([rep]) => club.reputation >= rep)!;
  return roundMoney(Math.max(1_000_000, p.value * row[1]));
}

/** A player's release clause: the one in his contract, or the usual one at a Spanish club. */
export function releaseClauseOf(world: GameWorld, p: Player): number | null {
  if (p.contract.releaseClause) return p.contract.releaseClause;
  const club = p.clubId ? world.clubs[p.clubId] : null;
  return clauseRequired(club) && !p.loanFrom ? defaultClause(p, club!) : null;
}

// ---------------------------------------------------------------------------
// What a package is worth
// ---------------------------------------------------------------------------

/** Chance an add-on is paid, as the seller sees it. */
export function addOnChance(world: GameWorld, p: Player, buyer: Club, condition: "apps" | "title"): number {
  if (condition === "apps") {
    const starters = startersByGroup(buyer.tactics.formation)[POSITION_GROUP[p.positions[0]]];
    const rank = rankAt(world, p, buyer.id);
    return rank <= starters ? 0.75 : rank <= starters + 1 ? 0.5 : 0.2;
  }
  const league = world.leagues.find((l) => l.id === buyer.leagueId);
  const order = league ? [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation) : [];
  const i = order.indexOf(buyer.id);
  return i === 0 ? 0.4 : i <= 2 ? 0.15 : i <= 5 ? 0.04 : 0.01;
}

/** What one of the buyer's players is worth to the selling club in part-exchange (0 = not wanted), and why not. */
export function exchangeValue(world: GameWorld, x: Player, seller: Club): { value: number; reason: string | null } {
  const t = NEGOTIATION_TUNING;
  const from = x.clubId ? world.clubs[x.clubId] : null;
  if (x.loanFrom) return { value: 0, reason: `${x.name} is on loan.` };
  const age = ageOn(x.birthDate, world.meta.date);
  const squad = Object.values(world.players).filter((q) => q.clubId === seller.id && !q.retired);
  const o = overall(x);
  const rank = squad.filter((q) => overall(q) > o).length + 1;
  if (rank > t.exchangeRank || age > 31) return { value: 0, reason: `${seller.shortName} don't want ${x.name}.` };
  const refuses = refusesToJoin(x, seller, from, world.meta.date);
  if (refuses) return { value: 0, reason: refuses };
  const block = signingBlock(world, seller, x);
  if (block) return { value: 0, reason: block };
  return { value: roundMoney(x.value * ageFeeFactor(age) * t.exchangeShare), reason: null };
}

/** What a package is worth to the selling club, as a fee paid at once. */
export function packageValue(world: GameWorld, p: Player, buyer: Club, pkg: DealPackage): number {
  const t = NEGOTIATION_TUNING;
  const n = Math.max(1, Math.min(t.maxInstalments, Math.round(pkg.instalments || 1)));
  let worth = 0;
  for (let k = 0; k < n; k++) worth += (pkg.fee / n) * (1 - t.deferDiscount) ** k;
  if (pkg.addOn && pkg.addOn.amount > 0) {
    const counted = pkg.addOn.amount * addOnChance(world, p, buyer, pkg.addOn.condition) * t.addOnTrust;
    worth += Math.min(counted, pkg.fee * t.addOnCap);
  }
  if (pkg.sellOn && pkg.sellOn > 0) {
    const age = ageOn(p.birthDate, world.meta.date);
    const resale = t.resale.find(([a]) => age <= a)![1];
    worth += Math.min(t.maxSellOn, pkg.sellOn) * pkg.fee * resale * t.resaleChance;
  }
  if (pkg.exchangeId) {
    const x = world.players[pkg.exchangeId];
    const seller = p.clubId ? world.clubs[p.clubId] : null;
    if (x && seller) worth += exchangeValue(world, x, seller).value;
  }
  return Math.round(worth);
}

// ---------------------------------------------------------------------------
// The scout's read
// ---------------------------------------------------------------------------

/** The scout's estimate of the fee the club would take, as a range. Narrower for leagues he knows. */
export function scoutEstimate(world: GameWorld, neg: Negotiation): { low: number; high: number } {
  const p = world.players[neg.playerId];
  const me = world.clubs[neg.buyerId];
  const seller = neg.sellerId ? world.clubs[neg.sellerId] : null;
  return scoutRange(world, p, me, seller, currentFloor(world, neg), neg.opened);
}

/**
 * The scout's range for a seller's walk-away price: narrower for leagues he knows. Fixed per
 * player, buyer and window, so the advice before talks and the estimate during them agree.
 */
export function scoutRange(world: GameWorld, p: Player, me: Club, seller: Club | null, floor: number, date = world.meta.date): { low: number; high: number } {
  const t = NEGOTIATION_TUNING;
  let w = !seller ? t.scoutWidth.league
    : seller.leagueId === me.leagueId ? t.scoutWidth.league
    : seller.leagueId.slice(0, 3) === me.leagueId.slice(0, 3) ? t.scoutWidth.country
    : t.scoutWidth.other;
  if (world.shortlist?.includes(p.id)) w += t.scoutWidth.shortlisted;
  // The true floor sits somewhere inside the range, not always in the middle.
  const off = (u(world.meta.seed, "scout", p.id, me.id, windowKey(date)) - 0.5) * w;
  return { low: roundMoney(floor * (1 - w + off)), high: roundMoney(floor * (1 + w + off)) };
}

/** The seller's floor today: deadline days and rivals move it. */
function currentFloor(world: GameWorld, neg: Negotiation): number {
  const t = NEGOTIATION_TUNING;
  let f = neg.floor;
  if (lastDaysOfWindow(world.meta.date) && !lastDaysOfWindow(neg.opened)) {
    const p = world.players[neg.playerId];
    const squad = Object.values(world.players).filter((q) => q.clubId === neg.sellerId && !q.retired);
    const keen = p.transferStatus === "listed" || p.transferStatus === "requested" || !isFirstTeam(p, squad);
    f *= keen ? 1 - t.deadlineDiscount : 1 + t.deadlinePremium;
  }
  return Math.min(roundMoney(f), neg.ask);
}

// ---------------------------------------------------------------------------
// Opening talks
// ---------------------------------------------------------------------------

/** The user's open talks for a player: to sign him (or renew him), or with `loan` to borrow him. */
export function activeTalks(world: GameWorld, playerId: string, loan = false): Negotiation | undefined {
  const user = world.meta.userClubId;
  return (world.negotiations ?? []).find((n) => n.playerId === playerId && n.buyerId === user && (n.kind === "loan") === loan && (n.stage === "fee" || n.stage === "terms"));
}

export function lastTalks(world: GameWorld, playerId: string, loan = false): Negotiation | undefined {
  const user = world.meta.userClubId;
  return [...(world.negotiations ?? [])].reverse().find((n) => n.playerId === playerId && n.buyerId === user && (n.kind === "loan") === loan);
}

function line(world: GameWorld, neg: Negotiation, who: TalkLine["who"], text: string): void {
  neg.log.push({ date: world.meta.date, who, text });
}

const fmt = (v: number) => (v >= 1e6 ? `€${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)}M` : `€${Math.round(v / 1000)}K`);
const fmtWage = (v: number) => `€${Math.round(v / 1000)}K a week`;

/** Open talks for a player (another club's, a free agent, or one of the user's for a new contract). */
export function openTalks(world: GameWorld, playerId: string): { neg?: Negotiation; error?: string } {
  const p = world.players[playerId];
  const user = world.meta.userClubId;
  const buyer = world.clubs[user];
  if (!p || p.retired) return { error: "He has left the game." };
  const open = activeTalks(world, playerId);
  if (open) return { neg: open };
  const last = lastTalks(world, playerId);
  if (last?.coolUntil && last.coolUntil > world.meta.date) {
    return { error: `${last.sellerId && last.kind === "transfer" ? world.clubs[last.sellerId].shortName : p.name} won't talk again until ${last.coolUntil}.` };
  }
  if (p.loanFrom) return { error: `${p.name} is on loan: his contract is with ${world.clubs[p.loanFrom].shortName}.` };
  const seed = hashSeed(world.meta.seed, p.id, world.meta.date, "talks");
  const base: Negotiation = {
    id: newId(world, "n"), playerId, buyerId: user, sellerId: p.clubId, kind: "transfer", stage: "fee",
    opened: world.meta.date, seed, valuation: 0, floor: 0, ask: 0, anger: 0, log: [],
  };
  if (p.clubId === user) {
    if (p.transferStatus === "requested") return { error: `${p.name} has asked to leave and won't sign.` };
    const neg: Negotiation = { ...base, kind: "renewal", stage: "terms" };
    startTerms(world, neg);
    return { neg: keep(world, neg) };
  }
  if (buyer.transferBanUntil && buyer.transferBanUntil > world.meta.date) return { error: `You are under a transfer ban until ${buyer.transferBanUntil}.` };
  const block = signingBlock(world, buyer, p);
  if (block) return { error: block };
  const refuses = refusesToJoin(p, buyer, p.clubId ? world.clubs[p.clubId] : null, world.meta.date);
  if (refuses) return { error: refuses };
  if (!p.clubId) {
    const neg: Negotiation = { ...base, kind: "free", stage: "terms" };
    startTerms(world, neg);
    return { neg: keep(world, neg) };
  }
  if (!windowOpen(world.meta.date, world.clubs[world.meta.userClubId]?.country)) return { error: "The transfer window is closed. Free agents can still be signed." };
  const squad = Object.values(world.players).filter((q) => q.clubId === p.clubId && !q.retired);
  const pos = sellerPosition(world, p, buyer, squad);
  const clause = releaseClauseOf(world, p);
  if (pos.blocked && !clause) return { error: pos.blocked };
  const neg: Negotiation = {
    ...base, valuation: pos.valuation, floor: pos.floor, ask: pos.ask, temper: pos.temper,
  };
  const seller = world.clubs[p.clubId];
  if (pos.blocked) {
    // Not for sale, but the clause can be paid.
    neg.ask = clause!;
    neg.floor = clause!;
    line(world, neg, "club", `${pos.blocked} His release clause is ${fmt(clause!)}, paid in one go.`);
  } else {
    line(world, neg, "club", `${seller.shortName} would want ${fmt(pos.ask)} for ${p.name}.${clause ? ` His release clause is ${fmt(clause)}.` : ""}`);
  }
  return { neg: keep(world, neg) };
}

function keep(world: GameWorld, neg: Negotiation): Negotiation {
  (world.negotiations ??= []).push(neg);
  if (world.negotiations.length > 120) world.negotiations.splice(0, world.negotiations.length - 120);
  return neg;
}

function find(world: GameWorld, negId: string): Negotiation | undefined {
  return world.negotiations?.find((n) => n.id === negId);
}

// ---------------------------------------------------------------------------
// The fee
// ---------------------------------------------------------------------------

/** Money the club still owes in instalments and add-ons. */
export function deferredOwed(world: GameWorld, clubId: string): number {
  return (world.payments ?? []).filter((x) => x.from === clubId).reduce((n, x) => n + x.amount, 0);
}

/** Can the club afford this package? Returns why not, or null. */
export function affordable(world: GameWorld, buyer: Club, pkg: DealPackage, signingFee = 0): string | null {
  const t = NEGOTIATION_TUNING;
  const n = Math.max(1, Math.min(t.maxInstalments, Math.round(pkg.instalments || 1)));
  const now = pkg.fee / n + signingFee;
  if (now > buyer.finances.transferBudget) return "The board won't sanction paying that much now: it is above your transfer budget.";
  const later = pkg.fee - pkg.fee / n + (pkg.addOn?.amount ?? 0);
  if (later > 0 && deferredOwed(world, buyer.id) + later > buyer.finances.transferBudget * t.deferredCap) {
    return "The board won't commit that much of future budgets: lower the instalments or add-ons.";
  }
  return null;
}

export interface BidResult { ok: boolean; text: string; neg?: Negotiation }

/** The user bids. The seller accepts, counters or rejects; poor bids anger it. */
export function bidFee(world: GameWorld, negId: string, input: DealPackage): BidResult {
  const t = NEGOTIATION_TUNING;
  const neg = find(world, negId);
  if (!neg || neg.stage !== "fee") return { ok: false, text: "These talks are over." };
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  const seller = world.clubs[neg.sellerId!];
  if (p.clubId !== neg.sellerId) return end(world, neg, `${p.name} is no longer at ${seller.shortName}.`);
  if (!windowOpen(world.meta.date, buyer.country)) return end(world, neg, "The window has closed.");
  const pkg: DealPackage = {
    fee: roundMoney(Math.max(0, input.fee)),
    instalments: Math.max(1, Math.min(t.maxInstalments, Math.round(input.instalments || 1))),
    addOn: input.addOn && input.addOn.amount > 0 ? { amount: roundMoney(input.addOn.amount), condition: input.addOn.condition } : null,
    sellOn: Math.max(0, Math.min(t.maxSellOn, Math.round((input.sellOn ?? 0) * 100) / 100)),
    exchangeId: input.exchangeId || null,
  };
  const cant = affordable(world, buyer, pkg);
  if (cant) return { ok: false, text: cant, neg };
  if (pkg.exchangeId) {
    const x = world.players[pkg.exchangeId];
    if (!x || x.clubId !== buyer.id) return { ok: false, text: "You can only offer one of your own players.", neg };
    const ex = exchangeValue(world, x, seller);
    if (ex.reason) return { ok: false, text: ex.reason, neg };
  }
  line(world, neg, "you", describePackage(world, pkg));

  // A release clause paid in one go can't be refused.
  const clause = releaseClauseOf(world, p);
  if (clause && pkg.instalments === 1 && pkg.fee >= clause) {
    return agree(world, neg, { ...pkg, fee: clause, addOn: null, sellOn: 0, exchangeId: null }, `You pay ${p.name}'s release clause of ${fmt(clause)}. ${seller.shortName} can't refuse.`);
  }

  const value = packageValue(world, p, buyer, pkg);
  const floor = currentFloor(world, neg);
  const prior = neg.best ?? 0;
  neg.best = Math.max(prior, value);
  if (value >= neg.ask) return agree(world, neg, pkg, `${seller.shortName} accept.`);
  const before = feeAnger(neg);
  const temper = neg.temper ?? 1;
  neg.anger = Math.min(100, before + temper * angerFrom(value, prior, floor, neg.ask, { ...t.anger, lowball: t.lowball }));
  if (value >= floor) {
    const gap = (neg.ask - value) / Math.max(1, neg.ask - floor);
    if (gap <= t.closeEnough || before >= t.anger.takeIt) return agree(world, neg, pkg, `${seller.shortName} accept.`);
    const c = t.concession[0] + u(neg.seed, "concede", neg.log.length) * (t.concession[1] - t.concession[0]);
    neg.ask = Math.max(floor, roundMoney(neg.ask - (neg.ask - value) * c));
    if (neg.anger >= 100) return collapse(world, neg, `${seller.shortName} are tired of token raises and end talks.`);
    return counter(world, neg, `${seller.shortName} come down to ${fmt(neg.ask)}.`);
  }
  // Below the floor.
  const insulting = value < floor * t.lowball;
  if (neg.anger >= 100) return collapse(world, neg, `${seller.shortName} have had enough and end talks.`);
  if (insulting) return counter(world, neg, `${seller.shortName} call the offer insulting. They still want ${fmt(neg.ask)}.`);
  neg.ask = Math.max(floor, roundMoney(neg.ask - (neg.ask - value) * t.concessionBelow));
  return counter(world, neg, `${seller.shortName} reject it. They want ${fmt(neg.ask)}.`);
}

function counter(world: GameWorld, neg: Negotiation, text: string): BidResult {
  line(world, neg, "club", text);
  return { ok: false, text, neg };
}

function collapse(world: GameWorld, neg: Negotiation, text: string): BidResult {
  neg.stage = "off";
  neg.coolUntil = addDays(world.meta.date, NEGOTIATION_TUNING.cooldownDays);
  line(world, neg, "club", text);
  return { ok: false, text, neg };
}

function end(world: GameWorld, neg: Negotiation, text: string): BidResult {
  neg.stage = "off";
  line(world, neg, "news", text);
  return { ok: false, text, neg };
}

function agree(world: GameWorld, neg: Negotiation, pkg: DealPackage, text: string): BidResult {
  neg.agreed = pkg;
  neg.stage = "terms";
  line(world, neg, "club", `${text} Now agree terms with the player.`);
  startTerms(world, neg);
  return { ok: true, text, neg };
}

export function describePackage(world: GameWorld, pkg: DealPackage): string {
  const parts = [`${fmt(pkg.fee)}${pkg.instalments > 1 ? ` over ${pkg.instalments} years` : ""}`];
  if (pkg.addOn?.amount) parts.push(`${fmt(pkg.addOn.amount)} add-on (${pkg.addOn.condition === "apps" ? `${NEGOTIATION_TUNING.addOnApps} appearances` : "league title"})`);
  if (pkg.sellOn) parts.push(`${Math.round(pkg.sellOn * 100)}% sell-on`);
  if (pkg.exchangeId) parts.push(`${world.players[pkg.exchangeId]?.name ?? "a player"} in part-exchange`);
  return `You offer ${parts.join(", ")}.`;
}

/** The user ends talks. */
export function walkAway(world: GameWorld, negId: string): BidResult {
  const neg = find(world, negId);
  if (!neg || (neg.stage !== "fee" && neg.stage !== "terms")) return { ok: false, text: "These talks are over." };
  neg.stage = "off";
  line(world, neg, "you", "You walk away.");
  return { ok: true, text: "Talks ended.", neg };
}

// ---------------------------------------------------------------------------
// Personal terms
// ---------------------------------------------------------------------------

/** What the player expects to earn at the buyer (before his agent's opening markup). */
export function expectedWage(world: GameWorld, neg: Pick<Negotiation, "playerId" | "buyerId">): number {
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  const current = p.clubId ? world.clubs[p.clubId] : null;
  return wageDemand(p, buyer, world.meta.date, current);
}

function startTerms(world: GameWorld, neg: Negotiation): void {
  const t = NEGOTIATION_TUNING;
  const expect = expectedWage(world, neg);
  const mk = t.wageMarkup[0] + u(neg.seed, "wage") * (t.wageMarkup[1] - t.wageMarkup[0]);
  const fl = t.wageFloor[0] + u(neg.seed, "wfloor") * (t.wageFloor[1] - t.wageFloor[0]);
  neg.wageAsk = roundWage(expect * mk);
  neg.wageFloor = roundWage(expect * fl);
  neg.termsAnger = 0;
  const p = world.players[neg.playerId];
  const years = suggestedTerms(world, neg).years;
  line(world, neg, "player", `${p.name}'s agent asks for ${fmtWage(neg.wageAsk)} on a ${years}-year deal.`);
}

/** Starting point for the user's terms form. */
export function suggestedTerms(world: GameWorld, neg: Negotiation): PersonalTerms {
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  const years = contractYears(ageOn(p.birthDate, world.meta.date));
  return {
    wage: neg.wageAsk ?? expectedWage(world, neg),
    years,
    signingFee: 0,
    releaseClause: clauseRequired(buyer) ? defaultClause(p, buyer) : null,
    promise: "none",
  };
}

/** What a set of terms is worth to the player, as a weekly wage. */
export function termsValue(world: GameWorld, neg: Negotiation, terms: PersonalTerms): number {
  const t = NEGOTIATION_TUNING;
  const p = world.players[neg.playerId];
  const age = ageOn(p.birthDate, world.meta.date);
  const years = Math.max(1, Math.min(5, Math.round(terms.years)));
  let worth = terms.wage + terms.signingFee / (52 * years);
  worth += terms.wage * t.promiseValue[terms.promise] * (0.5 + p.personality.ambition / 20);
  if (terms.releaseClause && terms.releaseClause <= p.value * t.clauseExit) worth += terms.wage * t.clauseValue;
  // Older players want security; everyone else takes the usual length.
  const wanted = contractYears(age);
  if (age >= 30) worth += terms.wage * 0.04 * Math.max(0, years - wanted);
  else worth -= terms.wage * 0.02 * Math.max(0, wanted - 1 - years);
  return Math.round(worth);
}

/** The user offers personal terms. The player accepts, counters or ends talks. */
export function offerTerms(world: GameWorld, negId: string, input: PersonalTerms): BidResult {
  const t = NEGOTIATION_TUNING;
  const neg = find(world, negId);
  if (!neg || neg.stage !== "terms") return { ok: false, text: "These talks are over." };
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  const terms: PersonalTerms = {
    wage: roundWage(Math.max(0, input.wage)),
    years: Math.max(1, Math.min(5, Math.round(input.years))),
    signingFee: roundMoney(Math.max(0, input.signingFee)),
    releaseClause: input.releaseClause ? roundMoney(input.releaseClause) : null,
    promise: input.promise,
  };
  if (clauseRequired(buyer) && !terms.releaseClause) return { ok: false, text: "Every contract in Spain needs a release clause.", neg };
  // The squad rules: no terms until there is a place for him on the league list.
  if (neg.kind !== "renewal" && buyer.id === world.meta.userClubId) {
    const limit = squadLimitBlock(world, buyer, p);
    if (limit) {
      noticeSquadLimit(world, p, limit);
      return { ok: false, text: limit.text, neg };
    }
  }
  // Board checks.
  const bill = weeklyWageBill(world, buyer.id) - (neg.kind === "renewal" ? p.contract.wage : 0);
  if (bill + terms.wage > buyer.finances.wageBudget * 1.02) return { ok: false, text: "The board won't let the wage bill go over budget.", neg };
  const cant = neg.agreed ? affordable(world, buyer, neg.agreed, terms.signingFee) : terms.signingFee > buyer.finances.transferBudget ? "The signing-on fee is above your transfer budget." : null;
  if (cant) return { ok: false, text: cant, neg };
  if (neg.kind !== "renewal" && neg.sellerId && !windowOpen(world.meta.date, buyer.country)) return endTerms(world, neg, "The window has closed.");
  if (neg.kind === "transfer" && p.clubId !== neg.sellerId) return endTerms(world, neg, `${p.name} has moved on.`);

  line(world, neg, "you", `You offer ${fmtWage(terms.wage)} for ${terms.years} year${terms.years > 1 ? "s" : ""}${terms.signingFee ? `, ${fmt(terms.signingFee)} to sign` : ""}${terms.releaseClause ? `, a ${fmt(terms.releaseClause)} release clause` : ""}${terms.promise !== "none" ? `, promising ${terms.promise === "starter" ? "a starting place" : "regular football"}` : ""}.`);
  const worth = termsValue(world, neg, terms);
  const ask = neg.wageAsk!;
  const floor = neg.wageFloor!;
  if (worth >= ask || (worth >= floor && (ask - worth) / Math.max(1, ask - floor) <= t.closeEnough)) return sign(world, neg, terms);
  const before = termsAngerOf(neg);
  const prior = neg.bestTerms ?? 0;
  neg.bestTerms = Math.max(prior, worth);
  const ta = t.termsAnger;
  neg.termsAnger = Math.min(100, before + angerFrom(worth, prior, floor, ask, { ...t.anger, below: ta.below, perShort: ta.perShort, lowball: ta.lowball }));
  if (worth >= floor) {
    if (before >= t.anger.takeIt) return sign(world, neg, terms);
    const c = t.concession[0] + u(neg.seed, "wconcede", neg.log.length) * (t.concession[1] - t.concession[0]);
    neg.wageAsk = Math.max(floor, roundWage(ask - (ask - worth) * c));
    neg.termsAnger = Math.min(99, neg.termsAnger + ta.counter);
    line(world, neg, "player", `His agent comes down to ${fmtWage(neg.wageAsk)}.`);
    return { ok: false, text: `He'd sign for ${fmtWage(neg.wageAsk)}.`, neg };
  }
  if (neg.termsAnger >= 100) {
    neg.stage = "off";
    neg.coolUntil = addDays(world.meta.date, t.cooldownDays);
    const text = neg.kind === "renewal" ? `${p.name} won't discuss a new contract for now.` : `${p.name} turns the move down.`;
    line(world, neg, "player", text);
    return { ok: false, text, neg };
  }
  line(world, neg, "player", `Not enough. His agent still wants ${fmtWage(ask)}.`);
  return { ok: false, text: `He wants ${fmtWage(ask)}.`, neg };
}

function endTerms(world: GameWorld, neg: Negotiation, text: string): BidResult {
  return end(world, neg, text);
}

/** Terms agreed: the move (or the new contract) goes through. */
function sign(world: GameWorld, neg: Negotiation, terms: PersonalTerms): BidResult {
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  if (neg.kind === "renewal") {
    p.contract = { wage: terms.wage, expires: seasonEndYear(world) + terms.years, releaseClause: terms.releaseClause ?? undefined };
    p.morale = Math.min(100, p.morale + 5);
    if (p.transferStatus === "unsettled") p.transferStatus = "none";
    setPromise(world, p, buyer, terms.promise);
    if (terms.signingFee) bookTransfer(world, buyer.id, null, terms.signingFee);
    neg.stage = "done";
    const text = `${p.name} signs a new contract until ${p.contract.expires}.`;
    line(world, neg, "player", text);
    return { ok: true, text, neg };
  }
  const pkg = neg.agreed ?? { fee: 0, instalments: 1 };
  const record = completeDeal(world, p, buyer, pkg, terms);
  neg.stage = "done";
  neg.grade = record.grade;
  const text = `${p.name} signs for ${buyer.shortName}.`;
  line(world, neg, "player", text);
  return { ok: true, text, neg };
}

function setPromise(world: GameWorld, p: Player, club: Club, promise: Promise): void {
  p.promise = promise === "none" ? null : { role: promise, clubId: club.id, season: world.meta.season, from: world.meta.date };
}

/**
 * Complete a negotiated move: the cash due now, later instalments and add-ons as payments,
 * the part-exchange, the sell-on clause, the signing-on fee and the contract's clause and promise.
 */
export function completeDeal(world: GameWorld, p: Player, buyer: Club, pkg: DealPackage, terms: PersonalTerms): TransferRecord {
  const t = NEGOTIATION_TUNING;
  const seller = p.clubId ? world.clubs[p.clubId] : null;
  const n = Math.max(1, Math.min(t.maxInstalments, pkg.instalments || 1));
  const exchange = pkg.exchangeId && seller ? world.players[pkg.exchangeId] : null;
  const exValue = exchange && seller ? exchangeValue(world, exchange, seller).value : 0;
  const cash = Math.round(pkg.fee / n);
  // The part-exchange goes first, so the seller's squad has room.
  if (exchange && seller) {
    const age = ageOn(exchange.birthDate, world.meta.date);
    completeTransfer(world, exchange, seller, exValue, wageDemand(exchange, seller, world.meta.date, buyer), contractYears(age), "transfer", { cash: 0 });
  }
  const record = completeTransfer(world, p, buyer, pkg.fee + exValue, terms.wage, terms.years, p.clubId ? "transfer" : "free", { cash });
  p.contract.releaseClause = terms.releaseClause ?? undefined;
  if (terms.signingFee) bookTransfer(world, buyer.id, null, terms.signingFee);
  if (seller) {
    for (let k = 1; k < n; k++) {
      addPayment(world, { from: buyer.id, to: seller.id, playerId: p.id, amount: Math.round(pkg.fee / n), due: addDays(world.meta.date, 365 * k), kind: "instalment" });
    }
    if (pkg.addOn?.amount) {
      addPayment(world, {
        from: buyer.id, to: seller.id, playerId: p.id, amount: pkg.addOn.amount, kind: "addOn",
        condition: pkg.addOn.condition, due: `${p.contract.expires}-06-30`, since: world.meta.season,
      });
    }
    if (pkg.sellOn) p.sellOn = { clubId: seller.id, share: pkg.sellOn };
  }
  setPromise(world, p, buyer, terms.promise);
  record.terms = { instalments: n, addOn: pkg.addOn?.amount ?? 0, sellOn: pkg.sellOn ?? 0, exchangeId: exchange?.id };
  return record;
}

// ---------------------------------------------------------------------------
// Payments: instalments and add-ons
// ---------------------------------------------------------------------------

export interface Payment {
  id: string;
  from: string;
  to: string;
  playerId: string;
  amount: number;
  /** instalment: paid on `due` · addOn: paid when the condition is met, void after `due`. */
  kind: "instalment" | "addOn";
  due: string;
  condition?: "apps" | "title";
  /** Season the add-on started counting from. */
  since?: string;
}

function addPayment(world: GameWorld, x: Omit<Payment, "id">): void {
  (world.payments ??= []).push({ id: newId(world, "pay"), ...x });
}

/** Pay what is due today: instalments on their date, add-ons once earned. */
export function settlePayments(world: GameWorld, date = world.meta.date): void {
  const list = world.payments;
  if (!list?.length) return;
  const keepList: Payment[] = [];
  for (const x of list) {
    if (!world.clubs[x.from] || !world.clubs[x.to]) continue;
    if (x.kind === "instalment") {
      if (x.due <= date) bookTransfer(world, x.from, x.to, x.amount);
      else keepList.push(x);
      continue;
    }
    const p = world.players[x.playerId];
    if (!p || x.due < date) continue; // expired
    if (addOnEarned(world, p, x)) {
      bookTransfer(world, x.from, x.to, x.amount);
      if (x.from === world.meta.userClubId || x.to === world.meta.userClubId) {
        pushNews(world, {
          date, category: "transfers",
          headline: `${p.name} add-on paid`,
          body: `${world.clubs[x.from].shortName} pay ${world.clubs[x.to].shortName} ${fmt(x.amount)}: ${x.condition === "apps" ? `${p.name} has made ${NEGOTIATION_TUNING.addOnApps} appearances` : "the league title is won"}.`,
          clubIds: [x.from, x.to], playerIds: [p.id], importance: 2,
        });
      }
      continue;
    }
    // An appearance add-on dies when he leaves.
    if (x.condition === "apps" && p.clubId !== x.from && p.loanFrom !== x.from) continue;
    keepList.push(x);
  }
  world.payments = keepList;
}

function addOnEarned(world: GameWorld, p: Player, x: Payment): boolean {
  if (x.condition === "apps") {
    const apps = p.stats.filter((s) => s.clubId === x.from && s.season >= (x.since ?? "")).reduce((n, s) => n + s.apps, 0);
    return apps >= NEGOTIATION_TUNING.addOnApps;
  }
  const club = world.clubs[x.from];
  return world.history.some((h) => h.season >= (x.since ?? "") && h.champions[club.leagueId] === club.id && p.clubId === club.id);
}

// ---------------------------------------------------------------------------
// Countering a computer club's bid for one of the user's players
// ---------------------------------------------------------------------------

/** A buyer's most for a player: above its first bid, within its budget. */
export function buyerLimit(firstBid: number, valuation: number, buyer: Club, seed: number, key = false): number {
  const t = NEGOTIATION_TUNING;
  const [lo, hi] = key ? t.keyHeadroom : t.buyerHeadroom;
  const h = lo + u(seed, "limit") * (hi - lo);
  return roundMoney(Math.max(firstBid, Math.min(buyer.finances.transferBudget, valuation * h)));
}

/**
 * The scout's read of the most a bidding club would pay: a range around its hidden limit,
 * narrower for clubs in leagues he knows. Never below what it already offers.
 */
export function bidEstimate(world: GameWorld, offer: TransferOffer): { low: number; high: number; budget: boolean } {
  const t = NEGOTIATION_TUNING;
  const me = world.clubs[world.meta.userClubId];
  const buyer = world.clubs[offer.buyerId];
  const w = buyer.leagueId === me.leagueId ? t.scoutWidth.league
    : buyer.leagueId.slice(0, 3) === me.leagueId.slice(0, 3) ? t.scoutWidth.country
    : t.scoutWidth.other;
  const limit = offer.maxFee ?? offer.fee;
  const off = (u(world.meta.seed, "bidscout", offer.id) - 0.5) * w;
  const low = Math.max(offer.fee, roundMoney(limit * (1 - w + off)));
  // The scout can tell when it's the buyer's budget, not its view of him, that sets the limit.
  const budget = limit >= buyer.finances.transferBudget * 0.98 && limit > offer.fee;
  return { low, high: Math.max(low, roundMoney(limit * (1 + w + off))), budget };
}

/**
 * How tense talks over a bid are: each counter uses up the buyer's patience, more when the
 * last one was far above what it will pay. At breaking point one more too-high counter ends it.
 */
export function bidTension(offer: TransferOffer): Tension {
  const t = NEGOTIATION_TUNING;
  const rounds = offer.rounds ?? 0;
  const limit = offer.maxFee ?? offer.fee;
  const over = offer.lastAsk ? Math.min(1, Math.max(0, (offer.lastAsk / limit - 1) / (t.counterTooFar - 1))) : 0;
  const level = Math.round(Math.min(100, (rounds / t.counterRounds) * 80 + 20 * over));
  if (rounds >= t.counterRounds) return { level, label: "Breaking point", hint: "They won't take another counter above their limit. Accept, or name a price they can meet." };
  if (level >= 45) return { level, label: "Tense", hint: "That ask was well above what they want to pay. Another like it and they may walk away." };
  if (rounds > 0) return { level, label: "Businesslike", hint: "Normal haggling. They have moved and may move again." };
  return { level, label: "Calm", hint: "Their first offer. Counter once or twice to push the price up; asking far too much ends talks." };
}

/** The user names a price for a computer club's bid. It meets it, comes part of the way or walks away. */
export function counterOffer(world: GameWorld, offerId: string, fee: number): { ok: boolean; text: string } {
  const t = NEGOTIATION_TUNING;
  const offer = world.offers?.find((o) => o.id === offerId);
  if (!offer || offer.status !== "pending" || offer.loan) return { ok: false, text: "The offer is no longer available." };
  const buyer = world.clubs[offer.buyerId];
  const p = world.players[offer.playerId];
  const want = roundMoney(fee);
  const limit = offer.maxFee ?? offer.fee;
  if (want <= offer.fee) return { ok: false, text: `They already offer ${fmt(offer.fee)}: accept it instead.` };
  offer.rounds = (offer.rounds ?? 0) + 1;
  offer.lastAsk = want;
  const said = (by: "them" | "you", amount: number, text: string) => (offer.history ??= []).push({ date: world.meta.date, by, fee: amount, text });
  said("you", want, "You ask for");
  if (want <= limit) {
    said("them", want, "Agree to your price");
    offer.fee = want;
    offer.reason = `${buyer.shortName} agree to ${fmt(want)}.`;
    offer.expires = addDays(world.meta.date, 2);
    return { ok: true, text: `${buyer.shortName} agree to pay ${fmt(want)} for ${p.name}. Accept to complete the sale.` };
  }
  if (want > limit * t.counterTooFar || offer.rounds > t.counterRounds) {
    offer.status = "withdrawn";
    offer.reason = `${buyer.shortName} walk away.`;
    said("them", offer.fee, "Walk away");
    return { ok: false, text: `${buyer.shortName} won't go that high and walk away.` };
  }
  offer.fee = roundMoney(offer.fee + (limit - offer.fee) * 0.6);
  said("them", offer.fee, "Improve their bid");
  offer.expires = addDays(world.meta.date, 2);
  offer.reason = `${buyer.shortName} improve their offer to ${fmt(offer.fee)}.`;
  return { ok: false, text: offer.reason };
}

// ---------------------------------------------------------------------------
// Each day: windows closing, rivals, payments
// ---------------------------------------------------------------------------

/** Daily upkeep of the user's talks: close them with the window, bring in rival clubs, let rivals strike. */
export function talksDay(world: GameWorld, date = world.meta.date): void {
  settlePayments(world, date);
  const t = NEGOTIATION_TUNING;
  for (const neg of world.negotiations ?? []) {
    if (neg.stage !== "fee" && neg.stage !== "terms") continue;
    const p = world.players[neg.playerId];
    calm(world, neg, date);
    if (neg.kind === "renewal") {
      if (p.clubId !== neg.buyerId) neg.stage = "off";
      continue;
    }
    if (neg.kind === "loan") {
      if (!windowOpen(date, world.clubs[neg.buyerId]?.country) || p.clubId !== neg.sellerId) {
        neg.stage = "off";
        line(world, neg, "news", p.clubId !== neg.sellerId ? `${p.name} has moved on.` : "The window has closed.");
      }
      continue;
    }
    if (neg.kind === "transfer" && (!windowOpen(date, world.clubs[neg.buyerId]?.country) || p.clubId !== neg.sellerId)) {
      neg.stage = "off";
      line(world, neg, "news", p.clubId !== neg.sellerId ? `${p.name} has moved on.` : "The window has closed.");
      continue;
    }
    if (neg.kind === "free" && p.clubId) {
      neg.stage = "off";
      line(world, neg, "news", `${p.name} has signed elsewhere.`);
      continue;
    }
    if (neg.rival) {
      if (neg.rival.until <= date) hijack(world, neg);
      continue;
    }
    if (p.value < t.rivalMinValue || daysBetween(neg.opened, date) < 1) continue;
    if (u(neg.seed, "rival", date) >= t.rivalChance) continue;
    const rival = findRival(world, p, neg);
    if (!rival) continue;
    neg.rival = { clubId: rival.id, until: addDays(date, t.rivalDays) };
    neg.ask = roundMoney(neg.ask * (1 + t.rivalRise));
    neg.floor = roundMoney(Math.min(neg.ask, neg.floor * (1 + t.rivalRise / 2)));
    if (neg.wageAsk) {
      neg.wageAsk = roundWage(neg.wageAsk * (1 + t.rivalRise / 2));
      neg.wageFloor = roundWage(Math.min(neg.wageAsk, neg.wageFloor! * (1 + t.rivalRise / 2)));
    }
    const text = `${rival.shortName} have joined the race for ${p.name}. Close the deal by ${neg.rival.until} or lose him.`;
    line(world, neg, "news", text);
    pushNews(world, { date, category: "transfers", headline: `${rival.shortName} rival you for ${p.name}`, body: text, clubIds: [rival.id, neg.buyerId], playerIds: [p.id], importance: 3 });
  }
}

/** Each day without a bid the other side calms down a little (not while a rival is in the race). */
function calm(world: GameWorld, neg: Negotiation, date: string): void {
  const t = NEGOTIATION_TUNING;
  if (neg.rival) return;
  const fee = neg.stage === "fee";
  const anger = fee ? feeAnger(neg) : termsAngerOf(neg);
  if (anger <= 0) return;
  const lastBid = [...neg.log].reverse().find((l) => l.who === "you")?.date ?? neg.opened;
  const since = neg.calmedOn && neg.calmedOn > lastBid ? neg.calmedOn : lastBid;
  const days = daysBetween(since, date);
  if (days < 1) return;
  const next = Math.max(0, anger - t.anger.calmPerDay * days);
  if (fee) neg.anger = next;
  else neg.termsAnger = next;
  neg.calmedOn = date;
  if (anger >= 45 && next < 45) {
    const p = world.players[neg.playerId];
    line(world, neg, fee ? "club" : "player", fee ? `${world.clubs[neg.sellerId!]?.shortName ?? "The club"} have calmed down and are ready to listen.` : `${p.name}'s agent has cooled off.`);
  }
}

function findRival(world: GameWorld, p: Player, neg: Negotiation): Club | null {
  const me = world.clubs[neg.buyerId];
  const seller = neg.sellerId ? world.clubs[neg.sellerId] : null;
  const price = neg.kind === "free" ? 0 : neg.floor;
  const wage = expectedWage(world, neg);
  let best: Club | null = null;
  for (const club of Object.values(world.clubs)) {
    if (club.id === me.id || club.id === neg.sellerId || isExternalClub(world, club.id)) continue;
    if (pull(club) < pull(me) - 3 || club.finances.transferBudget < price) continue;
    if (wage > club.finances.wageBudget * 0.12) continue;
    if (refusesToJoin(p, club, seller, world.meta.date) || signingBlock(world, club, p)) continue;
    if (!best || pull(club) > pull(best)) best = club;
  }
  return best;
}

/** The rival's deadline passed: it signs the player. */
function hijack(world: GameWorld, neg: Negotiation): void {
  const p = world.players[neg.playerId];
  const rival = world.clubs[neg.rival!.clubId];
  neg.stage = "off";
  if (neg.kind === "transfer" && !windowOpen(world.meta.date, rival.country)) return;
  const fee = neg.kind === "free" ? 0 : Math.max(neg.floor, neg.valuation);
  if (fee > rival.finances.transferBudget) {
    line(world, neg, "news", `${rival.shortName} pull out. Talks can start again.`);
    neg.rival = null;
    neg.stage = neg.agreed || neg.kind === "free" ? "terms" : "fee";
    return;
  }
  const seller = p.clubId ? world.clubs[p.clubId] : null;
  completeTransfer(world, p, rival, fee, wageDemand(p, rival, world.meta.date, seller), contractYears(ageOn(p.birthDate, world.meta.date)));
  line(world, neg, "news", `${p.name} joins ${rival.shortName} instead.`);
}

// ---------------------------------------------------------------------------
// Loan talks
// ---------------------------------------------------------------------------

const pct = (share: number) => `${Math.round(share * 100)}%`;
/** Shares go in steps of 5%. */
const step = (share: number) => Math.max(0, Math.min(1, Math.round(share * 20) / 20));

export interface LoanOffer {
  /** Share of his wage the user pays, 0 to 1. */
  share: number;
  /** An option or obligation to buy him when the loan ends (loan-listed players only). */
  buy?: { fee: number; obligation: boolean } | null;
}

/** Open loan talks with the player's club: what it wants paid, and for a loan-listed player, what it would sell him for. */
export function openLoanTalks(world: GameWorld, playerId: string): { neg?: Negotiation; error?: string } {
  const t = NEGOTIATION_TUNING;
  const p = world.players[playerId];
  const user = world.meta.userClubId;
  const buyer = world.clubs[user];
  if (!p || p.retired) return { error: "He has left the game." };
  const open = activeTalks(world, playerId, true);
  if (open) return { neg: open };
  const last = lastTalks(world, playerId, true);
  if (last?.coolUntil && last.coolUntil > world.meta.date) return { error: `${world.clubs[last.sellerId!].shortName} won't talk about a loan again until ${last.coolUntil}.` };
  if (!windowOpen(world.meta.date, world.clubs[world.meta.userClubId]?.country)) return { error: "Loans can only be agreed while a transfer window is open." };
  if (buyer.transferBanUntil && buyer.transferBanUntil > world.meta.date) return { error: `You are under a transfer ban until ${buyer.transferBanUntil}.` };
  const terms = loanTerms(world, p.id, user);
  if (terms.blocked) return { error: terms.blocked };
  if (terms.refuses) return { error: terms.refuses };
  const loansIn = loansInCount(world, user);
  if (loansIn >= LOAN_TUNING.maxLoansIn && countsTowardLoans({ ...p, loanFrom: p.clubId }, world.meta.date)) return { error: `You already have ${loansIn} players over ${LOAN_TUNING.loanCapExemptAge} on loan, the most allowed.` };

  const owner = world.clubs[p.clubId!];
  const listed = p.transferStatus === "loanListed";
  const key = `${p.id}|${user}|${windowKey(world.meta.date)}`;
  const deadline = lastDaysOfWindow(world.meta.date);
  let floor = terms.minShare + (u(world.meta.seed, "loanShare", key) - 0.5) * 2 * t.loan.shareSpread;
  if (owner.finances.balance < 0) floor += t.loan.brokeShare;
  if (deadline && listed) floor -= t.loan.deadlineShare;
  const shareFloor = step(Math.max(0.25, floor));
  const markup = t.loan.shareMarkup[0] + u(world.meta.seed, "loanAsk", key) * (t.loan.shareMarkup[1] - t.loan.shareMarkup[0]);
  const shareAsk = Math.max(shareFloor, Math.min(1, Math.ceil((shareFloor + markup) * 20) / 20));

  const seed = hashSeed(world.meta.seed, p.id, world.meta.date, "loanTalks");
  const neg: Negotiation = {
    id: newId(world, "n"), playerId, buyerId: user, sellerId: owner.id, kind: "loan", stage: "fee",
    opened: world.meta.date, seed, valuation: 0, floor: 0, ask: 0, anger: 0, log: [],
    temper: (listed ? t.anger.keen : 1) * (deadline ? t.anger.deadline : 1),
    loan: { shareAsk, shareFloor, buyBlocked: listed ? null : "An option or obligation to buy is only for players on the loan list." },
  };
  let text = `${owner.shortName} would lend ${p.name} until the end of the season if you pay ${pct(shareAsk)} of his wages.`;
  if (listed) {
    const squad = Object.values(world.players).filter((q) => q.clubId === owner.id && !q.retired);
    const pos = sellerPosition(world, p, buyer, squad);
    if (pos.blocked) neg.loan!.buyBlocked = pos.blocked;
    else {
      neg.valuation = pos.valuation;
      neg.floor = pos.floor;
      neg.ask = pos.ask;
      text += ` To buy him when it ends: ${fmt(pos.ask)} as an obligation, ${fmt(roundMoney(pos.ask * t.loan.optionPremium))} as an option.`;
    }
  }
  line(world, neg, "club", text);
  return { neg: keep(world, neg) };
}

/** The scout's read of the lowest wage share the lender takes. */
export function loanShareEstimate(world: GameWorld, neg: Negotiation): { low: number; high: number } {
  const w = NEGOTIATION_TUNING.loan.scoutShare;
  const off = (u(world.meta.seed, "loanScout", neg.playerId, neg.buyerId, windowKey(neg.opened)) - 0.5) * w;
  const floor = neg.loan?.shareFloor ?? 0.75;
  return { low: step(Math.max(0, floor - w + off)), high: step(Math.min(1, floor + w + off)) };
}

/** Is a bid good enough: at the ask, or over the walk-away price and close to the ask (or the other side is worn down)? */
function takes(value: number, ask: number, floor: number, worn: boolean): boolean {
  if (value >= ask) return true;
  return value >= floor && ((ask - value) / Math.max(1e-9, ask - floor) <= NEGOTIATION_TUNING.closeEnough || worn);
}

/** The user offers loan terms. The lender agrees, counters on the wage share and the buy fee, or loses patience. */
export function loanOffer(world: GameWorld, negId: string, input: LoanOffer): BidResult {
  const t = NEGOTIATION_TUNING;
  const neg = find(world, negId);
  if (!neg || neg.kind !== "loan" || neg.stage !== "fee" || !neg.loan) return { ok: false, text: "These talks are over." };
  const p = world.players[neg.playerId];
  const buyer = world.clubs[neg.buyerId];
  const owner = world.clubs[neg.sellerId!];
  if (p.clubId !== neg.sellerId) return end(world, neg, `${p.name} is no longer at ${owner.shortName}.`);
  if (!windowOpen(world.meta.date, buyer.country)) return end(world, neg, "The window has closed.");
  const share = step(input.share);
  const buy = input.buy && input.buy.fee > 0 ? { fee: roundMoney(input.buy.fee), obligation: input.buy.obligation } : null;
  if (buy && neg.loan.buyBlocked) return { ok: false, text: neg.loan.buyBlocked, neg };
  if (buy && buy.fee > buyer.finances.transferBudget) return { ok: false, text: "The board won't commit a fee above your transfer budget.", neg };
  if (weeklyWageBill(world, buyer.id) + Math.round(p.contract.wage * share) > buyer.finances.wageBudget * 1.02) {
    return { ok: false, text: "The board won't let the wage bill go over budget.", neg };
  }
  line(world, neg, "you", `You offer to pay ${pct(share)} of his wages${buy ? `, with ${buy.obligation ? "an obligation" : "an option"} to buy him for ${fmt(buy.fee)}` : ""}.`);

  const l = neg.loan;
  const before = feeAnger(neg);
  const worn = before >= t.anger.takeIt;
  const opts = { ...t.anger, lowball: t.lowball };
  // The wage share.
  const priorShare = l.bestShare ?? 0;
  l.bestShare = Math.max(priorShare, share);
  let add = angerFrom(share, priorShare, l.shareFloor, l.shareAsk, opts);
  const shareOk = takes(share, l.shareAsk, l.shareFloor, worn);
  // The buy clause, counted as an obligation's fee (an option is worth less to the lender).
  const premium = buy && !buy.obligation ? t.loan.optionPremium : 1;
  const basis = buy ? buy.fee / premium : 0;
  const floor = buy ? currentFloor(world, neg) : 0;
  let buyOk = true;
  if (buy) {
    const prior = neg.best ?? 0;
    neg.best = Math.max(prior, basis);
    add = Math.max(add, angerFrom(basis, prior, floor, neg.ask, opts));
    buyOk = takes(basis, neg.ask, floor, worn);
  }
  neg.anger = Math.min(100, before + (neg.temper ?? 1) * add);

  if (shareOk && buyOk) {
    // Squad limits or the player's mind may have changed while talking.
    const now = loanTerms(world, p.id, buyer.id);
    if (now.blocked) return end(world, neg, now.blocked);
    if (now.refuses) return end(world, neg, now.refuses);
    const loansIn = loansInCount(world, buyer.id);
    if (loansIn >= LOAN_TUNING.maxLoansIn && countsTowardLoans({ ...p, loanFrom: p.clubId }, world.meta.date)) return { ok: false, text: `You already have ${loansIn} players over ${LOAN_TUNING.loanCapExemptAge} on loan, the most allowed.`, neg };
    startLoan(world, p, buyer, share);
    if (buy && p.loan) p.loan.buy = buy;
    neg.stage = "done";
    const text = `${owner.shortName} agree. ${p.name} joins on loan until the end of the season${buy ? (buy.obligation ? `, then for ${fmt(buy.fee)}` : ` with an option to buy for ${fmt(buy.fee)}`) : ""}.`;
    line(world, neg, "club", text);
    return { ok: true, text, neg };
  }
  if (neg.anger >= 100) return collapse(world, neg, `${owner.shortName} have had enough and end talks.`);

  // Counter: each part they don't take moves towards the offer; a part they take stays agreed.
  const insulting = share < l.shareFloor * t.lowball || (buy != null && basis < floor * t.lowball);
  const c = t.concession[0] + u(neg.seed, "concede", neg.log.length) * (t.concession[1] - t.concession[0]);
  if (shareOk) l.shareAsk = Math.max(l.shareFloor, share);
  else if (!insulting) l.shareAsk = Math.max(l.shareFloor, Math.ceil((l.shareAsk - (l.shareAsk - share) * (share >= l.shareFloor ? c : t.concessionBelow)) * 20) / 20);
  if (buy) {
    if (buyOk) neg.ask = Math.max(floor, roundMoney(basis));
    else if (!insulting) neg.ask = Math.max(floor, roundMoney(neg.ask - (neg.ask - basis) * (basis >= floor ? c : t.concessionBelow)));
  }
  const want = `you to pay ${pct(l.shareAsk)} of his wages${buy ? ` and ${fmt(roundMoney(neg.ask * premium))} for ${buy.obligation ? "the obligation" : "the option"}` : ""}`;
  return counter(world, neg, insulting ? `${owner.shortName} call the offer insulting. They still want ${want}.` : `${owner.shortName} want ${want}.`);
}
