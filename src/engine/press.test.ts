import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { answerPress, pressAfterMatch, pressMorning, pressOpen, pressTransfer } from "./press";
import { overall } from "./ratings";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { Fixture, Player } from "./types";
import type { GameWorld } from "./world";

function save() {
  return newGame(syntheticSnapshot(2, 8, 3), { userClubId: "c11", startMode: "season-start", seed: 3 });
}

function mine(w: GameWorld): Player[] {
  return Object.values(w.players).filter((p) => p.clubId === "c11").sort((a, b) => overall(b) - overall(a));
}

/** The user's first fixture, played at home with this score. */
function result(w: GameWorld, us: number, them: number): Fixture {
  const f = w.fixtures.find((x) => x.homeId === "c11")!;
  w.meta.date = f.date;
  f.result = { homeGoals: us, awayGoals: them } as Fixture["result"];
  return f;
}

const mood = (w: GameWorld) => w.clubs.c11.fans?.mood ?? 50;

describe("press conferences", () => {
  it("a heavy defeat brings the press; answers move the squad and the fans, once each", () => {
    const w = save();
    const f = result(w, 0, 4);
    pressAfterMatch(w, f);
    const c = pressOpen(w)!;
    expect(c.kind).toBe("post");
    expect(c.questions[0].text).toContain("0-4 defeat");
    const team = mine(w).slice(0, 16);
    for (const p of team) p.morale = 50;
    const before = mood(w);
    expect(answerPress(w, 0, 0).ok).toBe(true); // "I take full responsibility": squad +2, fans +1
    expect(team.every((p) => p.morale === 52)).toBe(true);
    expect(mood(w)).toBe(before + 1);
    expect(answerPress(w, 0, 1).ok).toBe(false);
    expect(pressOpen(w)).toBeNull();
    expect(w.press!.log[0].text).toContain("I take full responsibility");
  });

  it("an ordinary game brings no press", () => {
    const w = save();
    const f = result(w, 1, 0);
    pressAfterMatch(w, f);
    expect(w.press?.pending ?? null).toBeNull();
  });

  it("a bold claim is judged by the result", () => {
    for (const [score, sign] of [[[2, 0], 1], [[0, 1], -1]] as const) {
      const w = save();
      const f = result(w, score[0], score[1]);
      w.press = { pending: null, log: [], claims: [{ kind: "win", fixtureId: f.id, text: "You promised a win", success: { fans: 4, squad: 2 }, fail: { fans: -6, squad: -2 } }] };
      const before = mood(w);
      pressAfterMatch(w, f);
      expect(w.press.claims).toHaveLength(0);
      expect(Math.sign(mood(w) - before)).toBe(sign);
    }
  });

  it("selling a player you said was going nowhere costs you with the fans", () => {
    const w = save();
    const p = mine(w)[0];
    w.press = { pending: null, log: [], claims: [{ kind: "keep", playerId: p.id, text: `You said ${p.name} was going nowhere`, success: { fans: 0, squad: 0 }, fail: { fans: -6, squad: 0 } }] };
    const before = mood(w);
    pressTransfer(w, p, "c11");
    expect(mood(w)).toBe(before - 6);
    expect(w.press.claims).toHaveLength(0);
  });

  it("an after-match conference not faced lapses after a few days", () => {
    const w = save();
    const f = result(w, 0, 3);
    pressAfterMatch(w, f);
    expect(w.press!.pending).not.toBeNull();
    w.meta.date = addDays(w.meta.date, 4);
    pressMorning(w);
    expect(w.press!.pending).toBeNull();
  });
});
