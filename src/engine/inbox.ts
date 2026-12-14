/**
 * The manager's inbox: messages for the user's club only, like a club's internal mail.
 * News is what the world reads; the inbox is what needs the manager's attention: who is
 * injured and for how long, who is fit again, bids and loan requests for his players,
 * transfer requests, signings and departures, contracts running out, the board, and a
 * review of every season.
 *
 * Messages come from one daily scan of the world (inboxDay) rather than from every place
 * that changes it, so each kind of event is reported in one place. Each message has a key,
 * and a key is only ever posted once.
 */
import { addDays, daysBetween, seasonStartYear } from "./calendar";
import { fitLabel, systemFit } from "./managers";
import { wageAdvice } from "./transfers/advice";
import { ageOn, overall } from "./ratings";
import type { SeasonRecord } from "./world";
import type { GameWorld } from "./world";
import { newId } from "./world";

export type InboxKind =
  | "injury" | "fit" | "request" | "unhappy" | "offer" | "loan-offer"
  | "arrival" | "departure" | "contracts" | "club" | "board" | "season" | "international" | "training";

export interface InboxMessage {
  id: string;
  /** Unique per event, so the daily scan never posts the same thing twice. */
  key: string;
  date: string;
  kind: InboxKind;
  title: string;
  body: string;
  playerIds: string[];
  clubIds: string[];
  /** The button on the message: where to deal with it. */
  link?: { to: string; label: string };
  /** Bids and loan requests: the offer, so the screen can show whether it is still open. */
  offerId?: string;
  read: boolean;
  /** Injuries: still out. A "fit again" message closes it. */
  open?: boolean;
}

export const INBOX_TUNING = {
  /** Oldest messages drop off after this many. */
  maxItems: 400,
  /** Events up to this many days old are still picked up (moves made while the game was paused). */
  lookbackDays: 7,
  /** "Fit again" messages only after absences longer than this; short knocks just clear. */
  fitAfterDays: 7,
  /** Contracts ending in the summer are flagged from this month on (1 = January). */
  contractsMonth: 1,
  /** Reminders for a contract ending on 30 June: [months left, from this month]. */
  contractReminders: [[6, 1], [3, 4], [1, 6]] as [number, number][],
  /** Players named in the "a year left" reminder, best first. */
  yearLeftMax: 8,
  /** Season review: players listed, by minutes. */
  reviewPlayers: 30,
  /** Player of the season needs this share of the league games. */
  potsShare: 0.4,
};

// ---------------------------------------------------------------------------
// Posting
// ---------------------------------------------------------------------------

function keys(world: GameWorld): Set<string> {
  return new Set((world.inbox ?? []).map((m) => m.key));
}

export function postInbox(world: GameWorld, msg: Omit<InboxMessage, "id" | "read">, seen?: Set<string>): InboxMessage | null {
  const known = seen ?? keys(world);
  if (known.has(msg.key)) return null;
  known.add(msg.key);
  const full: InboxMessage = { id: newId(world, "m"), read: false, ...msg };
  const inbox = (world.inbox ??= []);
  inbox.unshift(full);
  if (inbox.length > INBOX_TUNING.maxItems) inbox.length = INBOX_TUNING.maxItems;
  return full;
}

export function unreadCount(world: GameWorld): number {
  return (world.inbox ?? []).filter((m) => !m.read).length;
}

/** Mark messages read: the ids given, or every message. */
export function markRead(world: GameWorld, ids: string[] | "all"): void {
  const set = ids === "all" ? null : new Set(ids);
  for (const m of world.inbox ?? []) if (!set || set.has(m.id)) m.read = true;
}

