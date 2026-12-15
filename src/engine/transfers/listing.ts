/**
 * Who a computer club puts on its transfer list or loan list, judged from how much he plays.
 *
 * Playing time is the main sign a club has no place for him: his share of the league minutes his
 * club played while he was fit. This season's share counts once his club has played
 * `fullSeasonGames` league games; before that last season's at the same club fills in (a Start of
 * Season save, and every summer window). A player with no league minutes at the club last season
 * counts as not playing, unless he arrived after it began or spent it elsewhere (then it's unknown).
 *
 * From the real loans of summer 2026 (the parent clubs of 478 loanees, FotMob careers): 40% were
 * 21 or under, 21% 22 or 23 and 39% 24 or older, as CIES finds worldwide (half of loanees 24+).
 * Of those who played for their club the season before, three in four had under half its league
 * minutes. So the young go out on loan, and older surplus players too when the club owns them for
 * a while yet (buyers balk at the fee and wages; a loan, often with an option, moves him on).
 * A player with a year or less left is sold instead: clubs cash in rather than lose him for
 * nothing (from January a player in his last six months can agree to join a foreign club free).
 */
import { seasonStartYear, seasonName } from "../calendar";
import type { Player } from "../types";
import type { GameWorld } from "../world";

export const LISTING_TUNING = {
  /** League games this season before this season's minutes count on their own. */
  fullSeasonGames: 8,
  /** Least of last season he must have spent at the club for it to count. */
  minPartSeason: 0.33,
  /** Fewest players with last season's minutes at a club for them to count (else unknown). */
  minCovered: 14,
  /** Fewest games this season to judge a player who has no share from last season. */
  minGames: 3,
  /** Share of the minutes he was fit for: a regular / a fringe player / frozen out. */
  regularShare: 0.5,
  fringeShare: 0.3,
  outShare: 0.12,
  /** Signed this recently (days): the club gives him time before deciding. */
  recentDays: 180,
  /** Oldest a player is loaned out as a youngster; older ones go on loan when signed for longer. */
  youngAge: 21,
  prospectAge: 23,
  /** Seasons left on his contract after this one from which an older surplus player (under 30)
   *  is loaned rather than sold. */
  loanSeasonsLeft: 1,
  /** Chance a fringe player 24 or older is listed when a window opens (summer / January):
   *  managers keep some squad players. */
  listChance: { summer: 0.7, winter: 0.35 },
  /** Chance a young player who barely plays is loan-listed, whatever his league's loan habit. */
  unusedLoanChance: 0.85,
  /** January: loans are fewer than in summer (most of a club's moves are made in the summer). */
  winterLoanFactor: 0.6,
  /** Contract running out and not a regular: chance he is listed (one year left in the summer,
   *  six months in January). */
  expiringChance: { summer: 0.45, winter: 0.55 },
  /** Most players a club puts on each list for playing time (summer / January). The loan list is
   *  scaled by the league's loan rate; FIFA caps international loans out at six for players over 21
   *  who weren't trained at the club. */
  maxLoan: { summer: 6, winter: 3 },
  maxListed: { summer: 4, winter: 3 },
};

const DAY = 86_400_000;

/** Days he was injured between two dates, from his injury record. */
function injuredDays(p: Player, from: string, to: string): number {
  const a = Date.parse(from);
  const b = Date.parse(to);
  let days = 0;
  for (const r of p.medical?.log ?? []) {
    const s = Date.parse(r.from);
    const e = s + r.days * DAY;
    days += Math.max(0, (Math.min(e, b) - Math.max(s, a)) / DAY);
  }
  return days;
}

/** League minutes for a club in a season, from the player's records. */
function leagueMinutes(p: Player, season: string, clubId: string, leagues: Set<string>): { minutes: number; any: boolean; elsewhere: boolean } {
  let minutes = 0;
  let any = false;
  let elsewhere = false;
  for (const s of p.stats) {
    if (s.season !== season || !leagues.has(s.competitionId)) continue;
    if (s.clubId === clubId) {
      minutes += s.minutes;
      any = true;
    } else if (s.minutes > 0) elsewhere = true;
  }
  return { minutes, any, elsewhere };
}

