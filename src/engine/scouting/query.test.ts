import { describe, expect, it } from "vitest";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import type { League, Player } from "../types";
import { parseQuery, searchByName, type QueryContext } from "./query";
import { scout } from "./search";

const leagues = [
  { id: "eng1", name: "Premier League", country: "ENG" },
  { id: "esp1", name: "LaLiga", country: "ESP" },
  { id: "ger1", name: "Bundesliga", country: "GER" },
  { id: "ita1", name: "Serie A", country: "ITA" },
  { id: "fra1", name: "Ligue 1", country: "FRA" },
] as League[];
const named = (id: string, name: string, value = 50e6) => ({ id, name, value, positions: ["RW"] }) as unknown as Player;
const ctx: QueryContext = {
  leagues,
  players: [named("p1", "Bukayo Saka", 120e6), named("p2", "Lamine Yamal", 180e6), named("p3", "Kylian Mbappé", 160e6), named("p4", "Erling Haaland", 180e6)],
  seasonEndYear: 2027,
};
const q = (s: string) => parseQuery(s, ctx);

describe("plain-English scouting queries", () => {
  // Each case: the query, and the filters it must produce.
  const cases: [string, Record<string, unknown>][] = [
    ["left back under 23 under €10M", { positions: ["LB", "LWB"], maxAge: 22, maxValue: 10_000_000 }],
    ["fast winger", { positions: ["LW", "RW", "LM", "RM"], minAttrs: { pace: 80 } }],
    ["players like Lamine Yamal under $30M", { similarTo: "p2", maxValue: 27_600_000 }],
    ["cheap striker with 10+ goals", { positions: ["ST"], maxValue: 10_000_000, minGoals: 10 }],
    ["tall centre-back in the premier league", { positions: ["CB"], minHeight: 188, leagueIds: ["eng1"] }],
    ["young french midfielder", { groups: ["MID"], maxAge: 21, nationalities: ["FRA"] }],
    ["goalkeeper aged 20-25", { positions: ["GK"], minAge: 20, maxAge: 25 }],
    ["experienced defensive midfielder for under 5m", { positions: ["DM"], minAge: 29, maxValue: 5_000_000 }],
    ["wonderkid", { maxAge: 21, minPotential: 85 }],
    ["free agent striker", { positions: ["ST"], contractExpiresBy: 2027 }],
    ["creative attacking midfielder from serie a", { positions: ["AM"], minAttrs: { vision: 78 }, leagueIds: ["ita1"] }],
    ["the next Haaland", { similarTo: "p4" }],
    ["strong ball-winner", { minAttrs: { strength: 80, tackling: 78 } }],
    ["right back over 30", { positions: ["RB", "RWB"], minAge: 31 }],
    ["u21 centre back", { positions: ["CB"], maxAge: 20 }],
    ["world class winger", { minOverall: 85 }],
    ["clinical finisher in la liga", { minAttrs: { finishing: 80 }, leagueIds: ["esp1"] }],
    ["brazilian dribbler under £20m", { nationalities: ["BRA"], minAttrs: { dribbling: 80 }, maxValue: 23_400_000 }],
    ["rated 80+ full-back", { minOverall: 80, positions: ["LB", "RB", "LWB", "RWB"] }],
    ["left back with wages under 50k a week", { positions: ["LB", "LWB"], maxWage: 50_000 }],
    ["I am looking for a striker", { positions: ["ST"] }],
  ];

  it("reads \"a week\" as part of the wage and \"am\" as an ordinary word", () => {
    expect(q("wages under 50k a week").leftover).toEqual([]);
    const r = q("I am looking for a striker");
    expect(r.leftover).toEqual([]);
    expect(r.filters.positions).toEqual(["ST"]);
  });

  for (const [text, expected] of cases) {
    it(`"${text}"`, () => {
      const { filters } = q(text);
      expect(filters).toMatchObject(expected);
    });
  }

  it("reports words it didn't understand", () => {
    expect(q("left footed banana striker").leftover).toEqual(expect.arrayContaining(["banana"]));
  });

  it("doesn't mistake an age for a price or a price for an age", () => {
    const f = q("striker under 25 under 40m").filters;
    expect(f.maxAge).toBe(24);
    expect(f.maxValue).toBe(40_000_000);
  });
});

describe("scout search", () => {
  it("returns only players matching the filters, best first, with reasons", () => {
    const world = newGame(syntheticSnapshot(2, 6, 1), { userClubId: "c11", startMode: "season-start", seed: 1 });
    const rows = scout(world, { groups: ["DEF"], maxAge: 30, excludeClubId: "c11" }, 20);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(["RB", "CB", "LB", "RWB", "LWB"]).toContain(r.player.positions[0]);
      expect(r.age).toBeLessThanOrEqual(30);
      expect(r.player.clubId).not.toBe("c11");
      expect(r.reasons.length).toBeGreaterThan(0);
    }
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].overall).toBeGreaterThanOrEqual(rows[i].overall);
  });

  it("similar-player search ranks by similarity and puts identical profiles at 100", () => {
    const world = newGame(syntheticSnapshot(1, 6, 2), { userClubId: "c11", startMode: "season-start", seed: 1 });
    const target = Object.values(world.players).find((p) => p.positions[0] === "ST")!;
    const twin = Object.values(world.players).find((p) => p.positions[0] === "ST" && p.id !== target.id)!;
    twin.attrs = { ...target.attrs };
    const rows = scout(world, { similarTo: target.id }, 10);
    expect(rows[0].player.id).toBe(twin.id);
    expect(rows[0].similarity).toBe(100);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].similarity!).toBeGreaterThanOrEqual(rows[i].similarity!);
  });
});

describe("searchByName", () => {
  const players = [
    named("a", "Bukayo Saka", 120e6),
    named("b", "Bruno Fernandes", 50e6),
    named("c", "Bruno Guimarães", 80e6),
    named("d", "Martin Ødegaard", 90e6),
    named("e", "Benjamin Šeško", 70e6),
    named("f", "N'Golo Kanté", 5e6),
    named("g", "Kevin De Bruyne", 20e6),
    named("h", "Old Player", 1e6),
    named("i", "Aaron Wan-Bissaka", 30e6),
    named("j", "Issa Kaboré", 10e6),
  ];
  players[7].retired = "2025/2026";
  const ids = (text: string) => searchByName(text, players).map((p) => p.id);

  it("finds players by surname, first name or both, ignoring case and accents", () => {
    expect(ids("saka")).toEqual(["a"]); // not Wan-Bissaka or "Issa Kaboré"
    expect(ids("BRUNO")).toEqual(["c", "b"]);
    expect(ids("bruno fer")).toEqual(["b"]);
    expect(ids("odegaard")).toEqual(["d"]);
    expect(ids("sesko")).toEqual(["e"]);
    expect(ids("ngolo")).toEqual(["f"]);
    expect(ids("de bruyne")).toEqual(["g"]);
  });

  it("ignores very short text, retired players and words that are not in a name", () => {
    expect(ids("sa")).toEqual([]);
    expect(ids("old player")).toEqual([]);
    expect(ids("fast left back")).toEqual([]);
  });
});
