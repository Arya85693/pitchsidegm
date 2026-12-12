/**
 * Financial rules: what happens to a club that spends beyond its means.
 *
 * Every summer each club's closed season is checked against its country's rules, and
 * clubs in European competition also against UEFA's. The real rules (as of 2026/27, see
 * docs/Club Cycles and Financial Rules Report.md) and how the game applies them:
 *
 * - **England, Premier League: squad cost ratio (from 2026/27).** A small overspend pays a
 *   levy; a club past the "red threshold" loses points (6, plus 1 per £6.5M over). The
 *   allowance between the two shrinks when used and comes back 10 points a compliant season.
 * - **England, Championship: profit and sustainability (PSR).** Losses over three seasons
 *   above the limit cost points: about 3 plus 1 per £6.5M over (Everton, Forest, Leicester).
 * - **England: administration.** A club that runs out of money loses 12 points (9 in the
 *   Premier League), the way Derby, Wigan and Reading did.
 * - **UEFA: football earnings rule.** A club in Europe that loses more than €60M over three
 *   seasons (€90M if otherwise healthy) is fined, mostly as a suspended sum that becomes due
 *   if it breaks the rule again (Chelsea, Barcelona, Lyon, Villa in 2025).
 * - **Spain: LaLiga's squad cost limit.** A club over its limit can register signings only
 *   with a share of what it saves or raises (Barcelona's "1:1" problem).
 * - **Italy: the CLA ratio.** A club over the line may only sign if sales pay for it
 *   ("saldo zero"); owners can unblock it with fresh capital. Serie B clubs that miss
 *   wage or tax payments lose points (Brescia).
 * - **Germany: DFL licensing.** Clubs deep in the red whose position worsens lose 3 points;
 *   the new 70% squad cost rule brings fines from 2028/29.
 * - **France: the DNCG.** Wage supervision, then a ban on paid signings, then administrative
 *   relegation for a club that stays deep in the red (Bordeaux, Ajaccio; Lyon's was
 *   overturned on appeal).
 *
 * The game's revenue figures for some leagues are lower than the real ones, so the real
 * percentage thresholds would catch almost every Italian and French club on day one. The
 * checks therefore measure what a club actually lost on its own books (owner money doesn't
 * count as income; fees are spread over contracts) against limits in euros, which keeps
 * the rules' shape and catches the clubs that really overspend.
 *
 * Breaches come from behaviour: owners who fund spending the club can't afford (a hidden
 * gamble each summer, likelier at clubs with a record of it, after promotion, or when a big
 * club falls behind), wages locked in after a good spell, and lost income after relegation
 * or missing out on Europe. A club in trouble sells in the summer to raise money.
 */
import { seasonName, seasonStartYear } from "./calendar";
import { clubAmortisation } from "./fairplay-books";
import { planTotal, revenuePlan, type Ledger } from "./finance";
import { postNews } from "./news";
import { moveClub } from "./pyramid";
import { createRng, hashSeed, next } from "./rng";
import type { Club, FairPlayCheck, FairPlayState, League, Restriction } from "./types";
import type { GameWorld, SeasonRecord } from "./world";
import { isExternalClub, playedLeagues } from "./world";

const M = 1_000_000;

