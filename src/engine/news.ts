/**
 * The news desk. Everything that ends up on the News page goes through `postNews`, and
 * this module also writes the stories a sports site would: match reports, injury news,
 * and Monday round-ups for the user's league.
 *
 * Rules of thumb for importance (the front page picks its lead by importance, then date):
 *   3 = lead-story material (a thrashing, a hat-trick, a long injury to a key player)
 *   2 = normal story about the user's club or a round-up
 *   1 = background story from elsewhere in the league
 */
import { addDays, weekday } from "./calendar";
import { overall } from "./ratings";
import { buildTable } from "./table";
import { splitOption, tiebreakOf } from "./formats";
import type { Fixture, MatchEvent, MatchResult, NewsItem, Player, TableRow } from "./types";
import type { GameWorld } from "./world";
import { newId } from "./world";

export const NEWS_TUNING = {
  /** Oldest stories drop off after this many. */
  maxItems: 600,
  /** User players out for at least this many days get a story. */
  userInjuryDays: 7,
  /** Players elsewhere in the league this good, out this long, get a story too. */
  starOverall: 84,
  starInjuryDays: 21,
  /** A win by this many goals counts as a thrashing. */
  thrashingMargin: 3,
  /** A goal from this minute on that decides a one-goal game is a late winner. */
  lateMinute: 85,
  /** Other league matches make the news when the loser's reputation is this much higher. */
  upsetGap: 12,
  /** ...or when both sides start the day in the top this-many places. */
  bigClashTop: 4,
  /** ...once every club has played at least this many league games. */
  clashMinPlayed: 5,
  /** ...or when this many goals go in. */
  goalFest: 6,
};

/** The one place news is written. Newest first; the oldest fall off the end. */
export function postNews(world: GameWorld, item: Omit<NewsItem, "id">): NewsItem {
  const full: NewsItem = { id: newId(world, "n"), ...item };
  world.news.unshift(full);
  if (world.news.length > NEWS_TUNING.maxItems) world.news.length = NEWS_TUNING.maxItems;
  return full;
}

// ---------------------------------------------------------------------------
// Match reports
// ---------------------------------------------------------------------------

const GOAL_TYPES = new Set(["goal", "penalty_goal", "own_goal"]);

/** The side a goal counts for (an own goal counts for the other team). */
function goalSide(e: MatchEvent): "home" | "away" | null {
  if (!e.side) return null;
  if (e.type === "own_goal") return e.side === "home" ? "away" : "home";
  return e.side;
}

