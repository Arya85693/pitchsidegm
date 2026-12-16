import { describe, expect, it } from "vitest";
import { advanceCompetitions, competitionsComplete, type CompWorld } from "./competitions";
import { weekday } from "./calendar";
import { EUROPE_COMPS, europeEntrants, GUEST_LEAGUE } from "./europe";
import { overall } from "./ratings";
import { createRng, hashSeed, int } from "./rng";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { SnapshotEurope } from "./types";

const COUNTRIES = ["SCO", "AUT", "SUI", "GRE", "CZE", "DEN", "NOR", "POL", "CRO", "SRB", "UKR", "SWE", "ISR", "CYP", "ROU", "HUN", "BUL", "SVK", "SVN", "AZE"];

/** Two leagues of 20 (England and Spain) and 120 clubs from 20 other countries. */
function world(): CompWorld {
  const snap = syntheticSnapshot(2, 20, 4);
  const others: SnapshotEurope["others"] = Array.from({ length: 120 }, (_, i) => ({
    id: `g${i}`, fotmobId: 9000 + i, name: `Guest ${i}`, shortName: `Guest ${i}`, badgeUrl: "",
    country: COUNTRIES[i % COUNTRIES.length], elo: 1450 + ((i * 37) % 300), entered: "ucl",
  }));
  snap.europe = { season: "2025/2026", competitions: {}, others };
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
}

function playTo(w: CompWorld, date: string): void {
  for (const f of w.fixtures) {
    if (f.result || f.date > date) continue;
    const rng = createRng(hashSeed(1, f.id));
    f.result = { homeGoals: int(rng, 0, 3), awayGoals: int(rng, 0, 2) };
  }
}

function runSeason(w: CompWorld): void {
  for (let guard = 0; guard < 600 && !competitionsComplete(w); guard++) {
    const d = [...new Set(w.fixtures.filter((f) => !f.result).map((f) => f.date))].sort()[0];
    if (!d) break;
    playTo(w, d);
    w.meta.date = d;
    advanceCompetitions(w);
  }
}

