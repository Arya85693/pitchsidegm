import { describe, expect, it } from "vitest";
import { addDays, weekday } from "./calendar";
import { NEWS_TUNING, postNews, readMatch, userMatchReport, weeklyRoundups } from "./news";
import { newGame, playUntil } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { Fixture, MatchEvent, MatchResult, PlayerMatchLine, TeamMatchStats } from "./types";

function game(seed = 5) {
  const snap = syntheticSnapshot(1, 10, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

const stats = (goals: number): TeamMatchStats => ({
  goals, shots: 12, shotsOnTarget: 5, xg: 1.4, possession: 50, passes: 400, passAccuracy: 82,
  corners: 5, fouls: 10, yellow: 1, red: 0,
} as TeamMatchStats);

function goal(minute: number, side: "home" | "away", playerId: string): MatchEvent {
  return { minute, type: "goal", side, playerId, otherPlayerId: null };
}

function result(events: MatchEvent[], lines: PlayerMatchLine[] = []): MatchResult {
  const homeGoals = events.filter((e) => e.side === "home").length;
  const awayGoals = events.filter((e) => e.side === "away").length;
  return { homeGoals, awayGoals, home: stats(homeGoals), away: stats(awayGoals), events, players: lines, injuries: [] };
}

describe("news", () => {
  it("keeps the newest stories and drops the oldest past the limit", () => {
    const w = game();
    w.news = [];
    for (let i = 0; i < NEWS_TUNING.maxItems + 10; i++) {
      postNews(w, { date: w.meta.date, category: "club", headline: `h${i}`, body: "", clubIds: [], playerIds: [], importance: 1 });
    }
    expect(w.news.length).toBe(NEWS_TUNING.maxItems);
    expect(w.news[0].headline).toBe(`h${NEWS_TUNING.maxItems + 9}`);
  });

  it("spots a hat-trick, a comeback and a late winner", () => {
    const w = game();
    const [a, b] = Object.values(w.players);
    const story = readMatch(w, result([goal(10, "away", b.id), goal(30, "home", a.id), goal(60, "home", a.id), goal(55, "away", b.id), goal(89, "home", a.id)]));
    expect(story.winner).toBe("home");
    expect(story.hatTrick?.id).toBe(a.id);
    expect(story.comeback).toBe(true);
    expect(story.lateWinner?.player.id).toBe(a.id);
  });

  it("writes a lead story for a thrashing of the user's opponents", () => {
    const w = game();
    const f = w.fixtures.find((x) => x.homeId === w.meta.userClubId) as Fixture;
    const scorer = Object.values(w.players).find((p) => p.clubId === f.homeId)!;
    const other = Object.values(w.players).filter((p) => p.clubId === f.homeId)[1];
    w.news = [];
    userMatchReport(w, f, result([goal(5, "home", scorer.id), goal(20, "home", other.id), goal(50, "home", scorer.id), goal(70, "home", other.id)]));
    expect(w.news[0].headline).toContain("thrash");
    expect(w.news[0].importance).toBe(3);
    expect(w.news[0].body).toContain("Scorers");
  });

  it("posts a Monday round-up once the user's league has played", () => {
    const w = game();
    playUntil(w, fakeSimulator, (x) => x.fixtures.filter((f) => f.result).length >= 10);
    let monday = w.meta.date;
    while (weekday(monday) !== 1) monday = addDays(monday, 1);
    // Make sure there were matches in the seven days before that Monday.
    const recent = w.fixtures.some((f) => f.result && f.date >= addDays(monday, -7));
    w.news = [];
    weeklyRoundups(w, monday);
    if (recent) {
      expect(w.news.some((n) => n.headline.startsWith("Round-up:"))).toBe(true);
    }
    weeklyRoundups(w, addDays(monday, 1)); // a Tuesday: nothing new
    expect(w.news.filter((n) => n.headline.startsWith("Round-up:")).length).toBe(recent ? 1 : 0);
  });

  it("fills a season's front page with varied stories", () => {
    const w = game(9);
    playUntil(w, fakeSimulator, (x) => x.fixtures.filter((f) => f.result).length >= 60);
    const cats = new Set(w.news.map((n) => n.category));
    expect(cats.has("results")).toBe(true);
    expect(w.news.filter((n) => n.headline.startsWith("Round-up:")).length).toBeGreaterThan(2);
    for (const n of w.news) expect(n.headline.length).toBeGreaterThan(5);
  });
});