export const FAIRPLAY_TUNING = {
  /** Share of other costs the rules leave out (academy, women's team, stadium, community). */
  allowableShare: 0.15,
  /** Losses a season the rules accept (owner-funded), by country and tier. Premier League: £105M
   *  over three years; EFL: £13M a season; UEFA: €60M over three. */
  seasonLoss: { eng1: 40 * M, eng2: 15 * M } as Record<string, number>,
  /** Overspends smaller than this are rounding, not a breach. */
  minBreach: 2 * M,
  /** England, Premier League (squad cost ratio): the allowance before points, as a share of revenue. */
  scrAllowanceMax: 0.3,
  scrAllowanceRecovery: 0.1,
  scrPointsBase: 6,
  /** Euros over the limit per extra point (about £6.5M). */
  pointsPer: 7.5 * M,
  /** England, Championship (PSR): points start here. */
  psrPointsBase: 3,
  maxPoints: 15,
  /** Administration: cash below this share of revenue with no owner able to cover it. */
  adminCash: -0.5,
  adminPoints: { 1: 9, 2: 12 } as Record<number, number>,
  /** UEFA: losses allowed over three seasons, plus a little more for a club in good health. */
  uefaLoss: 60 * M,
  uefaHealthy: 30 * M,
  /** UEFA fine: this share of the excess, at most `uefaFineMax`; `uefaPayNow` of it now, the rest suspended. */
  uefaFineShare: 0.3,
  uefaFineMax: 80 * M,
  uefaPayNow: 0.25,
  /** UEFA squad cost rule (70% of revenue): a club in Europe whose season's loss passes
   *  `overLine` of revenue pays this share of the excess, at most `uefaSquadFineMax`
   *  (Villa €22.5M, Strasbourg €25M, Chelsea €3M, Forest €2.5M in 2026). */
  uefaSquadFineShare: 0.15,
  uefaSquadFineMax: 25 * M,
  /** Spain, Italy, France: a season's loss beyond this share of revenue puts a club over the line. */
  overLine: 0.05,
  /** Spain: share of sale fees a club over its limit may spend (20% from 2025). */
  laligaReinvest: 0.2,
  /** Italy, second tier: cash this far below revenue means missed wage and tax payments. */
  italyMissedPayments: -0.3,
  italyPoints: 4,
  /** Germany: licence points when cash is this far below revenue and getting worse. */
  germanyLicenceCash: -0.2,
  germanyPoints: 3,
  /** Germany: the 70% squad cost rule has fines from this season (start year). */
  germanyFinesFrom: 2028,
  germanyFineShare: 0.1,
  /** France (DNCG): supervision below 0 cash or a season's loss beyond 10% of revenue; a paid-signing
   *  ban below -25%; administrative relegation for a top-flight club already banned and below -40%. */
  dncgLoss: 0.1,
  dncgBan: -0.25,
  dncgRelegation: -0.4,
  /** Owners' gamble: chance a summer that the board spends money it doesn't have. */
  gambleBase: 0.04,
  gambleSpender: 0.45,
  gamblePromoted: 0.15,
  gambleFallen: 0.12,
  /** Size of a gamble: the transfer budget is raised by this share of revenue, between the two. */
  gambleShare: [0.15, 0.45] as [number, number],
  /** Wage budget raised by this share in a gamble. */
  gambleWages: 0.12,
  /** A club whose books are heading for a breach must raise this share of the gap through sales. */
  sellShare: 1,
};

/**
 * Clubs with a recent record of spending beyond their means, from the real cases: UEFA
 * settlements (Chelsea, Barcelona, Lyon, Villa, Juventus, Newcastle, Strasbourg, Roma),
 * Premier League points (Forest), big losses (Manchester United, Wrexham, Birmingham),
 * DNCG supervision (Marseille, Lyon) and owner-funded projects (Como, Paris FC).
 */
const SPENDERS = new Set([
  "c8455", // Chelsea
  "c10252", // Aston Villa
  "c10261", // Newcastle United
  "c10203", // Nottingham Forest
  "c10260", // Manchester United
  "c8634", // Barcelona
  "c9885", // Juventus
  "c8686", // Roma
  "c10171", // Como
  "c9848", // Strasbourg
  "c9748", // Lyon
  "c8592", // Marseille
  "c6379", // Paris FC
  "c9841", // Wrexham
  "c8658", // Birmingham City
]);

function rand(...parts: (string | number)[]): number {
  return next(createRng(hashSeed(...parts)));
}

function state(club: Club): FairPlayState {
  return (club.fairPlay ??= { checks: [] });
}