describe("European competitions", () => {
  const w = world();

  it("adds the clubs from outside the game with full squads, in a league that isn't played", () => {
    const league = w.leagues.find((l) => l.id === GUEST_LEAGUE.id)!;
    expect(league.external).toBe(true);
    expect(league.clubIds).toHaveLength(120);
    const squad = Object.values(w.players).filter((p) => p.clubId === "g0");
    expect(squad).toHaveLength(24);
    expect(squad.filter((p) => p.positions[0] === "GK")).toHaveLength(3);
    // The best players are spread over the team, not three keepers.
    const all = Object.values(w.players).filter((p) => p.clubId?.startsWith("g"));
    const keepersInBest = league.clubIds.map((id) => all.filter((p) => p.clubId === id).sort((a, b) => overall(b) - overall(a)).slice(0, 3).filter((p) => p.positions[0] === "GK").length);
    expect(keepersInBest.reduce((a, b) => a + b, 0) / keepersInBest.length).toBeLessThan(0.6);
    expect(w.fixtures.some((f) => f.competitionId === GUEST_LEAGUE.id)).toBe(false);
  });

  it("keeps a guest club's real squad as it is, with its own colours and ground", () => {
    const snap = syntheticSnapshot(2, 20, 4);
    // A real squad of 23: two league clubs' players, moved to the guest club.
    const donors = snap.leagues[0].clubIds.slice(1, 3);
    const real = snap.players.filter((p) => p.clubId && donors.includes(p.clubId)).slice(0, 23).map((p) => ({ ...p, id: `r${p.id}`, clubId: "g0" }));
    const others: SnapshotEurope["others"] = Array.from({ length: 120 }, (_, i) => ({
      id: `g${i}`, fotmobId: 9000 + i, name: `Guest ${i}`, shortName: `Guest ${i}`, badgeUrl: "",
      country: COUNTRIES[i % COUNTRIES.length], elo: 1450 + ((i * 37) % 300), entered: "ucl",
      ...(i === 0 ? { colors: { primary: "#018749", secondary: "#FFFFFF" }, stadium: "Celtic Park", capacity: 60411 } : {}),
    }));
    snap.europe = { season: "2025/2026", competitions: {}, others, players: real };
    const g = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
    const squad = Object.values(g.players).filter((p) => p.clubId === "g0");
    expect(squad.map((p) => p.id).sort()).toEqual(real.map((p) => p.id).sort());
    expect(squad.every((p) => !p.generated)).toBe(true);
    expect(g.clubs.g0.colors.primary).toBe("#018749");
    expect(g.clubs.g0.stadium).toBe("Celtic Park");
    // Clubs without a real squad still get one made up.
    expect(Object.values(g.players).filter((p) => p.clubId === "g1")).toHaveLength(24);
  });

  it("draws three league phases of 36 by UEFA's rules", () => {
    const seen = new Set<string>();
    for (const def of EUROPE_COMPS) {
      const comp = w.competitions!.find((c) => c.id === def.id)!;
      expect(comp.clubIds).toHaveLength(36);
      for (const id of comp.clubIds) {
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
      const lp = w.fixtures.filter((f) => f.competitionId === def.id);
      expect(lp).toHaveLength((36 * def.matchdays) / 2);
      for (const id of comp.clubIds) {
        const mine = lp.filter((f) => f.homeId === id || f.awayId === id);
        expect(mine).toHaveLength(def.matchdays);
        expect(mine.filter((f) => f.homeId === id)).toHaveLength(def.matchdays / 2);
        expect(new Set(mine.map((f) => f.round)).size).toBe(def.matchdays);
        const country = w.clubs[id].country;
        const opp = mine.map((f) => w.clubs[f.homeId === id ? f.awayId : f.homeId].country);
        expect(opp).not.toContain(country);
        for (const c of new Set(opp)) expect(opp.filter((x) => x === c).length).toBeLessThanOrEqual(2);
      }
      // Champions League on Tuesday and Wednesday, the others on Thursday.
      const days = new Set(lp.map((f) => weekday(f.date)));
      expect([...days].sort()).toEqual(def.id === "ucl" ? [2, 3] : [4]);
    }
  });

  it("plays every competition to a winner through the round of 16 bracket", () => {
    runSeason(w);
    expect(competitionsComplete(w)).toBe(true);
    for (const def of EUROPE_COMPS) {
      const comp = w.competitions!.find((c) => c.id === def.id)!;
      expect(comp.rounds.map((r) => r.name)).toEqual(["Knockout play-offs", "Round of 16", "Quarter-finals", "Semi-finals", "Final"]);
      expect(comp.rounds[0].ties).toHaveLength(8);
      // Every club straight through is in the round of 16, and two of them never meet there.
      const r16 = comp.rounds[1].ties;
      for (const t of r16) expect(comp.direct).toContain(t.bId);
      expect(comp.winnerId).toBeTruthy();
    }
    const finals = EUROPE_COMPS.map((d) => w.competitions!.find((c) => c.id === d.id)!.rounds[4].dates[0]);
    expect(finals[1] < finals[2] && finals[2] < finals[0]).toBe(true);
  });

  it("puts the holders in next season's Champions League and pairs them in the Super Cup", () => {
    const ucl = w.competitions!.find((c) => c.id === "ucl")!.winnerId!;
    const uel = w.competitions!.find((c) => c.id === "uel")!.winnerId!;
    const record = { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null };
    const next = europeEntrants(w, record);
    expect(next.ucl).toContain(ucl);
    expect(next.ucl).toContain(uel);
  });

  it("a smaller country's clubs qualify on strength: a strong champion gets in, a weak one drops out", () => {
    const snap = syntheticSnapshot(3, 12, 4);
    snap.leagues[2].country = "SCO";
    for (const c of snap.clubs) if (c.leagueId === snap.leagues[2].id) c.country = "SCO";
    const others: SnapshotEurope["others"] = Array.from({ length: 120 }, (_, i) => ({
      id: `g${i}`, fotmobId: 9000 + i, name: `Guest ${i}`, shortName: `Guest ${i}`, badgeUrl: "",
      country: COUNTRIES[(i % (COUNTRIES.length - 1)) + 1], elo: 1450 + ((i * 37) % 300), entered: "ucl",
    }));
    snap.europe = { season: "2025/2026", competitions: {}, others };
    const v = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 });
    const sco = v.leagues.find((l) => l.country === "SCO")!;
    const order = [...sco.clubIds];
    const record = { season: v.meta.season, tables: { [sco.id]: order.map((clubId) => ({ clubId, played: 38, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 })) }, champions: {}, topScorers: {}, userFinish: null };
    const champion = v.clubs[order[0]];
    const all = (e: ReturnType<typeof europeEntrants>) => [...e.ucl, ...e.uel, ...e.uecl];
    champion.reputation = 95;
    champion.prestige = 95;
    expect(europeEntrants(v, record).ucl).toContain(champion.id);
    // The 5th and below have no place: three league places, and the cup's, which goes down the table without a winner.
    expect(all(europeEntrants(v, record))).not.toContain(order[4]);
    champion.reputation = 5;
    champion.prestige = 5;
    expect(europeEntrants(v, record).ucl).not.toContain(champion.id);
  });
});

describe("the real world's European season", () => {
  it("has the Champions League, Europa League and Conference League with the international windows loaded", async () => {
    const { readFileSync } = await import("node:fs");
    const { setIntlData } = await import("./international");
    const snap = JSON.parse(readFileSync("public/data/world.json", "utf8"));
    setIntlData(JSON.parse(readFileSync("public/data/international.json", "utf8")));
    try {
      const w = newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4 }) as CompWorld;
      const ids = (w.competitions ?? []).map((c) => c.id);
      for (const def of EUROPE_COMPS) expect(ids).toContain(def.id);
      // No club plays twice on one day.
      const seen = new Set<string>();
      for (const f of w.fixtures) for (const id of [f.homeId, f.awayId]) {
        expect(seen.has(id + f.date)).toBe(false);
        seen.add(id + f.date);
      }
    } finally {
      setIntlData(null);
    }
  }, 120_000);
});
