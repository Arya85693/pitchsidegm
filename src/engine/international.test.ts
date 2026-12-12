import { afterEach, describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { groupTable, intlDay, pickSquad, setIntlData, tieResult, windowDates, windowDays, type IntlData } from "./international";
import { isAvailable, newGame, playDay } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { GameWorld } from "./world";

const UEFA = ["ENG", "SCO", "WAL", "NIR", "ESP", "FRA", "GER", "ITA", "POR", "NED", "BEL", "CRO", "SUI", "DEN", "AUT", "SWE",
  "NOR", "POL", "SRB", "TUR", "UKR", "CZE", "HUN", "GRE", "ROU", "SVK", "SVN", "IRL", "ISL", "FIN", "ALB", "BIH"];

function data(extra: IntlData["competitions"] = {}): IntlData {
  return {
    nations: [
      ...UEFA.map((code, i) => ({ code, name: code, conf: "UEFA" as const, elo: 2100 - i * 15 })),
      ...["MAR", "SEN", "KEN", "NGA"].map((code, i) => ({ code, name: code, conf: "CAF" as const, elo: 1800 - i * 60 })),
    ],
    competitions: extra,
  };
}

function game(): GameWorld {
  return newGame(syntheticSnapshot(2, 8, 5), { userClubId: "c11", startMode: "season-start", seed: 5 });
}

afterEach(() => setIntlData(null));

describe("international windows", () => {
  it("sit around the club calendar's free weekends, and keep cups and Europe out", () => {
    expect(windowDates(2027, 9)).toEqual(["2027-09-02", "2027-09-05"]);
    expect(windowDates(2028, 3)).toEqual(["2028-03-23", "2028-03-26"]);
    const days = windowDays({ intl: { comps: [] } as never }, 2027);
    // From the Monday players meet up to the Tuesday they're back.
    expect(days.has("2027-08-30") && days.has("2027-09-07")).toBe(true);
    expect(days.has("2027-09-08")).toBe(false);
  });

  it("picks three keepers and a balanced squad", () => {
    const w = game();
    const squad = pickSquad(Object.values(w.players).sort(() => 0), 23);
    expect(squad).toHaveLength(23);
    expect(squad.filter((p) => p.positions[0] === "GK")).toHaveLength(3);
  });
});

describe("a Nations League group", () => {
  it("is played in the windows: players called up miss their clubs' games, win caps and come back", () => {
    const dates = ["2026-09-24", "2026-09-27", "2026-10-01", "2026-10-04", "2026-11-12", "2026-11-15"];
    const teams = ["ENG", "SCO", "WAL", "NIR"];
    const pairs = [[0, 1], [2, 3], [1, 2], [3, 0], [0, 2], [1, 3], [1, 0], [3, 2], [2, 1], [0, 3], [2, 0], [3, 1]];
    const matches = pairs.map(([h, a], i) => ({ date: dates[Math.floor(i / 2)], home: teams[h], away: teams[a], group: "Group 1", stage: null, score: null }));
    setIntlData(data({ nlA: { groups: { "1": teams }, matches } }));
    const w = game();
    const nl = w.intl!.comps.find((c) => c.id === "nl-2026")!;
    expect(nl.matches).toHaveLength(12);
    let sawAway = false;
    while (w.meta.date < "2026-11-20") {
      playDay(w, fakeSimulator);
      const away = Object.values(w.players).filter((p) => p.away && p.away.until > w.meta.date);
      if (away.length) {
        sawAway = true;
        expect(away.every((p) => !isAvailable(p, w.meta.date))).toBe(true);
      }
    }
    expect(sawAway).toBe(true);
    expect(nl.matches.every((m) => m.score)).toBe(true);
    expect(groupTable(w, nl, "A1").reduce((s, r) => s + r.played, 0)).toBe(24);
    const capped = Object.values(w.players).filter((p) => p.intl && p.intl.caps > 0);
    expect(capped.length).toBeGreaterThanOrEqual(11);
    expect(capped.every((p) => p.nationality === "ENG")).toBe(true);
    // Everyone is back with his club once the window is over.
    expect(Object.values(w.players).filter((p) => p.away).length).toBe(0);
    // One group in League A: no quarter-finals; promotion and relegation recorded.
    expect(nl.done).toBe(true);
    expect(nl.moves?.down).toHaveLength(1);
  });
});

describe("AFCON qualifying", () => {
  it("sends a host through with the best of the rest", () => {
    const teams = ["SEN", "KEN", "NGA", "MAR"];
    const pairs = [[0, 1], [2, 3], [1, 2], [3, 0], [0, 2], [1, 3], [1, 0], [3, 2], [2, 1], [0, 3], [2, 0], [3, 1]];
    const days = ["2026-09-24", "2026-09-27", "2026-10-01", "2026-10-04", "2026-11-12", "2026-11-15"];
    const matches = pairs.map(([h, a], i) => ({ date: days[Math.floor(i / 2)], home: teams[h], away: teams[a], group: "Group D", stage: null, score: null }));
    setIntlData(data({ afconQual: { groups: { D: teams }, matches } }));
    const w = game();
    while (w.meta.date < "2026-11-20") playDay(w, fakeSimulator);
    const q = w.intl!.comps.find((c) => c.id === "afconq-2027")!;
    expect(q.done).toBe(true);
    expect(q.qualified).toHaveLength(2);
    expect(q.qualified).toContain("KEN");
    const table = groupTable(w, q, "D").map((r) => r.code).filter((c) => c !== "KEN");
    expect(q.qualified).toContain(table[0]);
  });
});

describe("a tournament", () => {
  it("draws groups, takes the best thirds into the round of 16 and crowns a winner", () => {
    setIntlData(data());
    const w = game();
    // No qualifying in this data: Euro 2028 is drawn by rating in April.
    for (let d = "2028-04-15"; d <= "2028-07-20"; d = addDays(d, 1)) {
      w.meta.date = d;
      intlDay(w, d);
    }
    const euro = w.intl!.comps.find((c) => c.id === "euro-2028")!;
    expect(euro.groups).toHaveLength(6);
    expect(euro.groups.flatMap((g) => g.teams)).toHaveLength(24);
    // The hosts that play are in the first groups.
    expect(euro.groups[0].teams[0]).toBe("ENG");
    const r16 = euro.matches.filter((m) => m.round === "Round of 16");
    expect(r16).toHaveLength(8);
    const thirds = euro.groups.map((g) => groupTable(w, euro, g.name)[2].code);
    expect(r16.flatMap((m) => [m.home, m.away]).filter((c) => thirds.includes(c))).toHaveLength(4);
    const groupOf = (c: string) => euro.groups.find((g) => g.teams.includes(c))!.name;
    expect(r16.every((m) => groupOf(m.home) !== groupOf(m.away))).toBe(true);
    expect(euro.done).toBe(true);
    expect(euro.winner).toBe(tieResult(euro, "Final", 0)!.winner);
    expect(w.intl!.honours.map((h) => h.comp)).toContain("euro-2028");
    expect(euro.matches).toHaveLength(36 + 8 + 4 + 2 + 1);
  });
});