/** Football revenue on a closed ledger: everything but fees and owner money. */
export function footballRevenue(l: Ledger): number {
  const i = l.income;
  return i.tv + i.merit + i.europe + i.matchday + i.commercial + i.parachute;
}

/** A season's result on the rules' books. */
export function rulesResult(l: Ledger, amortised: number): { revenue: number; squadCost: number; saleProfit: number; result: number } {
  const revenue = footballRevenue(l);
  const saleProfit = l.saleProfit ?? 0;
  const squadCost = l.expenses.wages + (l.expenses.manager ?? 0) + amortised;
  const result = revenue + saleProfit - squadCost - l.expenses.operating * (1 - FAIRPLAY_TUNING.allowableShare);
  return { revenue, squadCost, saleProfit, result };
}

/** The market restriction a club is under this season, if any. */
export function restrictionOf(club: Club, season: string): FairPlayState["restriction"] {
  const r = club.fairPlay?.restriction;
  return r && r.season === season ? r : null;
}

function charge(club: Club, amount: number): void {
  const f = club.finances;
  f.balance -= amount;
  if (f.ledger) f.ledger.expenses.fines = (f.ledger.expenses.fines ?? 0) + amount;
}

function euros(v: number): string {
  return Math.abs(v) >= M ? `€${(v / M).toFixed(1).replace(/\.0$/, "")}M` : `€${Math.round(v / 1000)}K`;
}

function news(world: GameWorld, club: Club, headline: string, body: string, bigStory: boolean): void {
  const user = club.id === world.meta.userClubId;
  postNews(world, {
    date: world.meta.date,
    category: "board",
    headline,
    body,
    clubIds: [club.id],
    playerIds: [],
    importance: user ? 3 : bigStory ? 2 : 1,
  });
}

/** Seasons in the three-year window that still count (after any earlier punishment). */
function window(st: FairPlayState): FairPlayCheck[] {
  return st.checks.slice(-3).filter((c) => !st.countFrom || c.season >= st.countFrom);
}

/**
 * Season end, after the books close and before next season's fixtures: check every club,
 * apply sanctions for next season, and let some boards gamble.
 */
export function fairPlayReview(world: GameWorld, record: SeasonRecord): FairPlayCheck[] {
  const year = seasonStartYear(record.season);
  const nextSeason = seasonName(year + 1);
  const out: FairPlayCheck[] = [];

  for (const league of playedLeagues(world)) {
    const table = record.tables[league.id] ?? [];
    for (const row of table) {
      const club = world.clubs[row.clubId];
      const ledger = club?.financeHistory?.[club.financeHistory.length - 1];
      if (!club || !ledger || ledger.season !== record.season) continue;
      const st = state(club);
      const figures = rulesResult(ledger, clubAmortisation(world, club.id, year));
      const check: FairPlayCheck = { season: record.season, leagueId: league.id, ...figures, outcome: "Within the rules" };
      st.checks = [...st.checks, check].slice(-6);
      const playedEurope = ledger.income.europe > 0;

      if (league.country === "ENG") england(world, club, league, st, check, year);
      else if (league.country === "ESP") spain(world, club, st, check, nextSeason);
      else if (league.country === "ITA") italy(world, club, league, st, check, nextSeason);
      else if (league.country === "GER") germany(world, club, check, year);
      else if (league.country === "FRA") france(world, club, league, st, check, record, nextSeason);
      if (playedEurope) uefa(world, club, st, check);
      out.push(check);
    }
  }
  for (const club of Object.values(world.clubs)) {
    if (isExternalClub(world, club.id)) continue;
    gamble(world, club, record, nextSeason);
    mustSell(world, club);
  }
  // If the summer window already opened, let clubs look at their squads again with the new budgets.
  delete world.lastSquadReview;
  return out;
}

function deduct(club: Club, points: number): void {
  club.pointsAdjustment -= points;
}