function money(euros: number): string {
  if (euros >= 1_000_000) return `€${(euros / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (euros >= 1_000) return `€${Math.round(euros / 1_000)}K`;
  return `€${Math.round(euros)}`;
}

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/** "4 days", "about 3 weeks", "about 5 months" */
export function howLong(days: number): string {
  if (days <= 1) return "a day";
  if (days < 10) return `${days} days`;
  if (days < 60) return `about ${Math.round(days / 7)} weeks`;
  return `about ${Math.round(days / 30)} months`;
}

// ---------------------------------------------------------------------------
// The daily scan
// ---------------------------------------------------------------------------

/** Everything new for the user's club today. Runs at the end of every day. */
export function inboxDay(world: GameWorld, date: string): void {
  const user = world.meta.userClubId;
  const seen = keys(world);
  const from = addDays(date, -INBOX_TUNING.lookbackDays);
  const squad = Object.values(world.players).filter((p) => p.clubId === user);
  const post = (m: Omit<InboxMessage, "id" | "read">) => postInbox(world, m, seen);

  // Injuries: one message when it happens, another when he is fit again.
  for (const p of squad) {
    const inj = p.injury;
    if (!inj?.since || inj.since < from) continue;
    const days = Math.max(1, daysBetween(date, inj.until));
    const games = world.fixtures.filter((f) => !f.result && f.date >= date && f.date < inj.until && (f.homeId === user || f.awayId === user)).length;
    post({
      key: `inj:${p.id}:${inj.since}`,
      date,
      kind: "injury",
      title: `${p.name} injured: out ${howLong(days)}`,
      body: `${inj.description}. The medical team expect ${p.name} back on ${shortDate(inj.until)}`
        + (games > 0 ? `, missing about ${games} ${games === 1 ? "match" : "matches"}.` : "."),
      playerIds: [p.id],
      clubIds: [user],
      link: { to: "/injuries", label: "Injury list" },
      open: true,
    });
  }
  for (const m of world.inbox ?? []) {
    if (m.kind !== "injury" || !m.open) continue;
    const p = world.players[m.playerIds[0]];
    const since = m.key.split(":")[2];
    if (p && p.injury?.since === since) continue;
    m.open = false;
    if (!p || p.clubId !== user || p.injury || daysBetween(since, date) <= INBOX_TUNING.fitAfterDays) continue;
    post({
      key: `fit:${m.key}`,
      date,
      kind: "fit",
      title: `${p.name} is fit again`,
      body: `${p.name} is back in full training and available for selection.`,
      playerIds: [p.id],
      clubIds: [user],
      link: { to: "/squad", label: "Team sheet" },
    });
  }

  // Unhappy players and transfer requests.
  const season = world.meta.season;
  for (const p of squad) {
    if (p.transferStatus === "requested") {
      post({
        key: `req:${p.id}:${season}`,
        date,
        kind: "request",
        title: `${p.name} hands in a transfer request`,
        body: `${p.name} has asked to leave${p.statusReason ? ` (${p.statusReason[0].toLowerCase()}${p.statusReason.slice(1)})` : ""}. Clubs will be quicker to bid and the fee will be lower. Playing him more, or selling him, settles it.`,
        playerIds: [p.id],
        clubIds: [user],
        link: { to: `/player/${p.id}`, label: "Player" },
      });
    } else if (p.transferStatus === "unsettled") {
      post({
        key: `unh:${p.id}:${season}`,
        date,
        kind: "unhappy",
        title: `${p.name} is unhappy`,
        body: `${p.name} is unsettled${p.statusReason ? `: ${p.statusReason[0].toLowerCase()}${p.statusReason.slice(1)}` : ""}. If nothing changes he may ask to leave.`,
        playerIds: [p.id],
        clubIds: [user],
        link: { to: `/player/${p.id}`, label: "Player" },
      });
    }
  }

  // Bids and loan requests for the user's players.
  for (const o of world.offers ?? []) {
    if (o.sellerId !== user || o.date < from) continue;
    const p = world.players[o.playerId];
    const buyer = world.clubs[o.buyerId];
    if (!p || !buyer) continue;
    const loan = !!o.loan;
    post({
      key: `off:${o.id}`,
      date,
      kind: loan ? "loan-offer" : "offer",
      title: loan ? `${buyer.shortName} want ${p.name} on loan` : `${buyer.shortName} bid ${money(o.fee)} for ${p.name}`,
      body: loan
        ? `${buyer.name} would like ${p.name} on loan for the season and would pay ${Math.round(o.loan!.wageShare * 100)}% of his wages.`
        : `${buyer.name} have offered ${money(o.fee)} for ${p.name}. Accept, reject or make a counter-offer.`,
      playerIds: [p.id],
      clubIds: [buyer.id],
      link: { to: "/transfers", label: "Answer" },
      offerId: o.id,
    });
  }

  // Arrivals and departures.
  const moves = world.transfers ?? [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const t = moves[i];
    if (t.date < from) break;
    if (t.toClubId !== user && t.fromClubId !== user) continue;
    const p = world.players[t.playerId];
    if (!p) continue;
    const key = `tr:${t.playerId}:${t.date}:${t.toClubId ?? "x"}`;
    if (t.toClubId === user) {
      const fromClub = t.fromClubId ? world.clubs[t.fromClubId] : null;
      const how = t.kind === "loan" ? "on loan" : t.kind === "free" || t.fee === 0 ? "on a free transfer" : `for ${money(t.fee)}`;
      post({
        key,
        date,
        kind: "arrival",
        title: `${p.name} joins ${how}`,
        body: `${p.name} (${ageOn(p.birthDate, date)}, ${p.positions[0]}, rated ${overall(p)}) arrives${fromClub ? ` from ${fromClub.name}` : t.kind === "abroad" ? " from abroad" : ""} ${how}`
          + (t.kind !== "loan" ? ` on ${money(t.wage)} a week.` : ".")
          + (t.grade ? ` Deal grade: ${t.grade}.` : "")
          + (world.managers ? ` System fit: ${fitLabel(systemFit(world, p, user, false))}.` : ""),
        playerIds: [p.id],
        clubIds: t.fromClubId ? [t.fromClubId] : [],
        link: { to: `/player/${p.id}`, label: "Player" },
      });
    } else {
      const toClub = t.toClubId ? world.clubs[t.toClubId] : null;
      const title = t.kind === "release"
        ? `${p.name} leaves the club`
        : t.kind === "loan" ? `${p.name} goes on loan to ${toClub?.shortName ?? "another club"}`
        : `${p.name} sold to ${toClub?.shortName ?? "a club abroad"}${t.fee > 0 ? ` for ${money(t.fee)}` : ""}`;
      post({
        key,
        date,
        kind: "departure",
        title,
        body: t.kind === "release"
          ? `${p.name}'s contract has ended and he leaves as a free agent.`
          : `${p.name} has left for ${toClub?.name ?? "a club abroad"}${t.fee > 0 ? ` for ${money(t.fee)}` : ""}.`,
        playerIds: [p.id],
        clubIds: t.toClubId ? [t.toClubId] : [],
      });
    }
  }

  // Contracts: each player whose deal ends this summer (from January), with the scout's advice
  // and a link to his page to offer terms; and once a season, the players worth renewing who
  // have a year left after this one, before their value starts to fall.
  const endYear = seasonStartYear(season) + 1;
  const month = Number(date.slice(5, 7));
  const thisSummer = date.slice(0, 4) === String(endYear) && month >= INBOX_TUNING.contractsMonth && month <= 6;
  const yearLeft: { p: (typeof squad)[number]; text: string }[] = [];
  for (const p of [...squad].sort((a, b) => overall(b) - overall(a))) {
    if (p.loanFrom) continue;
    const ending = p.contract.expires <= endYear;
    if (ending ? !thisSummer : p.contract.expires !== endYear + 1 || month < 8) continue;
    const advice = wageAdvice(world, p);
    if (!advice) continue;
    if (!ending) {
      if (advice.verdict === "renew" || advice.verdict === "short") yearLeft.push({ p, text: advice.text });
      continue;
    }
    // Reminders 6, 3 and 1 months before 30 June; only the latest one due is posted.
    const left = [...INBOX_TUNING.contractReminders].reverse().find(([, from]) => month >= from)![0];
    post({
      key: `con:${season}:${p.id}:${left}`,
      date,
      kind: "contracts",
      title: left === 1 ? `Last month on ${p.name}'s contract` : `${left} months left on ${p.name}'s contract`,
      body: `${p.name} (${overall(p)}, ${ageOn(p.birthDate, date)}) is out of contract on 30 June and can leave for nothing${left === 1 ? ": this is the last chance to keep him" : ""}. Scout: ${advice.text}`,
      playerIds: [p.id],
      clubIds: [user],
      link: { to: `/player/${p.id}`, label: "Offer a contract" },
    });
  }
  const worth = yearLeft.slice(0, INBOX_TUNING.yearLeftMax);
  if (worth.length) {
    post({
      key: `con:${season}:year`,
      date,
      kind: "contracts",
      title: `${worth.length} ${worth.length === 1 ? "player" : "players"} worth renewing have a year left after this season`,
      body: `Renew before their value starts to fall. ${worth.map((x) => `${x.p.name} (${overall(x.p)}): ${x.text.replace(/^Renew(, but short)?: /, "")}`).join(" ")}`,
      playerIds: worth.map((x) => x.p.id),
      clubIds: [user],
    });
  }

  // The board and the club's own stories (budgets, promises, academy intake, fair play).
  for (const n of world.news) {
    if (n.date < from) break;
    if ((n.category !== "board" && n.category !== "club") || !n.clubIds.includes(user) || n.inbox === false) continue;
    post({
      key: `news:${n.id}`,
      date: n.date,
      kind: n.category,
      title: n.headline,
      body: n.body,
      playerIds: n.playerIds,
      clubIds: [user],
      link: n.category === "board" ? { to: "/finances", label: "Finances" } : undefined,
    });
  }
}

