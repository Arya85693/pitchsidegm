/**
 * The scout's advice before talks: what to pay.
 *
 * A transfer: the range the seller is likely to settle in (from the scout's estimate of its
 * walk-away price, narrower for leagues he knows), an opening bid that won't offend, what
 * similar players have cost, and the fee above which the deal stops being worth it.
 *
 * A contract: the wage range the player's agent is likely to settle in, how it sits against
 * the market and the squad's wage structure, a length, and whether to renew at all (a club
 * keeps its starters and its best young players, lets ageing squad players go, keeps the
 * only cover for a position, and sells a player in his last year rather than lose him free).
 */
import { systemFit } from "../managers";
import { isLastCover } from "../depth";
import { weeklyWageBill } from "../finance";
import { injuryRecord } from "../injuries";
import { ageOn, overall } from "../ratings";
import type { Player } from "../types";
import { roundMoney } from "../value";
import type { GameWorld } from "../world";
import { gradeDeal } from "./grade";
import { negotiationTerms, seasonEndYear } from "./market";
import { NEGOTIATION_TUNING, expectedWage, releaseClauseOf, scoutRange, sellerPosition } from "./negotiation";
import { contractYears, isStarter, marketWage, roundWage, squadRank } from "./pricing";

export const ADVICE_TUNING = {
  /** The opening bid, as a share of the low end of the scout's estimate: safely above an insult. */
  openShare: 0.92,
  /** Paid / usual cost marks: good value up to the first, poor value beyond the second (grade.ts bands B and C+). */
  goodValue: 1.15,
  poorValue: 1.5,
  /** A perfect fit with your system makes him worth this share more to you (a bad one, less). */
  fitValue: 0.15,
  /** Offer wages in this range of what the player expects: agents settle a little under it. */
  wageRange: [0.92, 1.0] as const,
  /** Renewals: past this age a squad player is let go, past the next even a starter gets a short deal. */
  letGoAge: 31,
  shortDealAge: 30,
  /** A wage over this multiple of the market rate for a non-starter: let him go. */
  overpaid: 1.5,
};

export interface FeeAdvice {
  /** A first bid that won't offend. */
  open: number;
  /** Where the fee is likely to settle. */
  low: number;
  high: number;
  ask: number;
  clause: number | null;
  /** What similar players have cost (middle half), and the fee above which it is poor value. */
  usualLow: number;
  usualHigh: number;
  limit: number;
  verdict: "good" | "fair" | "dear" | "budget";
  /** How well he suits your system (managers.ts systemFit, the scout's estimate). */
  fit: number;
  text: string;
}

/** The scout's advice on a fee for another club's player, or null if he can't be bought now. */
export function feeAdvice(world: GameWorld, p: Player, buyerId = world.meta.userClubId): FeeAdvice | null {
  if (!p.clubId || p.clubId === buyerId || p.loanFrom || p.retired) return null;
  const t = ADVICE_TUNING;
  const buyer = world.clubs[buyerId];
  const seller = world.clubs[p.clubId];
  const squad = Object.values(world.players).filter((q) => q.clubId === p.clubId && !q.retired);
  const pos = sellerPosition(world, p, buyer, squad);
  const clause = releaseClauseOf(world, p);
  if (pos.blocked && !clause) return null;
  const floor = pos.blocked ? clause! : pos.floor;
  const ask = pos.blocked ? clause! : pos.ask;
  // A release clause is a fixed price: no estimate needed.
  const est = pos.blocked ? { low: clause!, high: clause! } : scoutRange(world, p, buyer, seller, floor);
  const low = Math.min(est.low, ask);
  // A bid over the floor and within a quarter of the way down from the ask is taken at once
  // (negotiation.ts): the top of the range is that price for the highest floor the scout sees.
  const high = Math.max(low, Math.min(ask, roundMoney(ask - NEGOTIATION_TUNING.closeEnough * Math.max(0, ask - est.high))));
  const wage = negotiationTerms(world, p.id, buyerId).wage;
  const g = gradeDeal(world, p, 0, wage, buyer);
  // A player who suits your system is worth more to you than his price elsewhere says.
  const fit = world.managers ? systemFit(world, p, buyerId, false) : 0;
  const forYou = 1 + t.fitValue * fit;
  const limit = roundMoney(Math.max(0, g.reference * t.poorValue * forYou - g.paid));
  const good = g.reference * t.goodValue * forYou - g.paid;
  const budget = buyer.finances.transferBudget;
  const verdict = low > budget ? "budget" : low > limit ? "dear" : high <= good ? "good" : "fair";
  const range = `${fmt(low)} to ${fmt(high)}`;
  const text = pos.blocked
    ? `Not for sale: only his release clause of ${fmt(clause!)}, paid in one go, will do. Then agree his terms: he wants about ${fmtWage(wage)}.`
    : verdict === "budget" ? `Expect ${range}, more than your ${fmt(budget)} budget. Sell first or look elsewhere.`
    : verdict === "dear" ? `Expect ${range}. Players like him cost ${fmt(g.low)} to ${fmt(g.high)}: above ${fmt(limit)} he is poor value.`
    : verdict === "good" ? `Good value: open at ${fmt(roundMoney(low * t.openShare))} and expect to settle around ${range}.`
    : `Open at ${fmt(roundMoney(low * t.openShare))} and expect ${range}. Don't go past ${fmt(Math.max(limit, high))}.`;
  const record = injuryRecord(p, world.meta.date);
  const fitText = fit >= 0.4 ? " He is made for your system: worth paying a little more for."
    : fit >= 0.15 ? " He suits your system."
    : fit <= -0.4 ? " He would struggle in your system: worth less to you, so don't stretch."
    : fit <= -0.15 ? " He is not a natural fit for your system." : "";
  return {
    open: roundMoney(low * t.openShare), low, high, ask, clause, usualLow: g.low, usualHigh: g.high, limit, verdict, fit,
    text: (clause && clause < high && !pos.blocked ? `${text} His release clause (${fmt(clause)}) is cheaper, though he still needs paying: about ${fmtWage(wage)}.` : text)
      + fitText + (record.label ? ` ${record.label}: the medical will flag it.` : ""),
  };
}

