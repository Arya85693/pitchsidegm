/**
 * The fans' mood at every club in the game's leagues, 0 to 100 (50 = content).
 *
 * Three parts, every Monday:
 *   - recent results: league points over the last nine weeks against what the squad should
 *     take (par, as the board measures it), 3 mood points per league point, at most ±25;
 *   - the season: where the club stands against the board's target, at most ±5;
 *   - what happened: derbies won and lost, cup upsets, trophies, promotion and relegation, a
 *     favourite sold (worse to the rivals), a star signed. Each fades by half every 8 weeks.
 *
 * Results alone can make fans unhappy but not angry: it takes something more (a derby defeat, a
 * favourite sold) to turn a bad run into anger or protests. That matters because the board
 * already judges results: only angry or protesting fans add to its doubts, and only euphoric
 * ones buy time. The mood also moves attendances, and with them matchday income.
 */
import { addDays, daysBetween, weekday } from "./calendar";
import { clubSlump, squadRanks } from "./managers";
import { postInbox } from "./inbox";
import { ordinal, postNews, tableFor } from "./news";
import { overall } from "./ratings";
import { rivalryTier } from "./transfers/rivals";
import type { Club, Player } from "./types";
import type { GameWorld, SeasonRecord } from "./world";
import { playedLeagues } from "./world";

export interface FanEvent {
  date: string;
  text: string;
  /** Mood points when it happened (it fades). */
  delta: number;
}

export interface FanState {
  mood: number;
  label: FanLabel;
  events: FanEvent[];
  /** Fixtures played up to this day have been read. */
  checked: string;
}

export type FanLabel = "Euphoric" | "Happy" | "Content" | "Restless" | "Unhappy" | "Angry" | "Protesting";

export const FAN_TUNING = {
  base: 50,
  /** Recent results: weeks looked at, mood points per league point against par, cap. */
  resultsWeeks: 9,
  perPoint: 3,
  resultsCap: 25,
  /** Against the board's target (share of the league), and its cap. */
  perPlace: 25,
  seasonCap: 5,
  /** Events: cap on their total, half-life in weeks, the most kept. */
  eventsCap: 40,
  halfLife: 8,
  keep: 12,
  derbyWin: { 1: 8, 2: 5, 3: 4 } as Record<1 | 2 | 3, number>,
  derbyLoss: { 1: -8, 2: -5, 3: -4 } as Record<1 | 2 | 3, number>,
  cupUpset: -6,
  cupWin: 15,
  title: 20,
  promoted: 15,
  relegated: -15,
  /** A favourite (one of the best three, the captain, or an academy product of 3+ years) sold;
   *  one of the next three; extra when he goes to the rivals. */
  soldFavourite: -8,
  soldRegular: -3,
  soldToRivals: -8,
  /** A signing as good as the best player in the squad, or the third best. */
  starSigning: 8,
  goodSigning: 5,
  /** Attendance: the share of seats sold moves by this much from content to euphoric (or the other way). */
  attendance: 0.1,
  /** The board: chance of the sack in a bad run (and the summer verdict) times these. */
  board: { Euphoric: 0.9, Angry: 1.1, Protesting: 1.25 } as Partial<Record<FanLabel, number>>,
};

const LABELS: [number, FanLabel][] = [[85, "Euphoric"], [65, "Happy"], [45, "Content"], [30, "Restless"], [20, "Unhappy"], [10, "Angry"], [-1, "Protesting"]];

export function fanLabel(mood: number): FanLabel {
  return LABELS.find(([from]) => mood >= from)![1];
}

/** The board's view of the fans: its chance of the sack times this. */
export function fanBoardFactor(club: Club): number {
  return club.fans ? FAN_TUNING.board[club.fans.label] ?? 1 : 1;
}

/** Share of seats sold times this (matchday income). */
export function attendanceFactor(club: Club): number {
  const mood = club.fans?.mood ?? FAN_TUNING.base;
  return 1 + FAN_TUNING.attendance * (mood - FAN_TUNING.base) / FAN_TUNING.base;
}

function state(club: Club, date: string): FanState {
  return (club.fans ??= { mood: FAN_TUNING.base, label: "Content", events: [], checked: date });
}

function addEvent(club: Club, date: string, text: string, delta: number): void {
  const s = state(club, date);
  s.events.unshift({ date, text, delta });
  if (s.events.length > FAN_TUNING.keep) s.events.length = FAN_TUNING.keep;
}

/** Something the fans hear about between Mondays (a press conference): the mood moves at once. */
export function fanReact(world: GameWorld, club: Club, text: string, delta: number): void {
  if (!delta) return;
  const date = world.meta.date;
  addEvent(club, date, text, delta);
  // Only this moves now; results since Monday wait for the weekly update, as before.
  const s = state(club, date);
  s.mood = Math.max(0, Math.min(100, s.mood + delta));
  s.label = fanLabel(s.mood);
}

