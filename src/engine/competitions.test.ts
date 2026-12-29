import { describe, expect, it } from "vitest";
import {
  advanceCompetitions, competitionsComplete, createPlayoff, createSeasonCompetitions, leaguePhaseTable,
  resolveTie, type CompWorld,
} from "./competitions";
import type { Entrants } from "./europe";
import { addDays } from "./calendar";
import { createRng, hashSeed, int } from "./rng";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

function world(): CompWorld {
  const snap = syntheticSnapshot(2, 20, 4);
  const w: CompWorld = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
  // The tests make the season's competitions themselves.
  const leagues = new Set(w.leagues.map((l) => l.id));
  w.fixtures = w.fixtures.filter((f) => leagues.has(f.competitionId));
  w.competitions = [];
  return w;
}

/** Give every unplayed fixture up to `date` a deterministic score (no match engine needed). */
function playTo(w: CompWorld, date: string): void {
  for (const f of w.fixtures) {
    if (f.result || f.date > date) continue;
    const rng = createRng(hashSeed(1, f.id));
    f.result = { homeGoals: int(rng, 0, 3), awayGoals: int(rng, 0, 2) };
  }
}

function europeEntrants(w: CompWorld): Entrants {
  const ucl = w.leagues.flatMap((l) => [...l.clubIds].sort((a, b) => w.clubs[b].reputation - w.clubs[a].reputation).slice(0, 10));
  return { ucl, uel: [], uecl: [] };
}

/** Run the season day by day until every competition has a winner. */
function runSeason(w: CompWorld): void {
  const dates = () => [...new Set(w.fixtures.filter((f) => !f.result).map((f) => f.date))].sort();
  for (let guard = 0; guard < 400 && !competitionsComplete(w); guard++) {
    const d = dates()[0];
    if (!d) break;
    playTo(w, d);
    w.meta.date = d;
    advanceCompetitions(w);
  }
}

describe("competitions", () => {
  it("creates a league phase where everyone plays 8 different opponents, 4 at home", () => {
    const w = world();
    const [europe] = createSeasonCompetitions(w, europeEntrants(w));
    expect(europe.kind).toBe("europe");
    expect(europe.clubIds).toHaveLength(20);
    const lp = w.fixtures.filter((f) => f.competitionId === europe.id);
    expect(lp).toHaveLength(80);
    for (const id of europe.clubIds) {
      const mine = lp.filter((f) => f.homeId === id || f.awayId === id);
      expect(mine).toHaveLength(8);
      const opponents = new Set(mine.map((f) => (f.homeId === id ? f.awayId : f.homeId)));
      expect(opponents.size).toBe(8);
      expect(mine.filter((f) => f.homeId === id).length).toBe(4);
    }
  });

  it("never puts a cup or European match within a day of a league match", () => {
    const w = world();
    createSeasonCompetitions(w, europeEntrants(w));
    const leagueDates = new Set(w.fixtures.filter((f) => w.leagues.some((l) => l.id === f.competitionId)).map((f) => f.date));
    const compDates = w.fixtures.filter((f) => !w.leagues.some((l) => l.id === f.competitionId)).map((f) => f.date);
    for (const d of compDates) expect(leagueDates.has(d)).toBe(false);
  });

  it("plays every competition through to a winner", () => {
    const w = world();
    const comps = createSeasonCompetitions(w, europeEntrants(w));
    expect(comps.map((c) => c.kind).sort()).toEqual(["cup", "cup", "europe"]);
    runSeason(w);
    expect(competitionsComplete(w)).toBe(true);
    const europe = comps.find((c) => c.kind === "europe")!;
    expect(europe.rounds.map((r) => r.name)).toEqual(["Knockout play-offs", "Quarter-finals", "Semi-finals", "Final"]);
    // The four direct qualifiers are the top four of the league phase.
    const table = leaguePhaseTable(w, europe).map((r) => r.clubId);
    expect(europe.direct).toEqual(table.slice(0, 4));
    // A domestic cup with 20 clubs: 8 play a first round, 12 get byes, then 16 → 1.
    const cup = comps.find((c) => c.kind === "cup")!;
    expect(cup.rounds.map((r) => r.name)).toEqual(["First round", "Round of 16", "Quarter-finals", "Semi-finals", "Final"]);
    expect(cup.rounds[1].ties).toHaveLength(8);
    expect(w.news.some((n) => n.headline.includes("win the"))).toBe(true);
  });

  it("finishes every cup with the season, even in a country whose league runs to December (Norway)", () => {
    const w = world();
    const league = w.leagues[1];
    const old = league.id;
    league.id = "nor1";
    for (const id of league.clubIds) w.clubs[id].leagueId = "nor1";
    for (const f of w.fixtures) if (f.competitionId === old) f.competitionId = "nor1";
    const seasonEnd = w.fixtures.filter((f) => f.competitionId !== "nor1").map((f) => f.date).sort().pop()!;
    // Its next season's fixtures, March to December, are already in the list.
    w.fixtures.filter((f) => f.competitionId === "nor1").pop()!.date = `${seasonEnd.slice(0, 4)}-12-04`;
    const cups = createSeasonCompetitions(w, europeEntrants(w)).filter((c) => c.kind === "cup");
    expect(cups).toHaveLength(2);
    // The season waits for every cup's winner, so each final comes soon after the other leagues end.
    for (const c of cups) expect(c.plan[c.plan.length - 1].dates[0] <= addDays(seasonEnd, 14)).toBe(true);
  });

  it("settles a level two-legged tie on penalties, the same way every time", () => {
    const w = world();
    const [a, b, c, d] = w.leagues[0].clubIds;
    const po = createPlayoff(w, {
      id: "eng-playoff", name: "Play-off", shortName: "PO", country: "ENG", clubs: [a, b, c, d],
      afterDate: w.meta.date, twoLegs: true, promotion: undefined,
    });
    const tie = po.rounds[0].ties[0];
    expect([tie.aId, tie.bId]).toEqual([a, d]); // 1 v 4
    for (const id of tie.legs) w.fixtures.find((f) => f.id === id)!.result = { homeGoals: 1, awayGoals: 1 };
    resolveTie(w, tie);
    expect(tie.penalties).toBeDefined();
    expect(tie.penalties!.a).not.toBe(tie.penalties!.b);
    const first = tie.winnerId;
    tie.winnerId = null;
    resolveTie(w, tie);
    expect(tie.winnerId).toBe(first);
  });
});

describe("competition calendar", () => {
  it("puts every European knockout round after the one before it", () => {
    const w = world();
    const [europe] = createSeasonCompetitions(w, europeEntrants(w));
    const lpEnd = europe.leaguePhase!.dates[europe.leaguePhase!.dates.length - 1];
    let last = lpEnd;
    for (const step of europe.plan) {
      for (const d of step.dates) {
        expect(d > last).toBe(true);
        last = d;
      }
    }
  });
});