function england(world: GameWorld, club: Club, league: League, st: FairPlayState, c: FairPlayCheck, year: number): void {
  const t = FAIRPLAY_TUNING;
  const f = club.finances;
  // Administration first: a club that can't pay its debts, with no owner to cover them.
  if (f.balance < t.adminCash * Math.max(c.revenue, 1) && (f.ownerWealth ?? 2) <= 2 && st.administration !== c.season) {
    const points = t.adminPoints[league.tier] ?? 12;
    deduct(club, points);
    st.administration = c.season;
    f.balance = 0; // creditors take what they can get
    f.wageBudget = Math.round(f.wageBudget * 0.8);
    c.outcome = `Administration: ${points}-point deduction`;
    c.points = points;
    news(world, club, `${club.shortName} enter administration`, `${club.name} have run out of money and enter administration. They start next season on -${points} points and must cut their wage bill.`, true);
    return;
  }
  if (league.tier === 1) {
    // Squad cost ratio: a levy for a small overspend, points beyond the allowance.
    const limit = t.seasonLoss.eng1;
    const over = -c.result - limit;
    const allowance = st.allowance ?? t.scrAllowanceMax;
    const room = allowance * Math.max(c.revenue, 1);
    if (over < t.minBreach) {
      if (over <= 0) st.allowance = Math.min(t.scrAllowanceMax, allowance + t.scrAllowanceRecovery);
      return;
    }
    if (over <= room) {
      const levy = Math.round(over * (over / Math.max(c.revenue, 1)));
      charge(club, levy);
      st.allowance = Math.max(0, allowance - over / Math.max(c.revenue, 1));
      c.outcome = `Over the squad cost limit: ${euros(levy)} levy`;
      c.fine = levy;
      news(world, club, `${club.shortName} pay a levy for overspending`, `${club.name} spent ${euros(over)} more on their squad than the Premier League's rules allow and pay a ${euros(levy)} levy. Do it again and the allowance runs out.`, false);
      return;
    }
    const points = Math.min(t.maxPoints, t.scrPointsBase + Math.floor((over - room) / t.pointsPer));
    deduct(club, points);
    st.allowance = 0;
    c.outcome = `Past the red threshold: ${points}-point deduction`;
    c.points = points;
    news(world, club, `${club.shortName} docked ${points} points for breaking spending rules`, `${club.name} went ${euros(over - room)} past the Premier League's red threshold for squad costs. They start next season on -${points} points.`, true);
    return;
  }
  // Championship: profit and sustainability over three seasons.
  const seasons = window(st);
  const tierOf = (id: string) => world.leagues.find((l) => l.id === id)?.tier ?? 2;
  // A three-year window: seasons before the save began (or already punished) count as
  // break-even, with a Championship season's allowance.
  const limit = seasons.reduce((n, s) => n + (tierOf(s.leagueId) === 1 ? t.seasonLoss.eng1 : t.seasonLoss.eng2), 0) + (3 - seasons.length) * t.seasonLoss.eng2;
  const loss = -seasons.reduce((n, s) => n + s.result, 0);
  const over = loss - limit;
  if (over <= 0) return;
  const points = Math.min(t.maxPoints, t.psrPointsBase + Math.floor(over / t.pointsPer));
  deduct(club, points);
  st.countFrom = seasonName(year + 1);
  c.outcome = `Broke the three-year loss limit: ${points}-point deduction`;
  c.points = points;
  news(world, club, `${club.shortName} docked ${points} points for breaching PSR`, `${club.name} lost ${euros(loss)} over ${seasons.length} season${seasons.length === 1 ? "" : "s"}, ${euros(over)} more than the EFL allows. They start next season on -${points} points.`, true);
}

