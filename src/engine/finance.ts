/**
 * Phase 8: club finances and board budgets.
 *
 * Money moves through the season the way it does at a real club:
 *
 *   every home match   matchday income (tickets, hospitality)
 *   1st of each month  wages and running costs go out; TV, commercial, European and
 *                      parachute income come in, in ten instalments (August to May)
 *   end of season      merit money for the final league position is paid, the season's
 *                      books are closed, reputation and commercial income are updated,
 *                      and the board sets next season's transfer and wage budgets
 *
 * Every figure is in euros. League money follows the published shape of each league's
 * TV deal: the Premier League shares most equally with a merit payment per place; LaLiga,
 * the Bundesliga and Serie A pay more to big, popular clubs; Ligue 1's deal is far smaller.
 * The numbers are rounded approximations of recent published figures, not exact amounts.
 */
import { applyBudgetDifficulty } from "./difficulty";
import { europeanRun } from "./legacy";
import { postNews } from "./news";
import { seasonName, seasonStartYear } from "./calendar";
import type { Club, Fixture, League, Player, TableRow } from "./types";
import type { GameWorld, SeasonRecord } from "./world";
import { playedLeagues } from "./world";
import { attendanceFactor } from "./fans";

const M = 1_000_000;

export interface LeagueEconomy {
  /** TV money every club gets. */
  tvBase: number;
  /** Extra TV money per league place above last. */
  tvPerPlace: number;
  /** Extra TV money for the most popular clubs (scaled by reputation). */
  tvPopularity: number;
  /** Average effective ticket price for a mid-table club, euros. */
  ticket: number;
}

/**
 * Fitted to the clubs' published accounts and each league's published total (Deloitte, UEFA's club
 * finance report, the leagues' own reports) by scripts/fit-finances.ts. The ticket is matchday income
 * per fan in the real crowd (FotMob's average), so it carries hospitality and season tickets too.
 * Clubs with their own accounts are fitted to them one by one when a save starts (calibrateToReal).
 * Second divisions use only the ticket: their TV is SECOND_TIER_TV.
 */
export const LEAGUE_ECONOMY: Record<string, LeagueEconomy> = {
  eng1: { tvBase: 135.4 * M, tvPerPlace: 3.95 * M, tvPopularity: 0, ticket: 56 },
  esp1: { tvBase: 35.4 * M, tvPerPlace: 1.55 * M, tvPopularity: 55 * M, ticket: 34 },
  ger1: { tvBase: 42.8 * M, tvPerPlace: 3.35 * M, tvPopularity: 46 * M, ticket: 48 },
  ita1: { tvBase: 28.7 * M, tvPerPlace: 1.70 * M, tvPopularity: 34.5 * M, ticket: 27 },
  fra1: { tvBase: 8.2 * M, tvPerPlace: 0.70 * M, tvPopularity: 10.5 * M, ticket: 32 },
  eng2: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: 30 },
  esp2: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: 21 },
  ger2: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: 67 },
  ita2: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: 36 },
  fra2: { tvBase: 0, tvPerPlace: 0, tvPopularity: 0, ticket: 8 },
  ned1: { tvBase: 3.7 * M, tvPerPlace: 0.25 * M, tvPopularity: 5 * M, ticket: 25 },
  por1: { tvBase: 2.6 * M, tvPerPlace: 0.15 * M, tvPopularity: 36.5 * M, ticket: 24 },
  tur1: { tvBase: 0.8 * M, tvPerPlace: 0.05 * M, tvPopularity: 1 * M, ticket: 19 },
  bel1: { tvBase: 2.6 * M, tvPerPlace: 0.10 * M, tvPopularity: 2 * M, ticket: 55 },
  sco1: { tvBase: 2.3 * M, tvPerPlace: 0.45 * M, tvPopularity: 3 * M, ticket: 84 },
  aut1: { tvBase: 4.4 * M, tvPerPlace: 0.45 * M, tvPopularity: 9.5 * M, ticket: 90 },
  sui1: { tvBase: 1.1 * M, tvPerPlace: 0.10 * M, tvPopularity: 1.5 * M, ticket: 130 },
  gre1: { tvBase: 2.8 * M, tvPerPlace: 0.20 * M, tvPopularity: 55 * M, ticket: 56 },
  nor1: { tvBase: 2.0 * M, tvPerPlace: 0.10 * M, tvPopularity: 0, ticket: 22 },
  cze1: { tvBase: 1.5 * M, tvPerPlace: 0.10 * M, tvPopularity: 4 * M, ticket: 17 },
  den1: { tvBase: 1.9 * M, tvPerPlace: 0.15 * M, tvPopularity: 4 * M, ticket: 18 },
};

