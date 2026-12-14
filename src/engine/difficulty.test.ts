import { describe, expect, it } from "vitest";
import { DIFFICULTY, type Difficulty } from "./difficulty";
import { addDays } from "./calendar";
import { boardStanding, userBoardRisk, userManager } from "./managers";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { sellerTerms, type MarketContext } from "./transfers/policy";

const summer: MarketContext = { date: "2026-07-15", window: "summer", european: new Set(), doomed: new Set(), top4: new Set(), zone: new Set(), played: new Map() };

function save(difficulty?: Difficulty) {
  const snap = syntheticSnapshot(1, 8, 4);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed: 4, difficulty,
    manager: { name: "Tester", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
  });
}

describe("difficulty", () => {
  it("is normal unless chosen, and older saves read as normal", () => {
    expect(save().meta.difficulty).toBe("normal");
    const w = save("hard");
    expect(w.meta.difficulty).toBe("hard");
    delete w.meta.difficulty;
    expect(boardStanding(w)).not.toBeNull();
  });

  it("gives the user more to spend on easy and less on hard, and no one else", () => {
    const [easy, normal, hard] = (["easy", "normal", "hard"] as const).map(save);
    const me = normal.meta.userClubId;
    const budget = (w: typeof normal, id = me) => w.clubs[id].finances.transferBudget;
    expect(budget(easy)).toBeGreaterThan(budget(normal));
    expect(budget(hard)).toBeLessThan(budget(normal));
    expect(Math.abs(budget(easy) - budget(normal) * DIFFICULTY.easy.budget)).toBeLessThanOrEqual(250_000);
    // Easy's extra money comes in as owner cash, so spending it doesn't put the club in the red.
    expect(easy.clubs[me].finances.balance - normal.clubs[me].finances.balance).toBe(budget(easy) - budget(normal));
    expect(easy.clubs[me].finances.wageBudget).toBeGreaterThan(normal.clubs[me].finances.wageBudget);
    const other = normal.leagues[0].clubIds[1];
    expect(budget(easy, other)).toBe(budget(normal, other));
    expect(budget(hard, other)).toBe(budget(normal, other));
  });

  it("makes the board more patient on easy and less on hard", () => {
    const risk = (d: Difficulty) => {
      const w = save(d);
      const m = userManager(w)!;
      m.since = addDays(w.meta.date, -400);
      m.reputation = w.clubs[w.meta.userClubId].reputation;
      // Ten straight defeats.
      const id = w.meta.userClubId;
      const games = w.fixtures.filter((f) => f.competitionId === w.clubs[id].leagueId && (f.homeId === id || f.awayId === id)).sort((a, b) => a.date.localeCompare(b.date));
      for (const f of games.slice(0, 10)) f.result = f.homeId === id ? { homeGoals: 0, awayGoals: 3 } : { homeGoals: 3, awayGoals: 0 };
      return userBoardRisk(w, w.clubs[id], m, w.meta.date).hazard;
    };
    expect(risk("normal")).toBeGreaterThan(0);
    expect(risk("easy")).toBeLessThan(risk("normal"));
    expect(risk("hard")).toBeGreaterThan(risk("normal"));
    expect(boardStanding(save("hard"))!.reasons.some((r) => /Hard difficulty/.test(r))).toBe(true);
    expect(boardStanding(save("normal"))!.reasons.some((r) => /difficulty/.test(r))).toBe(false);
  });

  it("changes what selling clubs ask the user, not what they ask other clubs", () => {
    const terms = (d: Difficulty, user: boolean) => {
      const w = save(d);
      const ids = w.leagues[0].clubIds;
      const seller = w.clubs[ids[3]];
      const buyer = w.clubs[user ? w.meta.userClubId : ids[2]];
      const squad = Object.values(w.players).filter((p) => p.clubId === seller.id);
      const p = squad[squad.length - 1];
      p.joined = "2020-07-01";
      return sellerTerms(w, p, squad, seller, buyer, summer);
    };
    const normal = terms("normal", true);
    expect(normal.block).toBeNull();
    expect(terms("hard", true).premium).toBeCloseTo(normal.premium * DIFFICULTY.hard.prices);
    expect(terms("easy", true).premium).toBeCloseTo(normal.premium * DIFFICULTY.easy.prices);
    expect(terms("hard", false)).toEqual(terms("normal", false));
  });
});