function uefa(world: GameWorld, club: Club, st: FairPlayState, c: FairPlayCheck): void {
  const t = FAIRPLAY_TUNING;
  // Squad cost rule: one season, spending too much of revenue on the squad.
  const squadOver = -c.result - t.overLine * c.revenue;
  if (squadOver >= t.minBreach) {
    const fine = Math.min(t.uefaSquadFineMax, Math.round(squadOver * t.uefaSquadFineShare));
    charge(club, fine);
    c.fine = (c.fine ?? 0) + fine;
    c.outcome = c.outcome === "Within the rules" ? `UEFA squad cost fine: ${euros(fine)}` : `${c.outcome}; UEFA squad cost fine ${euros(fine)}`;
    news(world, club, `UEFA fine ${club.shortName} ${euros(fine)} over squad costs`, `${club.name} spent too much of their revenue on wages and transfer costs for a club in European competition. UEFA have fined them ${euros(fine)}.`, false);
  }
  // Football earnings rule: losses over three seasons.
  const seasons = st.checks.slice(-3);
  const loss = -seasons.reduce((n, s) => n + s.result, 0);
  const limit = t.uefaLoss + (club.finances.balance > 0 ? t.uefaHealthy : 0);
  const over = loss - limit;
  if (over <= 0) return;
  const total = Math.min(t.uefaFineMax, Math.round(over * t.uefaFineShare));
  const now = Math.round(total * t.uefaPayNow) + (st.suspendedFine ?? 0);
  charge(club, now);
  st.suspendedFine = total - Math.round(total * t.uefaPayNow);
  c.fine = (c.fine ?? 0) + now;
  c.outcome = c.outcome === "Within the rules" ? `UEFA earnings fine: ${euros(now)} now, ${euros(st.suspendedFine)} suspended` : `${c.outcome}; UEFA earnings fine ${euros(now)}`;
  news(world, club, `UEFA fine ${club.shortName} ${euros(now)}`, `${club.name} lost ${euros(loss)} over three seasons, past UEFA's limit. They pay ${euros(now)} now; another ${euros(st.suspendedFine)} falls due if they break the rule again.`, false);
}

function restrict(world: GameWorld, club: Club, st: FairPlayState, kind: Restriction, season: string, reinvest: number, headline: string, body: string): void {
  const f = club.finances;
  st.restriction = { kind, season, reinvest };
  f.transferBudget = 0;
  // No raises: the wage budget can't grow past what the club pays now.
  f.wageBudget = Math.min(f.wageBudget, Math.round(currentWages(world, club.id) / 52 / 1000) * 1000);
  news(world, club, headline, body, true);
}

function currentWages(world: GameWorld, clubId: string): number {
  let w = 0;
  for (const p of Object.values(world.players)) if (p.clubId === clubId && !p.retired) w += p.contract.wage * 52;
  return w;
}

function spain(world: GameWorld, club: Club, st: FairPlayState, c: FairPlayCheck, nextSeason: string): void {
  const t = FAIRPLAY_TUNING;
  if (c.result >= -t.overLine * c.revenue && club.finances.balance >= 0) return;
  c.outcome = "Over LaLiga's squad cost limit: signings restricted";
  restrict(world, club, st, "laliga-limit", nextSeason, t.laligaReinvest,
    `${club.shortName} over LaLiga's spending limit`,
    `LaLiga have cut ${club.name}'s squad cost limit after a ${euros(-c.result)} loss. Next season they can register new signings only with ${Math.round(t.laligaReinvest * 100)}% of what they raise from sales, and can't raise the wage bill.`);
}