/**
 * Austria's Österreicher-Topf: 10% of the Bundesliga's media money (about EUR 3.4m from 2026-27)
 * goes to the clubs that take part, by the league minutes their Austrian players play. In 2026-27
 * an under-22's minutes count four times; from 2027-28 only under-26s count (under-22s three
 * times, under-24s twice). Salzburg, Sturm, Rapid and LASK stay out (as of October 2025).
 */
export const AUSTRIAN_POT = {
  pot: 3.4 * M,
  optOut: new Set(["c10013", "c10014", "c10015", "c9977"]),
};

/** Each taking part club's share of the pot for a finished season. */
export function austrianPot(world: GameWorld, league: League, season: string): Map<string, number> {
  const out = new Map<string, number>();
  if (league.id !== "aut1") return out;
  const year = seasonStartYear(season);
  const weight = (age: number) => (year <= 2026 ? (age < 22 ? 4 : 1) : age < 22 ? 3 : age < 24 ? 2 : age < 26 ? 1 : 0);
  const clubs = new Set(league.clubIds.filter((id) => !AUSTRIAN_POT.optOut.has(id)));
  let total = 0;
  for (const p of Object.values(world.players)) {
    if (p.nationality !== "AUT" && !(p.passports ?? []).includes("AUT")) continue;
    const age = year - Number(p.birthDate.slice(0, 4)) - (p.birthDate.slice(5) > "07-01" ? 1 : 0);
    const w = weight(age);
    if (!w) continue;
    for (const s of p.stats) {
      if (s.season !== season || s.competitionId !== league.id || !clubs.has(s.clubId)) continue;
      out.set(s.clubId, (out.get(s.clubId) ?? 0) + s.minutes * w);
      total += s.minutes * w;
    }
  }
  for (const [id, m] of out) out.set(id, total ? Math.round((AUSTRIAN_POT.pot * m) / total) : 0);
  return out;
}

/** Second divisions (used once Phase 12 adds them). */
export const SECOND_TIER_TV: Record<string, number> = { ENG: 26 * M, ESP: 4.5 * M, GER: 17 * M, ITA: 2.5 * M, FRA: 2.5 * M };

/** Parachute payments after relegation, as shares of the top division's base TV money, per season down. */
// England: GBP 49m, 40m and 18m (about EUR 57m, 47m, 21m) against a tvBase of EUR 135m.
export const PARACHUTE: Record<string, number[]> = { ENG: [0.42, 0.35, 0.15], ESP: [0.4, 0.2], GER: [0.3], ITA: [0.4, 0.2], FRA: [0.4] };

export const FINANCE_TUNING = {
  /** Commercial income for a reputation-75 club in each league; ×1.65 for every 10 reputation points. */
  commercialAt75: { eng1: 53 * M, esp1: 27.5 * M, ger1: 135.5 * M, ita1: 35 * M, fra1: 60 * M, eng2: 39 * M, esp2: 30 * M, ger2: 100 * M, ita2: 80.5 * M, fra2: 20.5 * M, ned1: 44.5 * M, por1: 12.5 * M, tur1: 45 * M, bel1: 57.5 * M, sco1: 45.5 * M, aut1: 58 * M, sui1: 80 * M, gre1: 39 * M, nor1: 31.5 * M, cze1: 15.5 * M, den1: 26 * M } as Record<string, number>,
  commercialPerRep: 0.05,
  /** Expected European income next season by competition: base plus an amount per reputation point over 70. */
  europe: { ucl: { base: 45 * M, perRep: 1.5 * M }, uel: { base: 15 * M, perRep: 0.4 * M }, uecl: { base: 8 * M, perRep: 0.2 * M } },
  /**
   * Every club's other costs (staff, academy, travel, bonuses, instalments on past
   * transfers) are a fixed share of its revenue. The share is worked out per club when a
   * save starts, so that its first season roughly balances with the real squad's wages
   * and the starting transfer budget; it is then kept within these limits.
   */
  costShareMin: 0.15,
  costShareMax: 0.65,
  /** The wage budget is this club's starting wages-to-revenue ratio, plus a little per owner-wealth level above 2. */
  wageShareMin: 0.3,
  wageShareMax: 0.75,
  wageSharePerWealth: 0.03,
  /** Owner money added to the transfer budget each summer, by owner wealth 1..5. */
  ownerInvestment: [0, 0, 5 * M, 20 * M, 60 * M],
  /** The board releases this share of the expected surplus, plus this share of cash above a reserve. */
  fromSurplus: 0.85,
  fromBalance: 0.1,
  reserveShare: 0.1,
  /** Computer clubs put this share of the cash above their reserve and transfer budget into facilities each summer. */
  facilitiesShare: 0.5,
  /** The cash a computer club keeps back, as a share of next season's revenue, before investing. */
  facilitiesReserve: 0.3,
  /**
   * Share of a sale fee added to the seller's transfer budget straight away. There is no
   * single real rule: boards decide by how healthy the club is. LaLiga's limit is the one
   * written rule: a club inside it may reinvest every euro (1:1), one over it 20% (fairplay.ts).
   * Owners who fund spending let the manager use nearly all of a sale (Villa, City); a club in
   * debt pays it down first (Leicester and Brighton repaid owner loans from sales).
   * By owner wealth 1..5; a club in the red; more for a cash-rich club (cash over half a
   * season's revenue).
   */
  reinvestByWealth: [0.5, 0.6, 0.75, 0.9, 1],
  reinvestInDebt: 0.35,
  reinvestCashRich: 0.1,
  cashRichShare: 0.5,
  /** How far reputation moves towards the level of the finishing position each season, and at
   *  least one point while it is a point or more away (so it doesn't stall short of it). */
  reputationPull: 0.2,
  /** Falling: a club whose prestige (its history) is above its reputation falls this much slower. */
  reputationCushion: 0.6,
  championBonus: 2,
  /** A European run raises the level the club is pulled towards: per stage reached (last 16 = 1,
   *  quarter-final 2, semi-final 3, final 4, won 5), times the competition's weight (legacy.ts). */
  europeRep: 1,
};