// ---------------------------------------------------------------------------
// Season review
// ---------------------------------------------------------------------------

export interface ReviewMatch {
  fixtureId: string;
  date: string;
  competitionId: string;
  comp: string;
  stage: string;
  opponentId: string;
  home: boolean;
  scored: number;
  conceded: number;
  result: "W" | "D" | "L";
  /** Shootouts: our kicks and theirs. */
  penalties?: [number, number];
  scorers: string[];
}

export interface ReviewPlayer {
  playerId: string;
  name: string;
  position: string;
  age: number;
  apps: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  cleanSheets: number;
  yellow: number;
  red: number;
  avg: number;
  /** Overall before and after the summer's development. */
  before: number;
  after?: number;
}

export interface CompetitionRun {
  competitionId: string;
  name: string;
  /** "Champions", "4th", "Quarter-final", "Winners"... */
  finish: string;
  won: boolean;
  played: number;
  w: number;
  d: number;
  l: number;
}

export interface SeasonReview {
  season: string;
  clubId: string;
  leagueId: string | null;
  leagueName: string;
  position: number | null;
  points: number;
  matches: ReviewMatch[];
  runs: CompetitionRun[];
  players: ReviewPlayer[];
  /** Promoted, relegated or nothing. */
  move?: "promoted" | "relegated";
  spent: number;
  received: number;
  signings: string[];
  sales: string[];
}