/** What the events add up to on a day, after fading. */
export function eventsPart(club: Club, date: string): number {
  const t = FAN_TUNING;
  const total = (club.fans?.events ?? []).reduce((sum, e) => sum + e.delta * Math.pow(0.5, Math.max(0, daysBetween(e.date, date)) / 7 / t.halfLife), 0);
  return Math.max(-t.eventsCap, Math.min(t.eventsCap, total));
}

/** The parts of the mood today, for the fans' panel. */
export function fanParts(world: GameWorld, club: Club, date = world.meta.date, ranks?: Map<string, number>): { results: number; season: number; events: number; mood: number } {
  const t = FAN_TUNING;
  const slump = clubSlump(world, club, addDays(date, -7 * t.resultsWeeks), ranks);
  const results = slump.games ? Math.max(-t.resultsCap, Math.min(t.resultsCap, t.perPoint * (slump.points - slump.par))) : 0;
  let season = 0;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const target = club.board?.expected;
  if (league && target) {
    const table = tableFor(world, league.id);
    const i = table.findIndex((r) => r.clubId === club.id);
    if (i >= 0 && table[i].played >= 5) season = Math.max(-t.seasonCap, Math.min(t.seasonCap, ((target - (i + 1)) / table.length) * t.perPlace));
  }
  const events = eventsPart(club, date);
  const mood = Math.round(Math.max(0, Math.min(100, t.base + results + season + events)));
  return { results: Math.round(results), season: Math.round(season), events: Math.round(events), mood };
}

const tierOf = (world: GameWorld, clubId: string) => world.leagues.find((l) => l.id === world.clubs[clubId]?.leagueId)?.tier ?? 99;

/** Every Monday: read the week's derbies and cup upsets, then the mood at every club. */
export function fansWeek(world: GameWorld, date: string): void {
  if (weekday(date) !== 1) return;
  const clubs = new Set(playedLeagues(world).flatMap((l) => l.clubIds));
  const since = new Map<string, string>();
  for (const id of clubs) {
    const club = world.clubs[id];
    if (club) since.set(id, state(club, addDays(date, -7)).checked);
  }
  const cups = new Set((world.competitions ?? []).filter((c) => c.kind === "cup").map((c) => c.id));
  for (const f of world.fixtures) {
    if (!f.result || f.date > date) continue;
    const { homeGoals: h, awayGoals: a } = f.result;
    if (h === a) continue;
    const [winner, loser] = h > a ? [f.homeId, f.awayId] : [f.awayId, f.homeId];
    const tier = rivalryTier(winner, loser);
    const upset = cups.has(f.competitionId) && tierOf(world, winner) > tierOf(world, loser);
    if (!tier && !upset) continue;
    for (const id of [winner, loser]) {
      const club = world.clubs[id];
      if (!club || !clubs.has(id) || f.date <= since.get(id)!) continue;
      const other = world.clubs[id === winner ? loser : winner];
      if (tier) {
        if (id === winner) addEvent(club, f.date, `Beat ${other?.name ?? "the rivals"} in the derby (${Math.max(h, a)}-${Math.min(h, a)})`, FAN_TUNING.derbyWin[tier]);
        else addEvent(club, f.date, `Lost the derby to ${other?.name ?? "the rivals"} (${Math.min(h, a)}-${Math.max(h, a)})`, FAN_TUNING.derbyLoss[tier]);
      }
      if (upset && id === loser) addEvent(club, f.date, `Knocked out of the cup by ${other?.name ?? "a lower-division side"}`, FAN_TUNING.cupUpset);
    }
  }
  // Each league's squad ranks, worked out once for all its clubs.
  const ranks = new Map<string, Map<string, number>>();
  const ranksFor = (club: Club) => {
    const league = world.leagues.find((l) => l.id === club.leagueId);
    if (!league) return undefined;
    if (!ranks.has(league.id)) ranks.set(league.id, squadRanks(world, league));
    return ranks.get(league.id);
  };
  for (const id of clubs) {
    const club = world.clubs[id];
    if (!club) continue;
    const s = state(club, date);
    const before = s.label;
    s.mood = fanParts(world, club, date, ranksFor(club)).mood;
    s.label = fanLabel(s.mood);
    s.checked = date;
    // Old events that no longer count are dropped.
    s.events = s.events.filter((e) => Math.abs(e.delta) * Math.pow(0.5, daysBetween(e.date, date) / 7 / FAN_TUNING.halfLife) >= 0.5);
    if (s.label !== before) moodNews(world, club, before, s.label, date);
  }
}

const ORDER: FanLabel[] = ["Protesting", "Angry", "Unhappy", "Restless", "Content", "Happy", "Euphoric"];

