/**
 * Phase 9: the transfer market's rules and the user's actions in it.
 *
 * Windows: the summer window runs from the end of the season to 31 August, the winter
 * window through January. Fees can only be agreed while a window is open; free agents
 * can be signed at any time, as in real football.
 */
import { bookSale } from "../fairplay-books";
import { settleSigning } from "../settling";
import { postNews } from "../news";
import { seasonStartYear } from "../calendar";
import { bookTransfer, weeklyWageBill } from "../finance";
import { ageOn, overall } from "../ratings";
import { retireAge } from "../development";
import { leaguePrice, roundMoney } from "../value";
import type { Club, NewsItem, Player } from "../types";
import type { GameWorld } from "../world";
import { newId } from "../world";
import { signingBlock, solidarityPayment } from "../registration";
import { isFirstTeam, marketContext, sellerTerms } from "./policy";
import { stance } from "./negotiation";
import { askingPrice, contractYears, refusesToJoin, roundWage, wageDemand } from "./pricing";
import { gradeDeal, sellerGrade } from "./grade";
import { isLastCover } from "../depth";
import { fansTransfer } from "../fans";
import { pressTransfer } from "../press";

export interface TransferOffer {
  id: string;
  playerId: string;
  /** Buying club. */
  buyerId: string;
  /** Selling club, or null for a free agent. */
  sellerId: string | null;
  fee: number;
  wage: number;
  years: number;
  /** pending: waiting for the user's answer (bids for the user's players). */
  status: "pending" | "accepted" | "countered" | "rejected" | "refused" | "expired" | "completed" | "withdrawn";
  /** The fee the selling club would accept, when it countered. */
  counterFee?: number;
  /** The wage the player asked for, when they turned the terms down. */
  wageAsked?: number;
  reason?: string;
  date: string;
  expires?: string;
  /** A loan rather than a transfer: the share of the wage the borrowing club pays. */
  loan?: { wageShare: number };
  /** Hidden: the most a computer club will pay when the user counters, and counters so far (negotiation.ts). */
  maxFee?: number;
  rounds?: number;
  /** The user's last counter, for the tension of the talks. */
  lastAsk?: number;
  /** Talks over a bid for the user's player, oldest first: their bids and the user's asks. */
  history?: { date: string; by: "them" | "you"; fee: number; text: string }[];
}

export interface TransferRecord {
  date: string;
  season: string;
  playerId: string;
  fromClubId: string | null;
  toClubId: string | null;
  fee: number;
  wage: number;
  /** transfer: fee paid · free: free agent signed · release: contract ended or cancelled · abroad: arrived from outside the five leagues · loan: season-long loan (wage = the borrower's share) */
  kind: "transfer" | "free" | "release" | "abroad" | "loan";
  /** The player's overall and age when he moved, for grading later deals against (grade.ts). */
  ovr?: number;
  age?: number;
  /** How good value the fee was, A+ to F (grade.ts). */
  grade?: string;
  /** For the user's sales: the grade from the selling side (grade.ts sellerGrade). */
  sellGrade?: string;
  /** A negotiated deal's structure (negotiation.ts). */
  terms?: { instalments: number; addOn: number; sellOn: number; exchangeId?: string };
}

export const MARKET_TUNING = {
  /** A bid within this share of the asking price gets a counter-offer instead of a no. */
  counterFrom: 0.7,
  /** Pending bids for the user's players expire after this many days. */
  offerDays: 4,
  /** Releasing a player costs this share of the wages left on their contract. */
  severanceShare: 0.5,
};

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

/** Is a transfer window open on this date? Summer: 1 June to 31 August; winter: January. */
export function windowOpen(date: string, country?: string): boolean {
  if (country && OWN_WINDOWS[country]) return ownWindow(date, country) !== null;
  const month = Number(date.slice(5, 7));
  return month === 1 || (month >= 6 && month <= 8);
}

/**
 * Countries whose windows follow their own season (month-day, first and last day). Norway's
 * season is the calendar year: its main window is the pre-season, January to March, and the
 * summer one runs mid-July to early September (2026: 14 July to 2 September; the January
 * opening is an estimate). A transfer needs the buying club's window open; anyone may sell.
 */
export const OWN_WINDOWS: Record<string, { main: [string, string]; mid: [string, string] }> = {
  NOR: { main: ["01-07", "03-31"], mid: ["07-14", "09-02"] },
};