function italy(world: GameWorld, club: Club, league: League, st: FairPlayState, c: FairPlayCheck, nextSeason: string): void {
  const t = FAIRPLAY_TUNING;
  const f = club.finances;
  if (league.tier === 2 && f.balance < t.italyMissedPayments * Math.max(c.revenue, 1)) {
    deduct(club, t.italyPoints);
    c.points = t.italyPoints;
    c.outcome = `Missed wage and tax payments: ${t.italyPoints}-point deduction`;
    news(world, club, `${club.shortName} docked ${t.italyPoints} points`, `${club.name} missed wage and tax payments and start next season on -${t.italyPoints} points.`, true);
  }
  if (c.result >= -t.overLine * c.revenue) return;
  if ((f.ownerWealth ?? 2) >= 4) {
    // Owners can unblock the market by putting in capital to cover the loss.
    const injection = Math.round(-c.result);
    f.balance += injection;
    if (f.ledger) f.ledger.income.owner += injection;
    c.outcome = `Over the CLA line; owners put in ${euros(injection)} to keep the market open`;
    return;
  }
  c.outcome = (c.points ? `${c.outcome}; ` : "") + "Over the CLA line: saldo zero";
  restrict(world, club, st, "saldo-zero", nextSeason, 1,
    `${club.shortName} on "saldo zero"`,
    `${club.name}'s wages and amortisation are over the federation's line. Next season every signing must be paid for by a sale ("saldo zero"), and no player can get a raise.`);
}

function germany(world: GameWorld, club: Club, c: FairPlayCheck, year: number): void {
  const t = FAIRPLAY_TUNING;
  const f = club.finances;
  const before = club.financeHistory?.[club.financeHistory.length - 1]?.openingBalance ?? f.balance;
  if (f.balance < t.germanyLicenceCash * Math.max(c.revenue, 1) && f.balance < before) {
    deduct(club, t.germanyPoints);
    c.points = t.germanyPoints;
    c.outcome = `Licence condition missed: ${t.germanyPoints}-point deduction`;
    news(world, club, `${club.shortName} docked ${t.germanyPoints} points by the DFL`, `${club.name}'s finances got worse again and broke a licence condition. They start next season on -${t.germanyPoints} points.`, true);
  }
  if (year + 1 >= t.germanyFinesFrom && c.result < -t.overLine * c.revenue) {
    const fine = Math.round(-c.result * t.germanyFineShare);
    charge(club, fine);
    c.fine = fine;
    c.outcome = (c.points ? `${c.outcome}; ` : "") + `Over the 70% squad cost line: ${euros(fine)} fine`;
  }
}

function france(world: GameWorld, club: Club, league: League, st: FairPlayState, c: FairPlayCheck, record: SeasonRecord, nextSeason: string): void {
  const t = FAIRPLAY_TUNING;
  const f = club.finances;
  const rev = Math.max(c.revenue, 1);
  // Owners who can guarantee the debts count towards the club's position.
  const guarantee = (f.ownerWealth ?? 2) >= 4 ? rev * 0.3 : 0;
  const cash = f.balance + guarantee;
  const wasBanned = st.restriction?.kind === "dncg-ban" && st.restriction.season === record.season;
  if (wasBanned && cash < t.dncgRelegation * rev && league.tier === 1 && club.leagueId === league.id) {
    if (administrativeRelegation(world, club, league, record)) {
      c.outcome = "DNCG: administrative relegation";
      st.restriction = { kind: "dncg-ban", season: nextSeason, reinvest: 0.5 };
      club.transferBanUntil = `${seasonStartYear(nextSeason)}-12-31`;
      return;
    }
  }
  if (cash < t.dncgBan * rev) {
    c.outcome = "DNCG: ban on paid signings";
    club.transferBanUntil = `${seasonStartYear(nextSeason) + 1}-05-31`;
    restrict(world, club, st, "dncg-ban", nextSeason, 0.5,
      `DNCG ban ${club.shortName} from paying for signings`,
      `France's financial watchdog has banned ${club.name} from paying fees next season after a ${euros(-c.result)} loss left them ${euros(-f.balance)} in the red. Another bad year could mean administrative relegation.`);
    return;
  }
  if (cash < 0 || c.result < -t.dncgLoss * rev) {
    c.outcome = "DNCG: wages and fees under supervision";
    restrict(world, club, st, "dncg-supervision", nextSeason, 0.5,
      `DNCG put ${club.shortName}'s spending under supervision`,
      `France's financial watchdog will supervise ${club.name}'s wage bill and transfer fees next season: no raises, and only half of what they raise from sales can be spent.`);
  }
}