/**
 * Famous clubs whose commercial income is far bigger than their squad value suggests
 * (euros per year at the start of a save, rounded from published club accounts).
 */
export const BRAND_COMMERCIAL: Record<string, number> = {
  c8633: 480 * M, // Real Madrid
  c9823: 400 * M, // Bayern München
  c9847: 400 * M, // Paris Saint-Germain
  c8634: 380 * M, // Barcelona
  c8456: 350 * M, // Manchester City
  c10260: 330 * M, // Manchester United
  c8650: 300 * M, // Liverpool
  c9825: 250 * M, // Arsenal
  c8455: 230 * M, // Chelsea
  c8586: 230 * M, // Tottenham Hotspur
  c9885: 200 * M, // Juventus
  c8564: 170 * M, // Milan
  c8636: 150 * M, // Inter
  c9789: 150 * M, // Borussia Dortmund
  c9906: 130 * M, // Atlético Madrid
};

/** How much the owners can and will put in, 1 (none) to 5 (state-backed). Default 2. */
const OWNER_WEALTH: Record<string, number> = {
  c8456: 5, // Manchester City
  c9847: 5, // Paris Saint-Germain
  c10261: 5, // Newcastle United
  c8455: 4, // Chelsea
  c10252: 4, // Aston Villa
  c10171: 4, // Como
  c6379: 4, // Paris FC
  c10203: 3, // Nottingham Forest
  c178475: 3, // RB Leipzig
  c10260: 3, // Manchester United
  c9825: 3, // Arsenal
  c9848: 3, // Strasbourg
};

export interface Ledger {
  season: string;
  openingBalance: number;
  income: { tv: number; merit: number; europe: number; matchday: number; commercial: number; parachute: number; transfers: number; owner: number; compensation?: number };
  expenses: { wages: number; operating: number; transfers: number; fines?: number; facilities?: number; manager?: number; compensation?: number; debt?: number };
  /** For the financial rules: profit on sales over the players' remaining book value. */
  saleProfit?: number;
}

export function emptyLedger(season: string, openingBalance: number): Ledger {
  return {
    season,
    openingBalance,
    income: { tv: 0, merit: 0, europe: 0, matchday: 0, commercial: 0, parachute: 0, transfers: 0, owner: 0 },
    expenses: { wages: 0, operating: 0, transfers: 0 },
  };
}

export function ledgerTotals(l: Ledger): { income: number; expenses: number; profit: number } {
  const income = Object.values(l.income).reduce((a, b) => a + b, 0);
  const expenses = Object.values(l.expenses).reduce((a, b) => a + b, 0);
  return { income, expenses, profit: income - expenses };
}

/** Yearly plan for the season ahead: what the club expects to earn from each source. */
export interface RevenuePlan {
  tv: number;
  europe: number;
  matchday: number;
  commercial: number;
  parachute: number;
  europeCompetition: "ucl" | "uel" | "uecl" | null;
}

// ---------------------------------------------------------------------------
// Revenue pieces
// ---------------------------------------------------------------------------

function popularity(rep: number): number {
  return Math.max(0, Math.min(1, (rep - 50) / 45)) ** 2;
}

/** Equal share plus popularity share of league TV money (merit is paid separately at season end). */
export function tvShare(club: Club, league: League): number {
  const base = formulaTv(club, league);
  // The club's own deals and real merit, measured in this league; they don't follow it elsewhere.
  const extra = club.finances.tvExtra?.leagueId === league.id ? club.finances.tvExtra.amount : 0;
  return Math.max(0.3 * base, base + extra);
}