function minuteText(e: MatchEvent): string {
  return e.addedTime ? `${e.minute}+${e.addedTime}'` : `${e.minute}'`;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

/** The league table as it stands, optionally counting only fixtures before a date. */
export function tableFor(world: GameWorld, leagueId: string, beforeDate?: string): TableRow[] {
  const league = world.leagues.find((l) => l.id === leagueId);
  if (!league) return [];
  const adjustments: Record<string, number> = {};
  for (const id of league.clubIds) adjustments[id] = world.clubs[id]?.pointsAdjustment ?? 0;
  const fixtures = world.fixtures.filter(
    (f) => f.competitionId === leagueId && (!beforeDate || f.date < beforeDate),
  );
  return buildTable(league.clubIds, fixtures, { adjustments, tiebreak: tiebreakOf(league), split: splitOption(league, world.meta.season) });
}

/** What made a match notable, worked out from its events. */
export interface MatchStory {
  winner: "home" | "away" | null;
  margin: number;
  hatTrick: Player | null;
  lateWinner: { player: Player; minute: string } | null;
  comeback: boolean;
  playerOfMatch: { player: Player; rating: number } | null;
  scorers: { home: string[]; away: string[] };
}

export function readMatch(world: GameWorld, result: MatchResult): MatchStory {
  const goals = result.events.filter((e) => GOAL_TYPES.has(e.type));
  const winner = result.homeGoals > result.awayGoals ? "home" : result.awayGoals > result.homeGoals ? "away" : null;
  const margin = Math.abs(result.homeGoals - result.awayGoals);

  // Hat-tricks: three goals by one player (own goals don't count).
  const perPlayer = new Map<string, number>();
  for (const g of goals) if (g.type !== "own_goal" && g.playerId) perPlayer.set(g.playerId, (perPlayer.get(g.playerId) ?? 0) + 1);
  const hatId = [...perPlayer].find(([, n]) => n >= 3)?.[0];

  // Comeback and late winner: replay the score goal by goal.
  let h = 0;
  let a = 0;
  let winnerTrailed = false;
  let lateWinner: MatchStory["lateWinner"] = null;
  for (const g of goals) {
    const side = goalSide(g);
    if (side === "home") h++;
    else if (side === "away") a++;
    if (winner === "home" && a > h) winnerTrailed = true;
    if (winner === "away" && h > a) winnerTrailed = true;
    const decisive =
      winner !== null && side === winner && margin === 1 &&
      (winner === "home" ? h === result.homeGoals : a === result.awayGoals);
    if (decisive && g.minute >= NEWS_TUNING.lateMinute && g.type !== "own_goal" && g.playerId) {
      const p = world.players[g.playerId];
      if (p) lateWinner = { player: p, minute: minuteText(g) };
    }
  }

  const best = [...result.players].filter((l) => l.minutes > 0).sort((x, y) => y.rating - x.rating)[0];
  const pom = best && world.players[best.playerId] ? { player: world.players[best.playerId], rating: best.rating } : null;

  const scorers = { home: [] as string[], away: [] as string[] };
  for (const g of goals) {
    const side = goalSide(g);
    if (!side) continue;
    const name = world.players[g.playerId ?? ""]?.name ?? "Unknown";
    const tag = g.type === "own_goal" ? " (og)" : g.type === "penalty_goal" ? " (pen)" : "";
    scorers[side].push(`${name} ${minuteText(g)}${tag}`);
  }

  return {
    winner, margin,
    hatTrick: hatId ? world.players[hatId] ?? null : null,
    lateWinner,
    comeback: winnerTrailed,
    playerOfMatch: pom,
    scorers,
  };
}

function scoreLine(world: GameWorld, fixture: Fixture, result: MatchResult): string {
  const home = world.clubs[fixture.homeId];
  const away = world.clubs[fixture.awayId];
  return `${home.name} ${result.homeGoals}-${result.awayGoals} ${away.name}`;
}

function scorersText(world: GameWorld, fixture: Fixture, story: MatchStory): string {
  const home = world.clubs[fixture.homeId];
  const away = world.clubs[fixture.awayId];
  const parts: string[] = [];
  if (story.scorers.home.length) parts.push(`${home.shortName}: ${story.scorers.home.join(", ")}`);
  if (story.scorers.away.length) parts.push(`${away.shortName}: ${story.scorers.away.join(", ")}`);
  return parts.length ? `Scorers — ${parts.join("; ")}.` : "Neither side found a way through.";
}

/**
 * Report on the user's own match: a headline that fits what happened, then the score,
 * scorers, player of the match, the numbers, and where it leaves the table.
 */
export function userMatchReport(world: GameWorld, fixture: Fixture, result: MatchResult): void {
  const t = NEWS_TUNING;
  const userId = world.meta.userClubId;
  const userSide = fixture.homeId === userId ? "home" : "away";
  const us = world.clubs[userId];
  const them = world.clubs[userSide === "home" ? fixture.awayId : fixture.homeId];
  if (!us || !them) return;
  const story = readMatch(world, result);
  const ourGoals = userSide === "home" ? result.homeGoals : result.awayGoals;
  const theirGoals = userSide === "home" ? result.awayGoals : result.homeGoals;
  const won = story.winner === userSide;
  const lost = story.winner !== null && !won;
  const score = `${Math.max(ourGoals, theirGoals)}-${Math.min(ourGoals, theirGoals)}`;

  let headline: string;
  let importance: NewsItem["importance"] = 2;
  if (story.hatTrick && story.winner && world.players[story.hatTrick.id]?.clubId === (story.winner === "home" ? fixture.homeId : fixture.awayId)) {
    const loser = story.winner === userSide ? them : us;
    headline = `${story.hatTrick.name} hat-trick sinks ${loser.name}`;
    importance = 3;
  } else if (won && story.margin >= t.thrashingMargin) {
    headline = `${us.name} thrash ${them.name} ${score}`;
    importance = 3;
  } else if (lost && story.margin >= t.thrashingMargin) {
    headline = `${them.name} hammer sorry ${us.name} ${score}`;
    importance = 3;
  } else if (story.lateWinner && story.winner) {
    const winners = won ? us : them;
    const losers = won ? them : us;
    headline = `Late ${story.lateWinner.player.name} winner gives ${winners.name} victory over ${losers.name}`;
  } else if (story.comeback && story.winner) {
    const winners = won ? us : them;
    const losers = won ? them : us;
    headline = `${winners.name} come from behind to beat ${losers.name} ${score}`;
  } else if (won) {
    headline = `${us.name} beat ${them.name} ${score}`;
  } else if (lost) {
    headline = `${us.name} fall to ${score} defeat against ${them.name}`;
  } else if (ourGoals === 0) {
    headline = `${us.name} and ${them.name} share a goalless draw`;
  } else {
    headline = `${us.name} and ${them.name} draw ${ourGoals}-${theirGoals}`;
  }

  // Cup, European and play-off matches name the competition and round.
  if (fixture.competitionId !== us.leagueId) {
    const comp = world.competitions?.find((c) => c.id === fixture.competitionId && c.season === fixture.season);
    const stage = fixture.round > 100 ? comp?.rounds[fixture.round - 101]?.name : undefined;
    if (comp) headline = `${comp.name}${stage ? ` ${stage.toLowerCase()}` : ""}: ${headline}`;
  }

  const body: string[] = [`${scoreLine(world, fixture, result)}.`, scorersText(world, fixture, story)];
  if (story.playerOfMatch) {
    body.push(`Player of the match: ${story.playerOfMatch.player.name} (${story.playerOfMatch.rating.toFixed(1)}).`);
  }
  const hs = result.home;
  const as = result.away;
  body.push(
    `Shots ${hs.shots}-${as.shots} (${hs.shotsOnTarget}-${as.shotsOnTarget} on target), possession ${hs.possession}%-${as.possession}%, xG ${hs.xg.toFixed(1)}-${as.xg.toFixed(1)}.`,
  );
  if (fixture.competitionId === us.leagueId) {
    const table = tableFor(world, us.leagueId);
    const pos = table.findIndex((r) => r.clubId === userId);
    if (pos >= 0) {
      const league = world.leagues.find((l) => l.id === us.leagueId);
      body.push(`${us.shortName} are ${ordinal(pos + 1)} in the ${league?.name ?? "league"} on ${table[pos].points} points.`);
    }
  }

  postNews(world, {
    date: fixture.date,
    category: "results",
    headline,
    body: body.join(" "),
    clubIds: [fixture.homeId, fixture.awayId],
    playerIds: [...new Set(result.events.filter((e) => e.playerId).map((e) => e.playerId!))],
    importance,
  });
}

/**
 * Other matches in the user's league make the news only when they are worth reading:
 * an upset, a clash between top sides, a hat-trick, or a goal-fest.
 */
export function leagueMatchStory(world: GameWorld, fixture: Fixture, result: MatchResult, tableBefore: TableRow[]): void {
  const t = NEWS_TUNING;
  const home = world.clubs[fixture.homeId];
  const away = world.clubs[fixture.awayId];
  if (!home || !away) return;
  const story = readMatch(world, result);
  const winnerClub = story.winner === "home" ? home : story.winner === "away" ? away : null;
  const loserClub = story.winner === "home" ? away : story.winner === "away" ? home : null;
  const rank = (id: string) => tableBefore.findIndex((r) => r.clubId === id) + 1;
  const total = result.homeGoals + result.awayGoals;
  const score = `${Math.max(result.homeGoals, result.awayGoals)}-${Math.min(result.homeGoals, result.awayGoals)}`;
  // A "top-of-the-table clash" only means something once the table has settled a little.
  const played = tableBefore.length > 0 && Math.min(...tableBefore.map((r) => r.played)) >= t.clashMinPlayed;

  let headline: string | null = null;
  let importance: NewsItem["importance"] = 1;
  if (winnerClub && loserClub && loserClub.reputation - winnerClub.reputation >= t.upsetGap) {
    headline = `Shock as ${winnerClub.name} stun ${loserClub.name} ${score}`;
    importance = 2;
  } else if (story.hatTrick) {
    headline = `${story.hatTrick.name} hat-trick in ${home.shortName} v ${away.shortName}`;
  } else if (played && rank(home.id) <= t.bigClashTop && rank(away.id) <= t.bigClashTop) {
    headline = winnerClub
      ? `${winnerClub.name} win top-of-the-table clash with ${loserClub!.name}`
      : `${home.name} and ${away.name} cancel each other out in top-four clash`;
  } else if (total >= t.goalFest) {
    headline = `${total}-goal thriller: ${scoreLine(world, fixture, result)}`;
  }
  if (!headline) return;

  postNews(world, {
    date: fixture.date,
    category: "results",
    headline,
    body: `${scoreLine(world, fixture, result)}. ${scorersText(world, fixture, story)}`,
    clubIds: [home.id, away.id],
    playerIds: story.hatTrick ? [story.hatTrick.id] : [],
    importance,
  });
}

// ---------------------------------------------------------------------------
// Injuries
// ---------------------------------------------------------------------------

function weeksText(days: number): string {
  if (days < 14) return `${days} days`;
  const weeks = Math.round(days / 7);
  return weeks >= 8 ? `around ${Math.round(weeks / 4.3)} months` : `${weeks} weeks`;
}

/** Stories for injuries to the user's players and to stars elsewhere in their league. */
export function injuryNews(world: GameWorld, fixture: Fixture, result: MatchResult): void {
  for (const inj of result.injuries) injuryStory(world, inj.playerId, inj.days, inj.description, fixture.date, !!inj.recurrence);
}

/** One injury's story, if it is news: any of the user's players out a week or more, or a
 *  star in the user's league out three weeks or more. */
export function injuryStory(
  world: GameWorld, playerId: string, days: number, description: string, date: string,
  recurrence = false, training = false, duty?: string,
): void {
  const t = NEWS_TUNING;
  const userId = world.meta.userClubId;
  const p = world.players[playerId];
  if (!p) return;
  const club = world.clubs[p.clubId ?? ""];
  if (!club) return;
  const ours = club.id === userId;
  if (!ours && club.leagueId !== world.clubs[userId]?.leagueId) return;
  if (ours ? days < t.userInjuryDays : overall(p) < t.starOverall || days < t.starInjuryDays) return;
  const back = addDays(date, days);
  const squad = Object.values(world.players).filter((x) => x.clubId === club.id).sort((x, y) => overall(y) - overall(x));
  const key = squad.indexOf(p) < 3;
  const headline = days >= 42
    ? `${club.shortName} blow as ${p.name} faces ${weeksText(days)} out`
    : `${p.name} out for ${weeksText(days)} with ${description.toLowerCase()}`;
  const what = `${/^[aeiou]/i.test(description) ? "an" : "a"} ${description.toLowerCase()}`;
  const how = recurrence ? `has suffered ${what} again, soon after coming back from the same problem,` : `picked up ${what}${training ? " in training" : duty ? ` on international duty with ${duty}` : ""}`;
  postNews(world, {
    date,
    category: "injuries",
    headline,
    body: `${p.name} ${how} and is expected back around ${dayMonth(back)}.${key ? ` As one of ${club.name}'s most important players, it is a big loss.` : ""}`,
    clubIds: [club.id],
    playerIds: [p.id],
    importance: ours && key && days >= 42 ? 3 : ours ? 2 : 1,
  });
}

// ---------------------------------------------------------------------------
// Monday round-ups
// ---------------------------------------------------------------------------

/**
 * Each Monday: a league round-up (who leads, who is in trouble, the top scorer and the
 * player of the week) if the user's league played in the last seven days, and a transfer
 * round-up if deals were done.
 */
export function weeklyRoundups(world: GameWorld, date: string): void {
  if (weekday(date) !== 1) return;
  const user = world.clubs[world.meta.userClubId];
  if (!user) return;
  const from = addDays(date, -7);
  leagueRoundup(world, date, user.leagueId, from);
  transferRoundup(world, date, user.leagueId, from);
}

function leagueRoundup(world: GameWorld, date: string, leagueId: string, from: string): void {
  const week = world.fixtures.filter(
    (f) => f.competitionId === leagueId && f.result && f.date >= from && f.date < date,
  );
  if (week.length === 0) return;
  const league = world.leagues.find((l) => l.id === leagueId);
  const before = tableFor(world, leagueId, from);
  const now = tableFor(world, leagueId);
  if (now.length < 4) return;
  const leader = world.clubs[now[0].clubId];
  const oldLeader = before.some((r) => r.played > 0) ? before[0].clubId : null;
  const gap = now[0].points - now[1].points;

  let headline: string;
  if (oldLeader && oldLeader !== leader.id) headline = `${leader.name} go top of the ${league?.name ?? "league"}`;
  else if (gap >= 5) headline = `${leader.name} stretch lead to ${gap} points`;
  else if (gap === 0) headline = `Nothing between them: ${leader.shortName} top only on ${league && tiebreakOf(league) === "h2h" ? "head-to-head" : "goal difference"}`;
  else headline = `${leader.name} stay top as the ${league?.name ?? "league"} race goes on`;

  const name = (id: string) => world.clubs[id]?.shortName ?? id;
  const top = now.slice(0, 4).map((r, i) => `${i + 1}. ${name(r.clubId)} ${r.points}`).join(", ");
  const relegation = league?.relegation.length || 3;
  const bottom = now.slice(-relegation).map((r) => `${name(r.clubId)} ${r.points}`).join(", ");

  // Top scorer in the league so far this season.
  const season = world.meta.season;
  let scorer: { p: Player; goals: number } | null = null;
  for (const p of Object.values(world.players)) {
    for (const s of p.stats) {
      if (s.season === season && s.competitionId === leagueId && s.goals > (scorer?.goals ?? 0)) scorer = { p, goals: s.goals };
    }
  }
  // Player of the week: best single rating in the week's matches.
  let pow: { id: string; rating: number } | null = null;
  for (const f of week) {
    const r = world.results[f.id];
    if (!r) continue;
    for (const [id, rating] of Object.entries(r.ratings)) if (!pow || rating > pow.rating) pow = { id, rating };
  }
  const powPlayer = pow ? world.players[pow.id] : null;

  const body = [
    `Top: ${top}.`,
    `Bottom ${relegation}: ${bottom}.`,
    scorer ? `Leading scorer: ${scorer.p.name} (${name(scorer.p.clubId ?? "")}) with ${scorer.goals}.` : "",
    powPlayer && pow ? `Player of the week: ${powPlayer.name} (${name(powPlayer.clubId ?? "")}), rated ${pow.rating.toFixed(1)}.` : "",
  ].filter(Boolean).join(" ");

  postNews(world, {
    date,
    category: "results",
    headline: `Round-up: ${headline}`,
    body,
    clubIds: [leader.id],
    playerIds: [scorer?.p.id, powPlayer?.id].filter((x): x is string => !!x),
    importance: 2,
  });
}

function transferRoundup(world: GameWorld, date: string, leagueId: string, from: string): void {
  const inLeague = (id: string | null) => !!id && world.clubs[id]?.leagueId === leagueId;
  const deals = (world.transfers ?? []).filter(
    (t) => t.date >= from && t.date < date && t.kind !== "release" && (inLeague(t.toClubId) || inLeague(t.fromClubId)),
  );
  if (deals.length < 3) return;
  const biggest = [...deals].sort((a, b) => b.fee - a.fee)[0];
  const p = world.players[biggest.playerId];
  const to = world.clubs[biggest.toClubId ?? ""];
  const league = world.leagues.find((l) => l.id === leagueId);
  const spent = deals.filter((d) => inLeague(d.toClubId)).reduce((s, d) => s + d.fee, 0);
  const money = (n: number) => (n >= 1e6 ? `€${(n / 1e6).toFixed(1)}M` : `€${Math.round(n / 1e3)}K`);
  const headline = p && to && biggest.fee > 0
    ? `Transfer round-up: ${p.name}'s ${money(biggest.fee)} move to ${to.name} leads a busy week`
    : `Transfer round-up: ${deals.length} deals done in the ${league?.name ?? "league"}`;
  postNews(world, {
    date,
    category: "transfers",
    headline,
    body: `${deals.length} deals involving ${league?.name ?? "league"} clubs in the last seven days, with ${money(spent)} spent on fees.`,
    clubIds: to ? [to.id] : [],
    playerIds: p ? [p.id] : [],
    importance: 1,
  });
}

/** "2 July": the return date in plain words (always within the next year, so no year). */
function dayMonth(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
}