/** France: the DNCG sends a club down; the best-placed relegated club is reprieved. */
function administrativeRelegation(world: GameWorld, club: Club, top: League, record: SeasonRecord): boolean {
  const second = world.leagues.find((l) => l.country === top.country && l.tier === 2);
  if (!second) return false;
  const reprieved = (record.moves ?? []).filter((m) => m.from === top.id && m.to === second.id).map((m) => m.clubId)
    .sort((a, b) => (record.tables[top.id] ?? []).findIndex((r) => r.clubId === a) - (record.tables[top.id] ?? []).findIndex((r) => r.clubId === b))[0];
  moveClub(world, club.id, top, second);
  if (reprieved) {
    moveClub(world, reprieved, second, top);
    const back = world.clubs[reprieved];
    delete back.finances.parachute;
    back.finances.plan = revenuePlan(back, top, null);
  }
  club.finances.plan = revenuePlan(club, second, null);
  club.finances.revenueBase = Math.round(planTotal(club.finances.plan));
  news(world, club, `${club.shortName} relegated by the DNCG`, `France's financial watchdog has relegated ${club.name} to ${second.name} for failing to fix their finances${reprieved ? `. ${world.clubs[reprieved].name} stay up in their place` : ""}.`, true);
  return true;
}

/**
 * Some boards spend money they don't have: a bigger transfer and wage budget this summer,
 * backed by loans rather than cash. Likelier at clubs with a record of it, just after
 * promotion, and at a wealthy club that has fallen behind where it thinks it belongs.
 */
function gamble(world: GameWorld, club: Club, record: SeasonRecord, nextSeason: string): void {
  const t = FAIRPLAY_TUNING;
  const f = club.finances;
  if (restrictionOf(club, nextSeason) || (club.transferBanUntil && club.transferBanUntil >= `${seasonStartYear(nextSeason)}-09-01`)) return;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  if (!league) return;
  const promoted = league.tier === 1 && (record.moves ?? []).some((m) => m.clubId === club.id && m.to === league.id);
  const table = record.tables[league.id] ?? [];
  const finish = table.findIndex((r) => r.clubId === club.id) + 1;
  const repRank = [...league.clubIds].sort((a, b) => world.clubs[b].reputation - world.clubs[a].reputation).indexOf(club.id) + 1;
  const fallen = finish > 0 && finish - repRank >= 4 && (f.ownerWealth ?? 2) >= 3;
  const chance = t.gambleBase + (SPENDERS.has(club.id) ? t.gambleSpender : 0) + (promoted ? t.gamblePromoted : 0) + (fallen ? t.gambleFallen : 0);
  if (rand(world.meta.seed, "gamble", club.id, nextSeason) >= chance) return;
  const share = t.gambleShare[0] + (t.gambleShare[1] - t.gambleShare[0]) * rand(world.meta.seed, "gamble-size", club.id, nextSeason);
  const extra = Math.round((f.revenueBase * share) / 500_000) * 500_000;
  if (extra <= 0) return;
  f.transferBudget += extra;
  f.wageBudget = Math.round((f.wageBudget * (1 + t.gambleWages)) / 1000) * 1000;
  state(club).gamble = nextSeason;
  if (club.id === world.meta.userClubId) {
    news(world, club, "The owners will back you in the market", `The board have arranged ${euros(extra)} of extra transfer money and room for higher wages, borrowed against future income. Spend it and the club's losses could break the financial rules.`, true);
  } else if (league.tier === 1) {
    news(world, club, `${club.shortName}'s owners open the chequebook`, `${club.name}'s owners are ready to borrow to strengthen the squad this summer.`, false);
  }
}

/**
 * A club whose books are heading for a breach this coming season trims its spending and
 * looks to sell: academy players and players bought cheaply bring "pure profit".
 */