/** Built at the end of the season, before fixtures and results are cleared. */
export function buildReview(world: GameWorld, record: SeasonRecord): SeasonReview {
  const user = world.meta.userClubId;
  const season = record.season;
  const league = world.leagues.find((l) => l.clubIds.includes(user)) ?? null;
  const table = league ? record.tables[league.id] ?? [] : [];
  const row = table.find((r) => r.clubId === user);

  const matches: ReviewMatch[] = [];
  for (const f of world.fixtures) {
    if (!f.result || (f.homeId !== user && f.awayId !== user)) continue;
    const home = f.homeId === user;
    const scored = home ? f.result.homeGoals : f.result.awayGoals;
    const conceded = home ? f.result.awayGoals : f.result.homeGoals;
    const label = stageOf(world, f.competitionId, f.round, f.id);
    const summary = world.results[f.id];
    const ourSide = home ? "home" : "away";
    const scorers = (summary?.keyEvents ?? [])
      .filter((e) => (e.type === "goal" || e.type === "penalty_goal") && e.side === ourSide && e.playerId)
      .map((e) => `${world.players[e.playerId!]?.name.split(" ").slice(-1)[0] ?? "?"} ${e.minute}'${e.type === "penalty_goal" ? " (pen)" : ""}`);
    const own = (summary?.keyEvents ?? []).filter((e) => e.type === "own_goal" && e.side !== ourSide).length;
    for (let i = 0; i < own; i++) scorers.push("own goal");
    const shootout = label.penalties;
    const pens: [number, number] | undefined = shootout ? (shootout.aId === user ? [shootout.a, shootout.b] : [shootout.b, shootout.a]) : undefined;
    const result = scored > conceded ? "W" : scored < conceded ? "L" : pens ? (pens[0] > pens[1] ? "W" : "L") : "D";
    matches.push({
      fixtureId: f.id, date: f.date, competitionId: f.competitionId, comp: label.comp, stage: label.stage,
      opponentId: home ? f.awayId : f.homeId, home, scored, conceded, result,
      ...(pens ? { penalties: pens } : {}), scorers,
    });
  }
  matches.sort((a, b) => (a.date < b.date ? -1 : 1));

  const runs: CompetitionRun[] = [];
  const byComp = new Map<string, ReviewMatch[]>();
  for (const m of matches) byComp.set(m.competitionId, [...(byComp.get(m.competitionId) ?? []), m]);
  for (const [id, ms] of byComp) {
    const isLeague = league?.id === id;
    const comp = world.competitions?.find((c) => c.id === id && c.season === season);
    const won = isLeague ? row !== undefined && table[0]?.clubId === user : comp?.winnerId === user;
    const last = ms[ms.length - 1];
    const finish = isLeague
      ? (won ? "Champions" : row ? ordinalOf(table.indexOf(row) + 1) : "")
      : won ? "Winners" : last.stage.replace(/, leg \d$/, "").replace(/League phase, matchday \d+/, "League phase");
    runs.push({
      competitionId: id, name: ms[0].comp, finish, won,
      played: ms.length,
      w: ms.filter((m) => m.result === "W").length,
      d: ms.filter((m) => m.result === "D").length,
      l: ms.filter((m) => m.result === "L").length,
    });
  }
  runs.sort((a, b) => (a.competitionId === league?.id ? -1 : b.competitionId === league?.id ? 1 : 0));

  const players: ReviewPlayer[] = [];
  for (const p of Object.values(world.players)) {
    const lines = p.stats.filter((s) => s.season === season && s.clubId === user);
    if (lines.length === 0) continue;
    const sum = (k: "apps" | "starts" | "minutes" | "goals" | "assists" | "cleanSheets" | "yellow" | "red" | "ratingSum") =>
      lines.reduce((n, s) => n + s[k], 0);
    const apps = sum("apps");
    if (apps === 0) continue;
    players.push({
      playerId: p.id, name: p.name, position: p.positions[0], age: ageOn(p.birthDate, world.meta.date),
      apps, starts: sum("starts"), minutes: sum("minutes"), goals: sum("goals"), assists: sum("assists"),
      cleanSheets: sum("cleanSheets"), yellow: sum("yellow"), red: sum("red"),
      avg: Math.round((sum("ratingSum") / apps) * 100) / 100,
      before: overall(p),
    });
  }
  players.sort((a, b) => b.minutes - a.minutes);

  const moves = (world.transfers ?? []).filter((t) => t.season === season);
  const ins = moves.filter((t) => t.toClubId === user && t.kind !== "loan");
  const outs = moves.filter((t) => t.fromClubId === user && t.kind !== "loan" && t.kind !== "release");
  return {
    season, clubId: user, leagueId: league?.id ?? null, leagueName: league?.name ?? "",
    position: row ? table.indexOf(row) + 1 : null, points: row?.points ?? 0,
    matches, runs, players: players.slice(0, INBOX_TUNING.reviewPlayers),
    spent: ins.reduce((n, t) => n + t.fee, 0),
    received: outs.reduce((n, t) => n + t.fee, 0),
    signings: ins.map((t) => t.playerId),
    sales: outs.map((t) => t.playerId),
  };
}