function moodNews(world: GameWorld, club: Club, before: FanLabel, now: FanLabel, date: string): void {
  const ours = club.id === world.meta.userClubId;
  const worse = ORDER.indexOf(now) < ORDER.indexOf(before);
  const why = club.fans!.events[0] && daysBetween(club.fans!.events[0].date, date) <= 14 ? ` ${club.fans!.events[0].text}.` : "";
  if (ours) {
    const body: Record<FanLabel, string> = {
      Protesting: "Supporters are protesting outside the ground. The board is under pressure to act, and it will be quicker to doubt you.",
      Angry: "The fans are angry: chants against the club in the last home game. The board is listening.",
      Unhappy: "The mood in the stands has turned: the fans are unhappy.",
      Restless: "The fans are getting restless.",
      Content: "The fans are content.",
      Happy: "The fans are happy with what they're seeing.",
      Euphoric: "The fans are euphoric: the ground is sold out and the board is enjoying it.",
    };
    if (!worse && (now === "Content" || now === "Restless")) return;
    postInbox(world, {
      key: `fans:${club.id}:${date}`, date, kind: "club",
      title: `The fans: ${now.toLowerCase()}`,
      body: body[now] + why,
      playerIds: [], clubIds: [club.id], link: { to: "/board#fans", label: "The fans" },
    });
  } else if (now === "Protesting" && worse && club.reputation >= 75) {
    postNews(world, {
      date, category: "club",
      headline: `${club.shortName} fans protest`,
      body: `${club.name} supporters protested before the game.${why}`,
      clubIds: [club.id], playerIds: [], importance: 1,
    });
  }
}

/** A transfer: the selling club's fans lose a favourite, the buying club's gain a star. Called before he moves. */
export function fansTransfer(world: GameWorld, p: Player, fromId: string | null, buyer: Club): void {
  const date = world.meta.date;
  const t = FAN_TUNING;
  const from = fromId ? world.clubs[fromId] : null;
  const squad = (clubId: string) => Object.values(world.players).filter((q) => q.clubId === clubId && !q.retired && !q.loanFrom).sort((a, b) => overall(b) - overall(a));
  if (from && from.fans) {
    const rank = squad(from.id).indexOf(p) + 1;
    const years = p.joined ? daysBetween(p.joined, date) / 365 : 0;
    const favourite = (rank > 0 && rank <= 3) || p.captain || (p.academy && years >= 3);
    let delta = favourite ? t.soldFavourite : rank > 0 && rank <= 6 ? t.soldRegular : 0;
    const rivals = rivalryTier(from.id, buyer.id);
    if (delta && rivals) delta += t.soldToRivals;
    if (delta) addEvent(from, date, `${favourite ? "Sold fan favourite" : "Sold"} ${p.name} to ${buyer.name}${rivals ? ", the rivals" : ""}`, delta);
  }
  if (buyer.fans) {
    const ranked = squad(buyer.id);
    const ovr = overall(p);
    const delta = ranked.length && ovr >= overall(ranked[0]) ? t.starSigning : ranked.length >= 3 && ovr >= overall(ranked[2]) ? t.goodSigning : 0;
    if (delta) addEvent(buyer, date, `Signed ${p.name}${from ? ` from ${from.name}` : ""}`, delta);
  }
}

/** The end of the season: trophies, promotion and relegation. */
export function fansSeasonEnd(world: GameWorld, record: SeasonRecord): void {
  const t = FAN_TUNING;
  const date = world.meta.date;
  for (const [leagueId, clubId] of Object.entries(record.champions)) {
    const club = world.clubs[clubId];
    const league = world.leagues.find((l) => l.id === leagueId);
    if (club?.fans) addEvent(club, date, `Won ${league?.name ?? "the league"}`, t.title);
  }
  for (const [compId, clubId] of Object.entries(record.cups ?? {})) {
    const club = world.clubs[clubId];
    const name = (world.competitions ?? []).find((c) => c.id === compId)?.name ?? "a cup";
    if (club?.fans) addEvent(club, date, `Won the ${name}`, t.cupWin);
  }
  for (const m of record.moves ?? []) {
    const club = world.clubs[m.clubId];
    if (!club?.fans) continue;
    const up = m.how === "promoted" || (m.how === "play-off" && tierOf(world, m.clubId) < (world.leagues.find((l) => l.id === m.from)?.tier ?? 99));
    const pos = record.tables[m.from]?.findIndex((r) => r.clubId === m.clubId);
    addEvent(club, date, up ? "Promoted" : `Relegated${pos !== undefined && pos >= 0 ? ` after finishing ${ordinal(pos + 1)}` : ""}`, up ? t.promoted : t.relegated);
  }
}