export interface WageAdvice {
  /** Offer in this range: start low. */
  low: number;
  high: number;
  years: number;
  market: number;
  /** What players of his level in the squad earn (median), and the best-paid. */
  squadMedian: number | null;
  top: number;
  verdict: "renew" | "short" | "cover" | "sell" | "let-go" | "your-call" | "wont-sign";
  /** The headline advice, then the reasons. */
  text: string;
  notes: string[];
}

/** The scout's advice on a new contract for one of the user's players. */
export function wageAdvice(world: GameWorld, p: Player): WageAdvice | null {
  const club = p.clubId ? world.clubs[p.clubId] : null;
  if (!club || p.loanFrom || p.retired) return null;
  const t = ADVICE_TUNING;
  const date = world.meta.date;
  const age = ageOn(p.birthDate, date);
  const ovr = overall(p);
  const squad = Object.values(world.players).filter((q) => q.clubId === club.id && !q.retired && !q.loanFrom);
  const expect = expectedWage(world, { playerId: p.id, buyerId: club.id });
  const low = roundWage(expect * t.wageRange[0]);
  const high = roundWage(expect * t.wageRange[1]);
  const market = marketWage(ovr, age, club);
  const peers = squad.filter((q) => q.id !== p.id && Math.abs(overall(q) - ovr) <= 2).map((q) => q.contract.wage).sort((a, b) => a - b);
  const squadMedian = peers.length >= 2 ? peers[Math.floor(peers.length / 2)] : null;
  const top = Math.max(0, ...squad.filter((q) => q.id !== p.id).map((q) => q.contract.wage));
  const starter = isStarter(p, squad);
  const rank = squadRank(p, squad);
  const young = age <= 23 && p.potential >= ovr + 5;
  const cover = isLastCover(p, squad, club, date);
  const lastYear = p.contract.expires <= seasonEndYear(world);
  let years = contractYears(age);

  const notes: string[] = [];
  let verdict: WageAdvice["verdict"];
  if (p.transferStatus === "requested") verdict = "wont-sign";
  else if (starter && age >= t.shortDealAge) { verdict = "short"; years = Math.min(years, age >= 33 ? 1 : 2); }
  else if (starter || young || rank <= 11) verdict = "renew";
  else if (cover) { verdict = "cover"; years = Math.min(years, 2); }
  else if (age >= t.letGoAge || expect > market * t.overpaid) verdict = lastYear ? "let-go" : "sell";
  else verdict = "your-call";

  const range = `${fmtWage(low)} to ${fmtWage(high)}`;
  const text = {
    "wont-sign": `${p.name} has asked to leave and won't sign. Sell him while he still has a contract.`,
    renew: `Renew: offer ${range} for ${years} years.`,
    short: `Renew, but short: ${range} for ${years} year${years > 1 ? "s" : ""}. He is ${age}.`,
    cover: `Keep him as cover: ${range} for ${years} years. Nobody else can fill in there.`,
    sell: `Sell him while his contract still has a value, or let it run down.`,
    "let-go": `Let him go: he isn't worth ${fmtWage(expect)} as a squad player at ${age}.`,
    "your-call": `Your call, a squad player: he'd take ${range} for ${years} years.`,
  }[verdict];

  if (young) notes.push(`Young with room to grow (potential ${p.potential}): lock him in before his value rises.`);
  if (starter) notes.push(`A starter, rated ${ovr}, ${rank === 1 ? "your best player" : `${ordinal(rank)} best in the squad`}.`);
  notes.push(`The market rate for ${ovr === 8 || (ovr >= 80 && ovr < 90) || ovr === 11 || ovr === 18 ? "an" : "a"} ${ovr} aged ${age} at a club like yours is about ${fmtWage(market)}.`);
  if (squadMedian != null) notes.push(`Players of his level in your squad earn about ${fmtWage(squadMedian)}.`);
  if (high > top) notes.push(`At ${fmtWage(high)} he would be your best-paid player: others will want the same.`);
  const room = club.finances.wageBudget - (weeklyWageBill(world, club.id) - p.contract.wage);
  if (high > room) notes.push(`That would take the wage bill past the budget: only ${fmtWage(Math.max(0, room))} a week is free.`);
  if (lastYear) notes.push(`His contract ends on 30 June: after that he can leave for nothing.`);
  else if (p.contract.expires === seasonEndYear(world) + 1 && verdict !== "let-go") notes.push(`One year left after this season: renew now or his value starts to fall.`);
  return { low, high, years, market, squadMedian, top, verdict, text, notes };
}

function fmt(n: number): string {
  return n >= 1e6 ? `€${Math.round(n / 1e5) / 10}M` : `€${Math.round(n / 1000)}K`;
}

function fmtWage(n: number): string {
  return `€${Math.round(n / 1000)}K a week`;
}

function ordinal(n: number): string {
  return n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`;
}