function formulaTv(club: Club, league: League): number {
  const e = LEAGUE_ECONOMY[league.id];
  if (!e || league.tier > 1) return SECOND_TIER_TV[league.country] ?? 5 * M;
  return e.tvBase + e.tvPopularity * popularity(club.reputation);
}

/** Merit money for a final league position (1-based). */
export function meritPayment(position: number, league: League): number {
  const e = LEAGUE_ECONOMY[league.id];
  if (!e || league.tier > 1) return 0;
  return e.tvPerPlace * (league.clubIds.length - position);
}

/** Matchday income for one home league match. */
export function matchdayPerGame(club: Club, league: League): number {
  const e = LEAGUE_ECONOMY[league.id] ?? { ticket: 20 };
  const price = e.ticket * Math.max(0.5, 0.6 + 0.8 * ((club.reputation - 50) / 45));
  return crowd(club) * price * (club.finances.matchdayFactor ?? 1);
}

/** Every point of reputation gained since the real crowd was measured brings this much more demand. */
export const CROWD_PER_REP = 0.015;

/** Expected home league crowd: the real average, moved by reputation since then and the fans' mood
 *  (fans.ts), never more than the stadium holds. Clubs without a real figure: the old estimate. */
export function crowd(club: Club): number {
  const capacity = club.capacity ?? 20_000;
  const a = club.attendance;
  if (a && a.average > 0) {
    const demand = a.average * Math.exp(CROWD_PER_REP * (club.reputation - a.reputation)) * attendanceFactor(club);
    return club.capacity ? Math.min(0.99 * club.capacity, demand) : demand;
  }
  return capacity * Math.min(0.99, (0.7 + club.reputation / 300) * attendanceFactor(club));
}

/**
 * Fit a club's three income streams to its published accounts, once, when the save starts.
 * With the split published: commercial is the real figure, the matchday formula is scaled to the
 * real matchday income, and domestic TV (broadcast less UEFA prize money, parachute and the merit
 * it would earn from where it is expected to finish) tops up or trims the league formula. With
 * only the total: matchday and commercial are scaled together to what is left after TV and Europe.
 */
export function calibrateToReal(club: Club, league: League, rank: number): void {
  const f = club.finances;
  const r = f.real;
  if (!r?.revenue) return;
  const uefa = r.uefa ?? europeIncome(r.europe ?? null, club.reputation);
  const parachute = r.parachute ?? 0;
  const tv0 = formulaTv(club, league);
  const merit = meritPayment(rank, league);
  const md0 = matchdayPerGame({ ...club, finances: { ...f, matchdayFactor: 1 } }, league) * (league.clubIds.length - 1);
  const com0 = f.commercial ?? commercialFromReputation(club.reputation, league.id);
  let tvExtra = 0;
  let factor = 1;
  let commercial = com0;
  if (r.matchday != null && r.broadcast != null && r.commercial != null) {
    tvExtra = r.broadcast - uefa - parachute - merit - tv0;
    factor = r.matchday / Math.max(1, md0);
    commercial = r.commercial;
  } else {
    const rest = r.revenue - uefa - parachute - merit - tv0;
    factor = rest / Math.max(1, md0 + com0);
    // Not enough left for a stadium and sponsors: the league formula overpays this club's TV.
    if (factor < 0.3) {
      tvExtra = rest - 0.3 * (md0 + com0);
      factor = 0.3;
    }
    commercial = com0 * factor;
  }
  f.tvExtra = { leagueId: league.id, amount: Math.round(Math.max(tvExtra, -0.7 * tv0)) };
  f.matchdayFactor = Math.round(Math.min(6, Math.max(0.15, factor)) * 1000) / 1000;
  f.commercial = Math.round(Math.max(0.2 * M, commercial));
}

export function commercialFromReputation(rep: number, leagueId: string): number {
  const t = FINANCE_TUNING;
  return (t.commercialAt75[leagueId] ?? 10 * M) * Math.exp(t.commercialPerRep * (rep - 75));
}

export function europeIncome(comp: RevenuePlan["europeCompetition"], rep: number): number {
  if (!comp) return 0;
  const e = FINANCE_TUNING.europe[comp];
  return e.base + e.perRep * Math.max(0, rep - 70);
}

/** Which European competition a final position qualifies for. */
export function europeFor(position: number, league: League): RevenuePlan["europeCompetition"] {
  if (league.europe.ucl.includes(position)) return "ucl";
  if (league.europe.uel.includes(position)) return "uel";
  if (league.europe.uecl.includes(position)) return "uecl";
  return null;
}

export function revenuePlan(club: Club, league: League, europe: RevenuePlan["europeCompetition"]): RevenuePlan {
  const homeGames = league.clubIds.length - 1;
  const parachute = club.finances.parachute?.seasonsLeft ? club.finances.parachute.amount : 0;
  return {
    tv: tvShare(club, league),
    europe: europeIncome(europe, club.reputation),
    matchday: matchdayPerGame(club, league) * homeGames,
    commercial: club.finances.commercial ?? commercialFromReputation(club.reputation, league.id),
    parachute,
    europeCompetition: europe,
  };
}