function mustSell(world: GameWorld, club: Club): void {
  const st = club.fairPlay;
  if (!st || club.id === world.meta.userClubId) return;
  const last = st.checks[st.checks.length - 1];
  if (!last) return;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const limit = league?.country === "ENG" ? (league.tier === 1 ? FAIRPLAY_TUNING.seasonLoss.eng1 : FAIRPLAY_TUNING.seasonLoss.eng2) : FAIRPLAY_TUNING.overLine * last.revenue;
  const gap = -last.result - limit;
  if (gap <= 0) {
    st.sell = 0;
    return;
  }
  st.sell = Math.round(gap * FAIRPLAY_TUNING.sellShare);
  club.finances.transferBudget = Math.max(0, club.finances.transferBudget - gap);
}

/** The rules a club plays under, in a sentence each (for the Finances screen). */
export function rulesFor(world: GameWorld, club: Club): string[] {
  const t = FAIRPLAY_TUNING;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const out: string[] = [];
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  if (league?.country === "ENG" && league.tier === 1)
    out.push(`Premier League squad cost rules: losses up to ${euros(t.seasonLoss.eng1)} a season are allowed. Beyond that the club pays a levy, and past the red line (an allowance of up to ${pct(t.scrAllowanceMax)} of revenue) it loses points: ${t.scrPointsBase}, plus 1 per ${euros(t.pointsPer)}.`);
  else if (league?.country === "ENG")
    out.push(`EFL profit and sustainability rules: losses up to ${euros(t.seasonLoss.eng2)} a season (${euros(t.seasonLoss.eng1)} for Premier League seasons), added up over three seasons. Beyond that the club loses points: ${t.psrPointsBase}, plus 1 per ${euros(t.pointsPer)}.`);
  else if (league?.country === "ESP")
    out.push(`LaLiga's squad cost limit: a loss of more than ${pct(t.overLine)} of revenue, or a negative balance, means next season's signings can only be paid with ${pct(t.laligaReinvest)} of what the club raises from sales.`);
  else if (league?.country === "ITA")
    out.push(`The Italian federation's squad cost line: a loss of more than ${pct(t.overLine)} of revenue means "saldo zero" next season (every signing paid for by a sale), unless the owners put in capital.${league.tier === 2 ? " Serie B clubs that can't pay wages and taxes lose points." : ""}`);
  else if (league?.country === "GER")
    out.push(`DFL licensing: a club deep in the red whose position gets worse loses ${t.germanyPoints} points. The new 70% squad cost rule brings fines from ${t.germanyFinesFrom}/${t.germanyFinesFrom + 1}.`);
  else if (league?.country === "FRA")
    out.push(`The DNCG watches cash and losses: supervision of wages and fees for a club in the red, a ban on paid signings for one deep in it, and administrative relegation if it doesn't recover.`);
  if (club.finances.plan?.europeCompetition)
    out.push(`UEFA: a season's loss of more than ${pct(t.overLine)} of revenue breaks the squad cost rule (a fine of ${pct(t.uefaSquadFineShare)} of the excess). Losses over three seasons of more than ${euros(t.uefaLoss)} (${euros(t.uefaLoss + t.uefaHealthy)} with cash in the bank) bring a bigger fine, mostly suspended until a second breach.`);
  out.push("Owner money doesn't count as income; fees count spread over each contract; profit on sales counts.");
  return out;
}

/** This season so far on the rules' books (amortisation counted for the months gone). */
export function seasonSoFar(world: GameWorld, club: Club): ReturnType<typeof rulesResult> | null {
  const l = club.finances.ledger;
  if (!l) return null;
  const year = seasonStartYear(world.meta.season);
  const month = Number(world.meta.date.slice(5, 7));
  const months = Math.max(0, Math.min(12, (Number(world.meta.date.slice(0, 4)) - year) * 12 + month - 6));
  return rulesResult(l, (clubAmortisation(world, club.id, year) * months) / 12);
}
