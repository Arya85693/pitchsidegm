import { describe, expect, it } from "vitest";
import {
  MANAGER_TUNING, appoint, freeAgents, managerBoost, managerOf, sack, sackRisk, styleFromTactics, systemFit,
} from "./managers";
import { newGame, playUntil } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";

function setup(seed = 3) {
  return newGame(syntheticSnapshot(2, 8, seed), { userClubId: "c11", startMode: "season-start", seed });
}

describe("managers", () => {
  it("gives every computer club a manager, the user none, and fills the free-agent pool", () => {
    const w = setup();
    for (const club of Object.values(w.clubs)) {
      if (club.id === "c11") expect(club.managerId).toBeNull();
      else expect(managerOf(w, club.id)?.clubId).toBe(club.id);
    }
    expect(freeAgents(w).length).toBe(MANAGER_TUNING.freePool);
    expect(Object.values(w.clubs).every((c) => (c.board?.expected ?? 0) > 0)).toBe(true);
  });

  it("plays the manager's formation and rates players by how they suit his style", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const m = managerOf(w, club.id)!;
    expect(club.tactics.formation).toBe(m.style.formation);

    // A runner and a passer of the same level: the pressing side prefers the runner.
    const base = Object.values(w.players).find((p) => p.clubId === club.id && p.positions[0] === "CM")!;
    const runner = { ...base, id: "x1", attrs: { ...base.attrs, stamina: 90, pace: 85, tackling: 80, passing: 55, vision: 55, dribbling: 55 } };
    const passer = { ...base, id: "x1", attrs: { ...base.attrs, stamina: 55, pace: 55, tackling: 55, passing: 90, vision: 85, dribbling: 80 } };
    m.style = { ...m.style, pressing: 0.95, possession: 0.1, directness: 0.5 };
    expect(systemFit(w, runner)).toBeGreaterThan(systemFit(w, passer));
    m.style = { ...m.style, pressing: 0.1, possession: 0.95 };
    expect(systemFit(w, passer)).toBeGreaterThan(systemFit(w, runner));
  });

  it("follows the user's own tactics at his club", () => {
    const w = setup();
    const style = styleFromTactics({ ...w.clubs.c11.tactics, pressing: "high", tempo: "fast" });
    expect(style.pressing).toBeGreaterThan(0.6);
    expect(style.directness).toBeGreaterThan(0.6);
    expect(managerBoost(w, "c11")).toBe(0);
  });

  it("better managers lift their teams; a caretaker does not", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const m = managerOf(w, club.id)!;
    m.ability = 85;
    const good = managerBoost(w, club.id);
    m.ability = 50;
    expect(good).toBeGreaterThan(managerBoost(w, club.id));
    expect(good).toBeLessThanOrEqual(MANAGER_TUNING.maxBoost);
  });

  it("puts the risk of the sack on clubs far below target", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    club.board = { expected: 2, patience: 1 };
    managerOf(w, club.id)!.since = "2025-07-01";
    const fine = sackRisk(w, club, 2, 8, 9, "2026-11-02");
    const awful = sackRisk(w, club, 8, 8, 1, "2026-11-02");
    expect(awful).toBeGreaterThan(fine * 8);
  });

  it("sacks, puts a caretaker in, then appoints and records it", () => {
    const w = setup();
    const club = Object.values(w.clubs).find((c) => c.id !== "c11")!;
    const old = managerOf(w, club.id)!;
    sack(w, club, "2026-10-05", 18, false);
    expect(club.managerId).toBeNull();
    expect(club.vacancy).toBeDefined();
    expect(old.clubId).toBeNull();
    expect(old.career.at(-1)!.left).toBe("sacked");
    const m = appoint(w, club, club.vacancy!.fillOn);
    expect(club.managerId).toBe(m.id);
    expect(m.id).not.toBe(old.id);
    expect(club.vacancy).toBeUndefined();
    expect(w.managerMoves!.map((x) => x.how)).toEqual(["sacked", "appointed"]);
    expect(w.news.some((n) => n.headline.includes("sack"))).toBe(true);
  });

  it("runs a season: managers keep records, every club ends with a manager or a caretaker", () => {
    const w = setup(9);
    playUntil(w, fakeSimulator, () => false, 420);
    for (const club of Object.values(w.clubs)) {
      if (club.id === "c11") continue;
      expect(!!club.managerId || !!club.vacancy).toBe(true);
    }
    const games = Object.values(w.managers!).flatMap((m) => m.career).reduce((n, s) => n + (s.p ?? 0), 0);
    expect(games).toBeGreaterThan(100);
  }, 30_000);
});
