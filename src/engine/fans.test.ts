import { describe, expect, it } from "vitest";
import { addDays, weekday } from "./calendar";
import { FAN_TUNING, fanLabel, fansTransfer, fansWeek } from "./fans";
import { matchdayPerGame } from "./finance";
import { boardRisk, userManager } from "./managers";
import { overall } from "./ratings";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import { RIVALRIES } from "./transfers/rivals";
import type { GameWorld } from "./world";

function save() {
  return newGame(syntheticSnapshot(2, 8, 3), { userClubId: "c11", startMode: "season-start", seed: 3,
    manager: { name: "You", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true } });
}

function monday(d: string): string {
  while (weekday(d) !== 1) d = addDays(d, 1);
  return d;
}

/** The user's league games so far: W 3-0, L 0-3. */
function results(w: GameWorld, run: string) {
  const games = w.fixtures.filter((f) => f.competitionId === w.clubs.c11.leagueId && (f.homeId === "c11" || f.awayId === "c11")).sort((a, b) => a.date.localeCompare(b.date));
  [...run].forEach((r, i) => {
    const [us, them] = r === "W" ? [3, 0] : [0, 3];
    games[i].result = games[i].homeId === "c11" ? { homeGoals: us, awayGoals: them } : { homeGoals: them, awayGoals: us };
  });
  return games;
}

describe("the fans", () => {
  it("results alone make them unhappy at worst; a derby defeat on top makes them angry", () => {
    const w = save();
    const games = results(w, "LLLLLLLL");
    const day = monday(addDays(games[7].date, 1));
    w.meta.date = day;
    fansWeek(w, day);
    const alone = w.clubs.c11.fans!;
    expect(alone.mood).toBeGreaterThanOrEqual(20);
    expect(["Unhappy", "Restless"]).toContain(alone.label);

    const v = save();
    const g2 = results(v, "LLLLLLLL");
    const rival = g2[6].homeId === "c11" ? g2[6].awayId : g2[6].homeId;
    RIVALRIES.push({ a: "c11", b: rival, tier: 1, names: "test", evidence: "test" });
    try {
      const d2 = monday(addDays(g2[7].date, 1));
      v.meta.date = d2;
      v.clubs.c11.fans = { mood: 50, label: "Content", events: [], checked: addDays(d2, -21) };
      fansWeek(v, d2);
      const f = v.clubs.c11.fans!;
      expect(f.events.some((e) => /Lost the derby/.test(e.text))).toBe(true);
      expect(f.mood).toBeLessThan(alone.mood);
    } finally {
      RIVALRIES.pop();
    }
  });

  it("selling a favourite upsets them, more to the rivals; signing a star lifts the buyer's", () => {
    const w = save();
    const seller = w.clubs.c11;
    const buyer = w.clubs.c12;
    seller.fans = { mood: 50, label: "Content", events: [], checked: w.meta.date };
    buyer.fans = { mood: 50, label: "Content", events: [], checked: w.meta.date };
    const best = Object.values(w.players).filter((p) => p.clubId === "c11").sort((a, b) => overall(b) - overall(a))[0];
    fansTransfer(w, best, "c11", buyer);
    expect(seller.fans.events[0].delta).toBe(FAN_TUNING.soldFavourite);
    RIVALRIES.push({ a: "c11", b: "c12", tier: 2, names: "test", evidence: "test" });
    try {
      fansTransfer(w, best, "c11", buyer);
      expect(seller.fans.events[0].delta).toBe(FAN_TUNING.soldFavourite + FAN_TUNING.soldToRivals);
    } finally {
      RIVALRIES.pop();
    }
    const top = Object.values(w.players).filter((p) => p.clubId === "c12").sort((a, b) => overall(b) - overall(a))[0];
    if (overall(best) >= overall(top)) expect(buyer.fans.events[0].delta).toBe(FAN_TUNING.starSigning);
  });

  it("protesting fans make the board quicker, and fill fewer seats", () => {
    expect(fanLabel(5)).toBe("Protesting");
    expect(fanLabel(20)).toBe("Unhappy");
    const w = save();
    const m = userManager(w)!;
    m.since = addDays(w.meta.date, -400);
    results(w, "WLLLLLL");
    const calm = boardRisk(w, w.clubs.c11, m, w.meta.date).hazard;
    expect(calm).toBeGreaterThan(0);
    const league = w.leagues.find((l) => l.id === w.clubs.c11.leagueId)!;
    const usual = matchdayPerGame(w.clubs.c11, league);
    w.clubs.c11.fans = { mood: 5, label: "Protesting", events: [], checked: w.meta.date };
    expect(boardRisk(w, w.clubs.c11, m, w.meta.date).hazard).toBeCloseTo(calm * FAN_TUNING.board.Protesting!, 6);
    expect(matchdayPerGame(w.clubs.c11, league)).toBeLessThan(usual);
  });
});