export function planTotal(p: RevenuePlan, merit = 0): number {
  return p.tv + p.europe + p.matchday + p.commercial + p.parachute + merit;
}

/** Bank debt is paid off like a long mortgage: stadium loans and bonds run for decades. */
export const DEBT = { rate: 0.04, years: 25 };

/** The yearly repayment, interest included, that clears `amount` in DEBT.years. */
export function debtPayment(amount: number): number {
  const r = DEBT.rate;
  return Math.round((amount * r) / (1 - (1 + r) ** -DEBT.years));
}

/** This month's loan repayment: the interest, and the rest off what is owed. */
function repayDebt(f: Club["finances"]): number {
  const d = f.debt;
  if (!d || d.amount <= 0) return 0;
  const interest = (d.amount * DEBT.rate) / 12;
  const pay = Math.round(Math.min((d.payment ?? debtPayment(d.amount)) / 12, d.amount + interest));
  d.amount = Math.max(0, Math.round(d.amount + interest - pay));
  return pay;
}

export function operatingCosts(club: Club, revenue: number): number {
  return (club.finances.costShare ?? 0.3) * revenue;
}

/**
 * What a club pays a player each week. A player on loan is paid partly by the club he is
 * at (its share, agreed in the loan) and partly by the club that owns him.
 */
export function weeklyWageFor(p: Player, clubId: string): number {
  if (p.loanFrom && p.loan) {
    if (clubId === p.clubId) return Math.round(p.contract.wage * p.loan.wageShare);
    if (clubId === p.loanFrom) return p.contract.wage - Math.round(p.contract.wage * p.loan.wageShare);
    return 0;
  }
  return p.clubId === clubId ? p.contract.wage : 0;
}

/** Weekly wage bill of a club: its own players plus its share of loans in and out. */
export function weeklyWageBill(world: GameWorld, clubId: string): number {
  let sum = 0;
  for (const p of Object.values(world.players)) {
    if (p.retired || (p.clubId !== clubId && p.loanFrom !== clubId)) continue;
    sum += weeklyWageFor(p, clubId);
  }
  return sum;
}

export function yearlyWages(players: Player[]): number {
  return players.reduce((sum, p) => sum + p.contract.wage, 0) * 52;
}

// ---------------------------------------------------------------------------
// Setting up a save
// ---------------------------------------------------------------------------