function stageOf(world: GameWorld, compId: string, round: number, fixtureId: string): {
  comp: string; stage: string; penalties?: { aId: string; a: number; b: number };
} {
  const league = world.leagues.find((l) => l.id === compId);
  if (league) return { comp: league.name, stage: `Matchday ${round}` };
  const comp = world.competitions?.find((c) => c.id === compId && c.season === world.meta.season);
  if (!comp) return { comp: compId, stage: "" };
  if (round < 100) return { comp: comp.name, stage: `League phase, matchday ${round}` };
  const r = comp.rounds[round - 101];
  const tie = r?.ties.find((t) => t.legs.includes(fixtureId));
  const leg = tie && tie.legs.length > 1 ? `, leg ${tie.legs.indexOf(fixtureId) + 1}` : "";
  const lastLeg = tie && tie.legs[tie.legs.length - 1] === fixtureId;
  return {
    comp: comp.name,
    stage: `${r?.name ?? "Knockout"}${leg}`,
    ...(tie?.penalties && lastLeg ? { penalties: { aId: tie.aId, a: tie.penalties.a, b: tie.penalties.b } } : {}),
  };
}

function ordinalOf(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

/** After the summer's development: each player's new overall. */
export function reviewDevelopment(world: GameWorld, review: SeasonReview): void {
  for (const r of review.players) {
    const p = world.players[r.playerId];
    if (p && !p.retired) r.after = overall(p);
  }
}

/** The review's headline line, also used for the inbox message. */
export function reviewSummary(review: SeasonReview): { title: string; body: string } {
  const w = review.matches.filter((m) => m.result === "W").length;
  const d = review.matches.filter((m) => m.result === "D").length;
  const l = review.matches.filter((m) => m.result === "L").length;
  const trophies = review.runs.filter((r) => r.won).map((r) => r.name);
  const league = review.runs.find((r) => r.competitionId === review.leagueId);
  const best = bestPlayer(review);
  const top = [...review.players].sort((a, b) => b.goals - a.goals)[0];
  const parts = [
    `${review.matches.length} matches: ${w} won, ${d} drawn, ${l} lost.`,
    league ? `${review.leagueName}: ${league.finish}${review.move ? `, ${review.move}` : ""}.` : "",
    trophies.length ? `Trophies: ${trophies.join(", ")}.` : "",
    top && top.goals > 0 ? `Top scorer: ${top.name} (${top.goals}).` : "",
    best ? `Player of the season: ${best.name} (${best.avg.toFixed(2)}).` : "",
  ].filter(Boolean);
  return {
    title: trophies.length ? `Season review ${review.season}: ${trophies.join(" and ")} won` : `Season review ${review.season}`,
    body: parts.join(" "),
  };
}

/** Best average rating among players with a good share of the games. */
export function bestPlayer(review: SeasonReview): ReviewPlayer | undefined {
  const games = review.matches.length;
  return review.players
    .filter((p) => p.apps >= games * INBOX_TUNING.potsShare)
    .sort((a, b) => b.avg - a.avg)[0];
}

/** Keeps the review and posts it to the inbox. Called from endSeason. */
export function postReview(world: GameWorld, review: SeasonReview): void {
  (world.reviews ??= []).push(review);
  const { title, body } = reviewSummary(review);
  postInbox(world, {
    key: `rev:${review.season}`,
    date: world.meta.date,
    kind: "season",
    title,
    body,
    playerIds: [],
    clubIds: [review.clubId],
    link: { to: `/review/${review.season.replace("/", "-")}`, label: "Full review" },
  });
}