/** Which of a country's own windows is open on this date: "main", "mid" or none. */
export function ownWindow(date: string, country: string): "main" | "mid" | null {
  const w = OWN_WINDOWS[country];
  if (!w) return null;
  const md = date.slice(5);
  if (md >= w.main[0] && md <= w.main[1]) return "main";
  if (md >= w.mid[0] && md <= w.mid[1]) return "mid";
  return null;
}

/** Is any club's window open (the market runs that day)? */
export function anyWindowOpen(date: string): boolean {
  return windowOpen(date) || Object.keys(OWN_WINDOWS).some((c) => windowOpen(date, c));
}

/** Name of the window open on this date, or when the next one opens (for a club in `country`). */
export function windowStatus(date: string, country?: string): { open: boolean; label: string } {
  const month = Number(date.slice(5, 7));
  const year = Number(date.slice(0, 4));
  const own = country ? OWN_WINDOWS[country] : undefined;
  if (own) {
    const md = date.slice(5);
    const day = (m: string) => new Date(`2000-${m}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    if (md >= own.main[0] && md <= own.main[1]) return { open: true, label: `Pre-season window open until ${day(own.main[1])}` };
    if (md >= own.mid[0] && md <= own.mid[1]) return { open: true, label: `Summer window open until ${day(own.mid[1])}` };
    if (md < own.main[0]) return { open: false, label: `Window closed · reopens ${day(own.main[0])} ${year}` };
    if (md < own.mid[0]) return { open: false, label: `Window closed · reopens ${day(own.mid[0])} ${year}` };
    return { open: false, label: `Window closed · reopens ${day(own.main[0])} ${year + 1}` };
  }
  if (month === 1) return { open: true, label: "Winter window open until 31 January" };
  if (month >= 6 && month <= 8) return { open: true, label: "Summer window open until 31 August" };
  if (month >= 9) return { open: false, label: `Window closed · reopens 1 January ${year + 1}` };
  return { open: false, label: `Window closed · reopens 1 June ${year}` };
}

/** The calendar year the current season ends in. */
export function seasonEndYear(world: GameWorld): number {
  return seasonStartYear(world.meta.season) + 1;
}

function squadOfClub(world: GameWorld, clubId: string): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === clubId && !p.retired);
}

// ---------------------------------------------------------------------------
// Completing a move
// ---------------------------------------------------------------------------

export function completeTransfer(
  world: GameWorld,
  p: Player,
  buyer: Club,
  fee: number,
  wage: number,
  years: number,
  kind: TransferRecord["kind"] = p.clubId ? "transfer" : "free",
  /** cash: what is paid now when the fee is paid in instalments or partly in a player (default: all of it). */
  opts: { cash?: number } = {},
): TransferRecord {
  const from = p.clubId;
  const cash = opts.cash ?? fee;
  // FIFA solidarity: part of the fee goes to the academy that trained him (registration.ts).
  const solidarity = solidarityPayment(world, p, buyer, from, fee);
  if (cash > 0) bookTransfer(world, buyer.id, from, Math.max(0, cash - (solidarity?.amount ?? 0)));
  if (solidarity && cash > 0) bookTransfer(world, buyer.id, solidarity.clubId, solidarity.amount);
  // A former club's sell-on share comes out of the selling club's fee.
  if (p.sellOn && fee > 0 && from && p.sellOn.clubId !== from && world.clubs[p.sellOn.clubId]) {
    bookTransfer(world, from, p.sellOn.clubId, Math.round(fee * p.sellOn.share));
  }
  if (fee > 0 || kind === "free") p.sellOn = null;
  const age = ageOn(p.birthDate, world.meta.date);
  const record: TransferRecord = {
    date: world.meta.date, season: world.meta.season, playerId: p.id, fromClubId: from, toClubId: buyer.id, fee, wage, kind,
    ovr: overall(p), age,
  };
  if (kind === "transfer" || kind === "free") {
    const g = gradeDeal(world, p, fee, wage, buyer, { record: true });
    record.grade = g.grade;
    // The user selling: graded from his side too, the fee against what such a player usually costs.
    if (from && from === world.meta.userClubId && fee > 0) record.sellGrade = sellerGrade(g);
  }
  (world.transfers ??= []).push(record);
  // He has gone: any other bid for him is off.
  for (const o of world.offers ?? []) if (o.playerId === p.id && o.status === "pending") o.status = "withdrawn";
  if (world.transfers.length > 3000) world.transfers.splice(0, world.transfers.length - 3000);

  const squad = squadOfClub(world, buyer.id);
  bookSale(world, p, from, fee, years);
  // A move to a richer league raises the player's price, a move to a poorer one lowers it.
  const fromLeague = from ? world.clubs[from]?.leagueId : undefined;
  if (fromLeague && fromLeague !== buyer.leagueId) {
    p.value = roundMoney((p.value * leaguePrice(buyer.leagueId)) / leaguePrice(fromLeague));
  }
  fansTransfer(world, p, from, buyer);
  pressTransfer(world, p, from);
  p.clubId = buyer.id;
  p.joined = world.meta.date;
  // A new club: he has to fit its registration lists like any newcomer.
  delete p.startClubs;
  // A deal of N years runs to 30 June N seasons from now, counting the current season.
  p.contract = { wage, expires: seasonEndYear(world) + years - 1 };
  p.transferStatus = "none";
  p.statusReason = undefined;
  p.academy = false;
  p.captain = false;
  p.loanFrom = null;
  p.loan = null;
  settleSigning(world, p, buyer, `${seasonEndYear(world)}-06-30`);
  p.morale = Math.min(100, Math.max(p.morale, 70));
  const used = new Set(squad.map((q) => q.shirtNumber));
  p.shirtNumber = [...Array(98).keys()].map((n) => n + 1).find((n) => n >= 2 && !used.has(n)) ?? null;

  // Pending offers for this player are void now.
  for (const o of world.offers ?? []) if (o.playerId === p.id && o.status === "pending") o.status = "expired";
  // The user's line-up must not keep a player who left.
  if (from === world.meta.userClubId && world.userLineup) {
    world.userLineup = {
      starters: world.userLineup.starters.map((id) => (id === p.id ? "" : id)),
      bench: world.userLineup.bench.filter((id) => id !== p.id),
    };
  }
  transferNews(world, record);
  return record;
}

function transferNews(world: GameWorld, r: TransferRecord): void {
  const p = world.players[r.playerId];
  const to = r.toClubId ? world.clubs[r.toClubId] : null;
  const from = r.fromClubId ? world.clubs[r.fromClubId] : null;
  const user = world.meta.userClubId;
  const involvesUser = r.toClubId === user || r.fromClubId === user;
  const big = r.fee >= 30_000_000 || overall(p) >= 82;
  if (!to || (!involvesUser && !big)) return;
  if (r.kind === "loan") {
    pushNews(world, {
      date: world.meta.date,
      category: "transfers",
      headline: `${p.name} joins ${to.shortName} on loan${from ? ` from ${from.shortName}` : ""}`,
      body: `${p.name} (${ageOn(p.birthDate, world.meta.date)}, ${p.positions[0]}, rated ${overall(p)}) is on loan until the end of the season. ${to.shortName} pay ${Math.round((p.loan?.wageShare ?? 1) * 100)}% of his wages.`,
      clubIds: [to.id, ...(from ? [from.id] : [])],
      playerIds: [p.id],
      importance: involvesUser ? 3 : 1,
    });
    return;
  }
  const feeText = r.fee > 0 ? `€${(r.fee / 1e6).toFixed(r.fee >= 1e7 ? 0 : 1)}M` : "a free transfer";
  const headline =
    r.kind === "abroad"
      ? `${to.shortName} sign ${p.name} from abroad`
      : from
        ? `Done deal: ${p.name} joins ${to.shortName} from ${from.shortName}`
        : `${to.shortName} sign free agent ${p.name}`;
  pushNews(world, {
    date: world.meta.date,
    category: "transfers",
    headline,
    body: `${p.name} (${ageOn(p.birthDate, world.meta.date)}, ${p.positions[0]}, rated ${overall(p)}) moves for ${feeText} on ${Math.round(r.wage / 1000)}K a week until ${p.contract.expires}.${involvesUser && r.kind === "transfer" && (r.sellGrade ?? r.grade) ? ` Deal grade${r.sellGrade ? " for you" : ""}: ${r.sellGrade ?? r.grade}.` : ""}`,
    clubIds: [to.id, ...(from ? [from.id] : [])],
    playerIds: [p.id],
    importance: involvesUser ? 3 : r.fee >= 60_000_000 ? 3 : 2,
  });
}

// ---------------------------------------------------------------------------
// Loans
// ---------------------------------------------------------------------------

/** Loans run to the end of the current season (30 June). */
export function loanEndDate(world: GameWorld): string {
  return `${seasonEndYear(world)}-06-30`;
}

/** Send a player out on loan. His contract stays with his club; the borrower pays its share. */
export function startLoan(world: GameWorld, p: Player, borrower: Club, wageShare: number): TransferRecord {
  const parent = p.clubId!;
  const share = Math.max(0, Math.min(1, wageShare));
  const record: TransferRecord = {
    date: world.meta.date, season: world.meta.season, playerId: p.id, fromClubId: parent, toClubId: borrower.id,
    fee: 0, wage: Math.round(p.contract.wage * share), kind: "loan",
  };
  (world.transfers ??= []).push(record);
  const used = new Set(squadOfClub(world, borrower.id).map((q) => q.shirtNumber));
  p.loanFrom = parent;
  p.loan = { until: loanEndDate(world), wageShare: share };
  settleSigning(world, p, borrower, loanEndDate(world));
  p.clubId = borrower.id;
  p.transferStatus = "none";
  p.statusReason = undefined;
  p.captain = false;
  p.morale = Math.min(100, Math.max(p.morale, 65));
  p.shirtNumber = [...Array(98).keys()].map((n) => n + 1).find((n) => n >= 2 && !used.has(n)) ?? null;
  for (const o of world.offers ?? []) if (o.playerId === p.id && o.status === "pending") o.status = "expired";
  if (parent === world.meta.userClubId) dropFromUserLineup(world, p.id);
  transferNews(world, record);
  return record;
}

/**
 * Loans end: at the end of the season every loan player goes back to his club (or joins the
 * borrower, when it must or chose to buy him); `which` ends only some (a loan whose time is up,
 * a recall). Returns who came back.
 */
export function endLoans(world: GameWorld, which: (p: Player) => boolean = () => true, headline = "Loans end for the summer"): string[] {
  const back: string[] = [];
  const user = world.meta.userClubId;
  const userBack: string[] = [];
  const userReturned: string[] = [];
  for (const p of Object.values(world.players)) {
    if (!p.loanFrom || !which(p)) continue;
    const parent = p.loanFrom;
    // A loan with an obligation, or an option taken up, becomes a transfer.
    const buy = p.loan?.buy;
    const borrower = p.clubId ? world.clubs[p.clubId] : null;
    if (buy && borrower && !p.retired && (buy.obligation || buy.exercised)) {
      p.clubId = parent;
      p.loanFrom = null;
      p.loan = null;
      completeTransfer(world, p, borrower, buy.fee, Math.max(p.contract.wage, wageDemand(p, borrower, world.meta.date, world.clubs[parent])), contractYears(ageOn(p.birthDate, world.meta.date)));
      continue;
    }
    if (p.clubId === user) userReturned.push(p.id);
    if (parent === user) userBack.push(p.id);
    if (p.clubId === user) dropFromUserLineup(world, p.id);
    const used = new Set(squadOfClub(world, parent).map((q) => q.shirtNumber));
    p.clubId = p.retired ? null : parent;
    p.loanFrom = null;
    p.loan = null;
    p.transferStatus = "none";
    p.statusReason = undefined;
    p.shirtNumber = p.clubId ? [...Array(98).keys()].map((n) => n + 1).find((n) => n >= 2 && !used.has(n)) ?? null : null;
    back.push(p.id);
  }
  if (userBack.length || userReturned.length) {
    const names = (ids: string[]) => ids.map((id) => world.players[id].name).join(", ");
    pushNews(world, {
      date: world.meta.date,
      category: "transfers",
      headline,
      body: [
        userBack.length ? `Back from loan: ${names(userBack)}.` : "",
        userReturned.length ? `Returned to their clubs: ${names(userReturned)}.` : "",
      ].filter(Boolean).join(" "),
      clubIds: [user],
      playerIds: [...userBack, ...userReturned],
      importance: 2,
    });
  }
  return back;
}

/** A loan whose agreed end has passed ends that day (Norway's run to December, a few real ones to January). */
export function endLoansDue(world: GameWorld, date: string): string[] {
  return endLoans(world, (p) => !!p.loan && p.loan.until < date, "Loans end");
}

function dropFromUserLineup(world: GameWorld, playerId: string): void {
  if (!world.userLineup) return;
  world.userLineup = {
    starters: world.userLineup.starters.map((id) => (id === playerId ? "" : id)),
    bench: world.userLineup.bench.filter((id) => id !== playerId),
  };
}

export function pushNews(world: GameWorld, item: Omit<NewsItem, "id">): void {
  postNews(world, item);
}

// ---------------------------------------------------------------------------
// The user buying
// ---------------------------------------------------------------------------

export interface BidInput {
  playerId: string;
  fee: number;
  wage: number;
  years: number;
}

/** Lookups to reuse when many players' terms are worked out at once (transfers/recommend.ts). */
export interface TermsCache {
  squads: Map<string, Player[]>;
  ctx: ReturnType<typeof marketContext>;
}

export function termsCache(world: GameWorld): TermsCache {
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (p.retired || !p.clubId) continue;
    let s = squads.get(p.clubId);
    if (!s) squads.set(p.clubId, (s = []));
    s.push(p);
  }
  return { squads, ctx: marketContext(world) };
}

/** What a bid would need: the asking price and the player's wage demand. */
export function negotiationTerms(world: GameWorld, playerId: string, buyerId: string, cache?: TermsCache) {
  const p = world.players[playerId];
  const buyer = world.clubs[buyerId];
  const seller = p.clubId ? world.clubs[p.clubId] : null;
  const squad = seller ? cache?.squads.get(seller.id) ?? squadOfClub(world, seller.id) : [];
  const terms = seller ? sellerTerms(world, p, squad, seller, buyer, cache?.ctx ?? marketContext(world)) : null;
  // A buyer that isn't big enough for the seller pays a premium on the asking price.
  // The seller's opening price this window (negotiation.ts): above its valuation, which includes the premium.
  const asking = seller
    ? stance(world, p, buyer, seller, askingPrice(p, squad, seasonEndYear(world), seller.finances.ownerWealth) * (terms?.premium ?? 1), isFirstTeam(p, squad)).ask
    : 0;
  const wage = wageDemand(p, buyer, world.meta.date, seller);
  const years = contractYears(ageOn(p.birthDate, world.meta.date));
  const blocked = signingBlock(world, buyer, p) ?? terms?.block ?? null;
  const refuses = refusesToJoin(p, buyer, seller, world.meta.date);
  return { asking, wage, years, blocked, refuses };
}

/**
 * The user bids for a player. The selling club answers at once (accept, counter or
 * reject), then the player decides on the personal terms. An accepted deal completes
 * straight away if the window is open (or the player is a free agent).
 */
export function userBid(world: GameWorld, bid: BidInput): TransferOffer {
  const p = world.players[bid.playerId];
  const buyer = world.clubs[world.meta.userClubId];
  const offer: TransferOffer = {
    id: newId(world, "o"),
    playerId: p.id,
    buyerId: buyer.id,
    sellerId: p.clubId,
    fee: Math.max(0, Math.round(bid.fee)),
    wage: roundWage(bid.wage),
    years: Math.max(1, Math.min(5, Math.round(bid.years))),
    status: "rejected",
    date: world.meta.date,
  };
  (world.offers ??= []).push(offer);
  const t = negotiationTerms(world, p.id, buyer.id);
  const finish = (status: TransferOffer["status"], reason: string) => {
    offer.status = status;
    offer.reason = reason;
    return offer;
  };

  if (p.retired) return finish("rejected", `${p.name} has left the game.`);
  if (p.clubId === buyer.id) return finish("rejected", `${p.name} already plays for you.`);
  if (buyer.transferBanUntil && buyer.transferBanUntil > world.meta.date) return finish("rejected", `You are under a transfer ban until ${buyer.transferBanUntil}.`);
  if (p.clubId && !windowOpen(world.meta.date, buyer.country)) return finish("rejected", "The transfer window is closed. Free agents can still be signed.");
  if (offer.fee > buyer.finances.transferBudget) return finish("rejected", "The board won't sanction a fee above your transfer budget.");
  const bill = weeklyWageBill(world, buyer.id);
  if (bill + offer.wage > buyer.finances.wageBudget * 1.02) return finish("rejected", "The board won't let the wage bill go over budget. Sell or release players first.");
  if (t.blocked) return finish("rejected", t.blocked);
  if (p.clubId) {
    if (offer.fee < t.asking * MARKET_TUNING.counterFrom) return finish("rejected", `The bid is far below what they want. They'd consider about €${(t.asking / 1e6).toFixed(1)}M.`);
    if (offer.fee < t.asking) {
      offer.counterFee = t.asking;
      return finish("countered", `They want €${(t.asking / 1e6).toFixed(1)}M.`);
    }
  }
  if (t.refuses) return finish("refused", t.refuses);
  if (offer.wage < t.wage) {
    offer.wageAsked = t.wage;
    return finish("refused", `${p.name} wants €${Math.round(t.wage / 1000)}K a week.`);
  }
  completeTransfer(world, p, buyer, offer.fee, offer.wage, offer.years);
  return finish("completed", `${p.name} signs for ${buyer.shortName}.`);
}

// ---------------------------------------------------------------------------
// The user selling, renewing and releasing
// ---------------------------------------------------------------------------

/** Accept or reject a computer club's bid for one of the user's players. */
export function respondToOffer(world: GameWorld, offerId: string, accept: boolean): TransferOffer | undefined {
  const offer = world.offers?.find((o) => o.id === offerId);
  if (!offer || offer.status !== "pending") return offer;
  if (!accept) {
    offer.status = "rejected";
    (offer.history ??= []).push({ date: world.meta.date, by: "you", fee: offer.fee, text: "You turn it down" });
    const p = world.players[offer.playerId];
    // A player who wanted the move takes it badly.
    if (p.transferStatus === "requested" || p.transferStatus === "unsettled") p.morale = Math.max(0, p.morale - 15);
    return offer;
  }
  const p = world.players[offer.playerId];
  const buyer = world.clubs[offer.buyerId];
  if (p.clubId !== world.meta.userClubId || p.loanFrom || !windowOpen(world.meta.date, buyer.country)) {
    offer.status = "expired";
    return offer;
  }
  if (offer.loan) startLoan(world, p, buyer, offer.loan.wageShare);
  else completeTransfer(world, p, buyer, offer.fee, offer.wage, offer.years);
  offer.status = "completed";
  (offer.history ??= []).push({ date: world.meta.date, by: "you", fee: offer.fee, text: "You accept" });
  return offer;
}

/** The user puts a player on (or takes him off) the transfer list or the loan list. */
export function setListed(world: GameWorld, playerId: string, listed: boolean, kind: "listed" | "loanListed" = "listed"): void {
  const p = world.players[playerId];
  if (!p || p.clubId !== world.meta.userClubId || p.loanFrom) return;
  if (listed) {
    p.transferStatus = kind;
    p.statusReason = kind === "listed" ? "Listed by the manager" : "The manager wants him playing elsewhere";
  } else if (p.transferStatus === kind) {
    p.transferStatus = "none";
    p.statusReason = undefined;
  }
}

/** Offer one of the user's players a new contract. Returns the outcome. */
export function renewContract(world: GameWorld, playerId: string, wage: number, years: number): { ok: boolean; reason: string; asked?: number } {
  const p = world.players[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id) return { ok: false, reason: "Not your player." };
  const demand = wageDemand(p, club, world.meta.date, club);
  if (p.transferStatus === "requested") return { ok: false, reason: `${p.name} has asked to leave and won't sign.` };
  if (p.retirePlan?.retire && p.retirePlan.season === world.meta.season) return { ok: false, reason: `${p.name} retires at the end of the season.` };
  if (p.loanFrom) return { ok: false, reason: `${p.name} is on loan: his contract is with ${world.clubs[p.loanFrom].shortName}.` };
  const bill = weeklyWageBill(world, club.id);
  if (bill - p.contract.wage + wage > club.finances.wageBudget * 1.02) return { ok: false, reason: "That would take the wage bill over budget." };
  if (wage < demand) return { ok: false, reason: `${p.name} wants €${Math.round(demand / 1000)}K a week.`, asked: demand };
  p.contract = { wage: roundWage(wage), expires: seasonEndYear(world) + Math.max(1, Math.min(5, years)) };
  p.morale = Math.min(100, p.morale + 5);
  if (p.transferStatus === "unsettled") p.transferStatus = "none";
  return { ok: true, reason: `${p.name} signs a new contract until ${p.contract.expires}.` };
}

/** Cost of releasing a player now: a share of the wages left on the contract. */
export function severance(world: GameWorld, p: Player): number {
  const weeksLeft = Math.max(0, (Date.parse(`${p.contract.expires}-06-30`) - Date.parse(world.meta.date)) / (7 * 86_400_000));
  return Math.round(p.contract.wage * weeksLeft * MARKET_TUNING.severanceShare);
}

export function releasePlayer(world: GameWorld, playerId: string): { ok: boolean; reason: string } {
  const p = world.players[playerId];
  const club = world.clubs[world.meta.userClubId];
  if (!p || p.clubId !== club.id) return { ok: false, reason: "Not your player." };
  if (p.loanFrom) return { ok: false, reason: `${p.name} is on loan: he goes back to ${world.clubs[p.loanFrom].shortName} at the end of the season.` };
  const cost = severance(world, p);
  const l = club.finances.ledger;
  if (l) l.expenses.transfers += cost;
  club.finances.balance -= cost;
  release(world, p, "release");
  return { ok: true, reason: `${p.name} is released. Settlement: €${(cost / 1e6).toFixed(1)}M.` };
}

/** Make a player a free agent. */
export function release(world: GameWorld, p: Player, kind: TransferRecord["kind"]): void {
  (world.transfers ??= []).push({ date: world.meta.date, season: world.meta.season, playerId: p.id, fromClubId: p.clubId, toClubId: null, fee: 0, wage: 0, kind });
  if (p.clubId === world.meta.userClubId && world.userLineup) {
    world.userLineup = { starters: world.userLineup.starters.map((id) => (id === p.id ? "" : id)), bench: world.userLineup.bench.filter((id) => id !== p.id) };
  }
  p.clubId = null;
  p.shirtNumber = null;
  p.captain = false;
  p.transferStatus = "none";
  p.statusReason = undefined;
  p.loanFrom = null;
  p.loan = null;
}

// ---------------------------------------------------------------------------
// End of season contracts
// ---------------------------------------------------------------------------

/**
 * Contracts ending this summer. Computer-run clubs renew the players they want (young or
 * still good enough for the squad) on new terms and let the rest go. The user's players
 * whose contracts run out simply leave: renewing is the user's job during the season.
 */
export function expireContracts(world: GameWorld, endYear: number, scope?: (clubId: string) => boolean): { left: string[]; renewed: string[] } {
  const left: string[] = [];
  const renewed: string[] = [];
  const squads = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired) continue;
    let s = squads.get(p.clubId);
    if (!s) squads.set(p.clubId, (s = []));
    s.push(p);
  }
  const date = `${endYear}-07-01`;
  for (const [clubId, squad] of squads) {
    if (scope && !scope(clubId)) continue;
    const club = world.clubs[clubId];
    const ranked = [...squad].sort((a, b) => overall(b) - overall(a));
    for (const p of squad) {
      if (p.contract.expires > endYear) continue;
      const age = ageOn(p.birthDate, date);
      if (clubId === world.meta.userClubId) {
        release(world, p, "release");
        left.push(p.id);
        continue;
      }
      const rank = ranked.indexOf(p) + 1;
      // Clubs keep their regulars (good veterans included, keepers and slow agers longer) and
      // promising youngsters.
      const old = retireAge(p, age);
      const wanted = (rank <= 20 && old <= 34) || rank <= 18 || (age <= 23 && p.potential >= overall(p) + 5)
        // A second keeper or the only other right-back is kept on, however far down the squad.
        || (old <= 36 && isLastCover(p, squad.filter((q) => q.clubId === clubId), club, date));
      const stays = wanted && p.transferStatus !== "requested" && !(p.personality.ambition >= 16 && club.reputation < 70 && overall(p) >= 78);
      if (stays) {
        p.contract = { wage: wageDemand(p, club, date, club), expires: endYear + contractYears(age) };
        renewed.push(p.id);
      } else {
        release(world, p, "release");
        left.push(p.id);
      }
    }
  }
  const mine = left.filter((id) => world.transfers?.some((t) => t.playerId === id && t.fromClubId === world.meta.userClubId && t.date === world.meta.date));
  if (mine.length) {
    pushNews(world, {
      date: world.meta.date,
      category: "transfers",
      headline: mine.length === 1 ? `${world.players[mine[0]].name} leaves as their contract ends` : `${mine.length} players leave as their contracts end`,
      body: `Out of contract: ${mine.map((id) => world.players[id].name).join(", ")}. They are now free agents.`,
      clubIds: [world.meta.userClubId],
      playerIds: mine,
      importance: 2,
    });
  }
  return { left, renewed };
}