export interface ShareContext {
  leagues: Set<string>;
  /** League games each club has played this season. */
  played: Map<string, number>;
  /** League games each club played last season. */
  lastGames: Map<string, number>;
}

/** What `playingShare` needs, worked out once for the whole world. */
export function shareContext(world: GameWorld, played: Map<string, number>): ShareContext {
  const leagues = new Set(world.leagues.map((l) => l.id));
  const last = seasonName(seasonStartYear(world.meta.season) - 1);
  const lastGames = new Map<string, number>();
  const record = world.history.find((h) => h.season === last);
  if (record) {
    for (const table of Object.values(record.tables)) for (const r of table) lastGames.set(r.clubId, r.played);
  } else {
    // The real season before the save: the most league minutes anyone at the club played (its
    // keeper, usually every minute) gives the number of games. Only clubs whose squad's minutes we
    // have: a club that played outside the game's leagues (promoted from below) has few or none.
    const rows = new Map<string, number>();
    for (const p of Object.values(world.players)) {
      for (const s of p.stats) {
        if (s.season !== last || !leagues.has(s.competitionId)) continue;
        lastGames.set(s.clubId, Math.max(lastGames.get(s.clubId) ?? 0, Math.round(s.minutes / 90)));
        rows.set(s.clubId, (rows.get(s.clubId) ?? 0) + 1);
      }
    }
    for (const [id, n] of rows) if (n < LISTING_TUNING.minCovered) lastGames.delete(id);
  }
  return { leagues, played, lastGames };
}

/**
 * His share of his club's league minutes while he was fit (0 to 1), or null when it can't be
 * judged (new at the club, or last season spent elsewhere and too few games this season). A player
 * who joined during last season is judged on the games after he arrived.
 */
export function playingShare(world: GameWorld, p: Player, date: string, sc: ShareContext): number | null {
  const t = LISTING_TUNING;
  const clubId = p.clubId;
  if (!clubId) return null;
  const startYear = seasonStartYear(world.meta.season);
  const season = world.meta.season;
  const lastSeason = seasonName(startYear - 1);

  const fitShare = (games: number, from: string, to: string) => {
    const span = Math.max(1, (Date.parse(to) - Date.parse(from)) / DAY);
    return games * Math.max(0, 1 - injuredDays(p, from, to) / span);
  };

  let now: number | null = null;
  const games = sc.played.get(clubId) ?? 0;
  if (games > 0) {
    const fit = fitShare(games, `${startYear}-08-01`, date);
    const m = leagueMinutes(p, season, clubId, sc.leagues);
    if (fit >= 1) now = Math.min(1, m.minutes / (90 * fit));
  }
  if (now !== null && games >= t.fullSeasonGames) return now;

  // Last season, from the day he joined if that was during it (the games after it, in proportion).
  let before: number | null = null;
  const lastGames = sc.lastGames.get(clubId) ?? 0;
  const lastStart = `${startYear - 1}-08-01`;
  const lastEnd = `${startYear}-05-31`;
  if (lastGames > 0 && p.joined < lastEnd) {
    const from = p.joined > lastStart ? p.joined : lastStart;
    const part = (Date.parse(lastEnd) - Date.parse(from)) / (Date.parse(lastEnd) - Date.parse(lastStart));
    if (part >= t.minPartSeason) {
      const m = leagueMinutes(p, lastSeason, clubId, sc.leagues);
      const fit = fitShare(lastGames * part, from, lastEnd);
      if (m.any && fit >= 1) before = Math.min(1, m.minutes / (90 * fit));
      else if (!m.any && !m.elsewhere && fit >= (lastGames * part) / 2) before = 0;
    }
  }
  if (before === null) return now !== null && games >= t.minGames ? now : null;
  if (now === null) return before;
  const w = games / t.fullSeasonGames;
  return w * now + (1 - w) * before;
}

/** Signed so recently that his club hasn't made up its mind about him. */
export function recentSigning(p: Player, date: string): boolean {
  return Date.parse(date) - Date.parse(p.joined) < LISTING_TUNING.recentDays * DAY;
}