/** Fill in the finance fields the snapshot doesn't carry. Budgets from the snapshot stay for season one. */
export function initFinances(world: GameWorld): void {
  const wages0 = wageBills(world);
  for (const club of Object.values(world.clubs)) {
    const league = world.leagues.find((l) => l.id === club.leagueId);
    const f = club.finances;
    f.ownerWealth ??= OWNER_WEALTH[club.id] ?? 2;
    f.commercial ??= BRAND_COMMERCIAL[club.id] ?? commercialFromReputation(club.reputation, club.leagueId);
    f.tier ??= league?.tier ?? 1;
    f.ledger ??= emptyLedger(world.meta.season, f.balance);
    if (!f.plan && league && f.relegatedSeasonsAgo && !f.parachute) {
      const top = world.leagues.find((l) => l.country === league.country && l.tier === 1);
      if (top) resumeParachute(club, top, f.relegatedSeasonsAgo);
    }
    if (!f.plan && league) {
      // Europe this season: assume the best-known clubs in the league are the ones in it.
      const rank = [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation).indexOf(club.id) + 1;
      if (f.real && !f.tvExtra) calibrateToReal(club, league, rank);
      f.plan = revenuePlan(club, league, europeFor(rank, league));
      // Each club's cost structure, worked out so the first season roughly balances.
      const revenue = planTotal(f.plan, meritPayment(rank, league));
      const wages = wages0.get(club.id) ?? 0;
      const t = FINANCE_TUNING;
      if (f.debt && f.debt.amount > 0) f.debt.payment ??= debtPayment(f.debt.amount);
      const loans = f.debt?.payment ?? 0;
      f.costShare ??= clamp((revenue - wages - loans - 0.8 * f.transferBudget) / revenue, t.costShareMin, t.costShareMax);
      f.wageShare ??= clamp((wages * 1.05) / revenue, t.wageShareMin, t.wageShareMax);
      // From now on the board's forecast is the game's own revenue model, not the snapshot's figure.
      f.revenueBase = Math.round(revenue);
    }
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Day by day
// ---------------------------------------------------------------------------

/** Months in which TV, commercial and European money arrives: August to May. */
function isPayMonth(month: number): boolean {
  return month >= 8 || month <= 5;
}

/** Money for one game day: matchday income for today's home sides, and month-start payments. */
export function financeDay(world: GameWorld, date: string, played: Fixture[]): void {
  for (const f of played) {
    const club = world.clubs[f.homeId];
    const league = world.leagues.find((l) => l.id === f.competitionId);
    if (!club?.finances.ledger || !league) continue;
    const income = Math.round(matchdayPerGame(club, league));
    club.finances.ledger.income.matchday += income;
    club.finances.balance += income;
  }

  if (date.slice(8) === "01") monthStart(world, Number(date.slice(5, 7)));
}

/**
 * Pay the month-start money for every 1st of the month strictly after `from` and up to
 * `to`. The summer break jumps the calendar from late May to early August, and these
 * months still have wages to pay.
 */
export function financeSkippedDays(world: GameWorld, from: string, to: string): void {
  let y = Number(from.slice(0, 4));
  let mo = Number(from.slice(5, 7)) + 1;
  for (;;) {
    if (mo > 12) {
      mo = 1;
      y++;
    }
    const first = `${y}-${String(mo).padStart(2, "0")}-01`;
    if (first > to) break;
    monthStart(world, mo);
    mo++;
  }
}

function monthStart(world: GameWorld, month: number): void {
  const wages = wageBills(world);
  for (const club of Object.values(world.clubs)) {
    const f = club.finances;
    const l = f.ledger;
    if (!l) continue;
    const monthlyWages = Math.round((wages.get(club.id) ?? 0) / 12);
    const plan = f.plan;
    const revenue = plan ? planTotal(plan) : f.revenueBase;
    // The manager's wage is part of the running costs, shown on its own line.
    const manager = Math.round((world.managers?.[club.managerId ?? ""]?.contract?.wage ?? 0) / 12);
    const operating = Math.max(0, Math.round(operatingCosts(club, revenue) / 12) - manager);
    l.expenses.wages += monthlyWages;
    l.expenses.operating += operating;
    if (manager) l.expenses.manager = (l.expenses.manager ?? 0) + manager;
    f.balance -= monthlyWages + operating + manager;
    const loan = repayDebt(f);
    if (loan) {
      l.expenses.debt = (l.expenses.debt ?? 0) + loan;
      f.balance -= loan;
    }
    if (plan && isPayMonth(month)) {
      const tv = Math.round(plan.tv / 10);
      const commercial = Math.round(plan.commercial / 10);
      const europe = Math.round(plan.europe / 10);
      const parachute = Math.round(plan.parachute / 10);
      l.income.tv += tv;
      l.income.commercial += commercial;
      l.income.europe += europe;
      l.income.parachute += parachute;
      f.balance += tv + commercial + europe + parachute;
    }
  }
}

function wageBills(world: GameWorld): Map<string, number> {
  const bills = new Map<string, number>();
  for (const p of Object.values(world.players)) {
    if (!p.clubId || p.retired) continue;
    bills.set(p.clubId, (bills.get(p.clubId) ?? 0) + weeklyWageFor(p, p.clubId) * 52);
    if (p.loanFrom) bills.set(p.loanFrom, (bills.get(p.loanFrom) ?? 0) + weeklyWageFor(p, p.loanFrom) * 52);
  }
  return bills;
}

/** How much of a sale fee the board lets the club spend again (0 to 1). A club under a market
 *  restriction (fairplay.ts) spends the share the rules allow. */
export function reinvestShare(world: GameWorld, club: Club): number {
  const t = FINANCE_TUNING;
  const r = club.fairPlay?.restriction;
  if (r && r.season === world.meta.season) return r.reinvest;
  const f = club.finances;
  const base = t.reinvestByWealth[(f.ownerWealth ?? 2) - 1] ?? t.reinvestByWealth[1];
  if (f.balance < 0) return Math.min(base, t.reinvestInDebt);
  return Math.min(1, base + (f.balance > t.cashRichShare * f.revenueBase ? t.reinvestCashRich : 0));
}

/** Record a transfer fee: the buyer pays from cash and budget, the seller banks it and may reinvest part. */
export function bookTransfer(world: GameWorld, buyerId: string | null, sellerId: string | null, fee: number): void {
  const buyer = buyerId ? world.clubs[buyerId] : undefined;
  const seller = sellerId ? world.clubs[sellerId] : undefined;
  if (buyer?.finances.ledger) {
    buyer.finances.ledger.expenses.transfers += fee;
    buyer.finances.balance -= fee;
    buyer.finances.transferBudget = Math.max(0, buyer.finances.transferBudget - fee);
  }
  if (seller?.finances.ledger) {
    seller.finances.ledger.income.transfers += fee;
    seller.finances.balance += fee;
    // Boards let managers reinvest part of what they raise.
    seller.finances.transferBudget += Math.round(fee * reinvestShare(world, seller));
  }
}

// ---------------------------------------------------------------------------
// End of season: merit money, books, reputation, budgets
// ---------------------------------------------------------------------------

export interface BoardReport {
  clubId: string;
  finish: number;
  europe: RevenuePlan["europeCompetition"];
  revenueForecast: number;
  transferBudget: number;
  wageBudget: number;
  wagesNow: number;
  cuts: boolean;
  reputationChange: number;
}

/**
 * Runs in the summer after development (so the wage bill reflects retirements and
 * releases). Pays merit money, archives the ledger, moves reputation and commercial
 * income, and sets budgets for the new season.
 */
export function closeSeasonFinances(world: GameWorld, record: SeasonRecord): BoardReport[] {
  const t = FINANCE_TUNING;
  const next = seasonName(seasonStartYear(record.season) + 1);
  const wages = wageBills(world);
  const reports: BoardReport[] = [];

  for (const league of playedLeagues(world)) {
    const table: TableRow[] = record.tables[league.id] ?? [];
    // Reputation each finishing position "deserves": the reputations of the clubs that
    // played in this league this season, in order (promotion may already have moved some).
    const repByRank = table.map((r) => world.clubs[r.clubId]?.reputation ?? 50).sort((a, b) => b - a);
    const pot = austrianPot(world, league, record.season);

    table.forEach((row, i) => {
      const club = world.clubs[row.clubId];
      if (!club) return;
      const f = club.finances;
      const finish = i + 1;

      // Merit money closes the season's books.
      const merit = meritPayment(finish, league) + (pot.get(club.id) ?? 0);
      if (f.ledger) {
        f.ledger.income.merit += merit;
        f.balance += merit;
        club.financeHistory = [...(club.financeHistory ?? []), f.ledger].slice(-10);
      }

      // Reputation drifts towards the level of where the club finished.
      const before = club.reputation;
      const target = (repByRank[i] ?? before) + t.europeRep * europeanRun(world, record.season, club.id);
      const gap = target - before;
      const cushion = gap < 0 && (club.prestige ?? 0) > before ? t.reputationCushion : 1;
      const step = gap * t.reputationPull * cushion;
      let rep = before + (Math.abs(gap) >= 1 && Math.abs(step) < 1 ? Math.sign(gap) : step) + (finish === 1 ? t.championBonus : 0);
      rep = Math.max(1, Math.min(100, Math.round(rep)));
      club.reputation = rep;
      f.commercial = Math.round((f.commercial ?? commercialFromReputation(before, league.id)) * Math.exp(t.commercialPerRep * (rep - before)));

      // Parachute: one season used up (not the one that starts this summer).
      if (f.parachute?.fresh) delete f.parachute.fresh;
      else if (f.parachute) {
        const left = f.parachute.seasonsLeft - 1;
        const schedule = f.parachute.schedule;
        f.parachute = left > 0 ? { seasonsLeft: left, amount: schedule[schedule.length - left], schedule } : undefined;
      }

      // The board's plan for next season, in the division the club will play in. A club that
      // went up expects to finish near the bottom; one that came down expects to challenge.
      const nextLeague = world.leagues.find((l) => l.id === club.leagueId) ?? league;
      const moved = nextLeague.id !== league.id;
      const expectedFinish = !moved ? finish : nextLeague.tier < league.tier ? nextLeague.clubIds.length - 3 : 3;
      const europe = moved ? null : europeFor(finish, league);
      const plan = revenuePlan(club, nextLeague, europe);
      const expectedMerit = meritPayment(expectedFinish, nextLeague);
      const revenue = planTotal(plan, expectedMerit);
      const wagesNow = wages.get(club.id) ?? 0;
      const wealth = f.ownerWealth ?? 2;
      const surplus = revenue - operatingCosts(club, revenue) - wagesNow - (f.debt?.amount ? (f.debt.payment ?? 0) : 0);
      const cuts = f.balance < 0;
      let transferBudget = cuts
        ? t.ownerInvestment[wealth - 1] * 0.5
        : t.fromSurplus * Math.max(0, surplus) + t.fromBalance * Math.max(0, f.balance - t.reserveShare * revenue) + t.ownerInvestment[wealth - 1];
      transferBudget = Math.max(0, roundHalfMillion(transferBudget));
      const allowed = revenue * ((f.wageShare ?? 0.55) + t.wageSharePerWealth * (wealth - 2));
      const wageBudget = Math.round((cuts ? Math.min(allowed, wagesNow * 0.9) : allowed) / 52 / 1000) * 1000;

      if (f.ledger) f.ledger = emptyLedger(next, f.balance);
      if (t.ownerInvestment[wealth - 1] > 0 && !cuts && f.ledger) {
        // Owner money arrives as cash so the budget is backed by real funds.
        f.ledger.income.owner += t.ownerInvestment[wealth - 1];
        f.balance += t.ownerInvestment[wealth - 1];
      }
      // Computer clubs don't sit on cash: half of what is spare goes into the stadium,
      // training ground and academy, so balances stay at real-world levels over many seasons.
      const spare = f.balance - t.facilitiesReserve * revenue - transferBudget;
      if (club.id !== world.meta.userClubId && spare > 0 && f.ledger) {
        const invest = Math.round(t.facilitiesShare * spare);
        f.ledger.expenses.facilities = (f.ledger.expenses.facilities ?? 0) + invest;
        f.balance -= invest;
      }
      f.plan = plan;
      f.transferBudget = transferBudget;
      f.wageBudget = wageBudget;
      f.revenueBase = Math.round(revenue);
      reports.push({ clubId: club.id, finish, europe, revenueForecast: revenue, transferBudget, wageBudget, wagesNow, cuts, reputationChange: rep - before });
    });
  }

  const mine = reports.find((r) => r.clubId === world.meta.userClubId);
  if (mine) {
    // The user's budgets at the save's difficulty (difficulty.ts).
    applyBudgetDifficulty(world);
    const f = world.clubs[mine.clubId].finances;
    mine.transferBudget = f.transferBudget;
    mine.wageBudget = f.wageBudget;
    boardNews(world, mine, next);
  }
  return reports;
}

/** A club moved down a division (Phase 12): start parachute payments. */
export function startParachute(club: Club, fromLeague: League): void {
  const shares = PARACHUTE[fromLeague.country] ?? [];
  const base = LEAGUE_ECONOMY[fromLeague.id]?.tvBase ?? 0;
  if (!shares.length || !base) return;
  club.finances.parachute = { seasonsLeft: shares.length, amount: Math.round(base * shares[0]), schedule: shares.map((s) => Math.round(base * s)), fresh: true };
}

/** A club already relegated `seasonsAgo` seasons before the save starts: the payments it is due from now on. */
export function resumeParachute(club: Club, fromLeague: League, seasonsAgo: number): void {
  startParachute(club, fromLeague);
  const p = club.finances.parachute;
  if (!p) return;
  const left = p.schedule.length - (seasonsAgo - 1);
  club.finances.parachute = left > 0 ? { seasonsLeft: left, amount: p.schedule[seasonsAgo - 1], schedule: p.schedule } : undefined;
}

/** A one-off payment for a manager's contract: paid by `from` (to the manager, or to `to`, his
 *  old club, when he is poached). */
export function payCompensation(from: Club | null, to: Club | null, amount: number): void {
  if (amount <= 0) return;
  if (from) {
    from.finances.balance -= amount;
    const l = from.finances.ledger;
    if (l) l.expenses.compensation = (l.expenses.compensation ?? 0) + amount;
  }
  if (to) {
    to.finances.balance += amount;
    const l = to.finances.ledger;
    if (l) l.income.compensation = (l.income.compensation ?? 0) + amount;
  }
}

function roundHalfMillion(v: number): number {
  return Math.round(v / 500_000) * 500_000;
}

export function euros(v: number): string {
  const a = Math.abs(v);
  const s = a >= M ? `€${(a / M).toFixed(a >= 100 * M ? 0 : 1)}M` : `€${Math.round(a / 1000)}K`;
  return v < 0 ? `-${s}` : s;
}

const EUROPE_NAMES = { ucl: "Champions League", uel: "Europa League", uecl: "Conference League" } as const;

function boardNews(world: GameWorld, r: BoardReport, season: string): void {
  const club = world.clubs[r.clubId];
  const reasons: string[] = [`finishing ${ordinal(r.finish)}`];
  if (r.europe) reasons.push(`${EUROPE_NAMES[r.europe]} football`);
  if (r.reputationChange > 0) reasons.push("a growing reputation");
  if (r.reputationChange < 0) reasons.push("a slipping reputation");
  const over = r.wagesNow / 52 > r.wageBudget;
  const body = r.cuts
    ? `The board warns that ${club.name} are in the red (${euros(club.finances.balance)}). Wages must come down by about ${euros(Math.max(0, r.wagesNow / 52 - r.wageBudget))} a week, and only ${euros(r.transferBudget)} is available for transfers.`
    : `After ${reasons.join(", ")}, the board expects revenue of about ${euros(r.revenueForecast)} in ${season}. ` +
      `Transfer budget: ${euros(r.transferBudget)}. Wage budget: ${euros(r.wageBudget)} a week` +
      (over ? `, below the current bill of ${euros(r.wagesNow / 52)} a week, so the squad's wages need trimming.` : ".");
  postNews(world, {
    date: world.meta.date,
    category: "board",
    headline: r.cuts ? `Board orders cost cutting at ${club.shortName}` : `Board sets ${season} budgets: ${euros(r.transferBudget)} for transfers`,
    body,
    clubIds: [club.id],
    playerIds: [],
    importance: 3,
  });
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
