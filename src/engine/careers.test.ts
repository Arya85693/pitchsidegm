import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { answerJob, applyForJob, candidacy, careersDay, jobMarket, jobOffersOpen } from "./careers";
import { MANAGER_TUNING, boardDay, managerOf, sack, userManager } from "./managers";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { GameWorld } from "./world";

function setup(): GameWorld {
  return newGame(syntheticSnapshot(2, 8, 3), {
    userClubId: "c11", startMode: "season-start", seed: 3,
    manager: { name: "Alex Tester", nationality: "ENG", birthDate: "1980-01-01", background: "pro", formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true },
  });
}

/** The biggest computer club, its manager sacked today. */
function vacancy(w: GameWorld): string {
  const club = Object.values(w.clubs).filter((c) => c.id !== "c11" && managerOf(w, c.id)).sort((a, b) => b.reputation - a.reputation)[0];
  sack(w, club, w.meta.date, undefined, true);
  return club.id;
}

/** Two seasons far above target at the user's club. */
function starRecord(w: GameWorld): void {
  const me = userManager(w)!;
  me.reputation = 90;
  me.seasons = [
    { season: "2024/2025", clubId: "c11", pos: 1, expected: 7, n: 8 },
    { season: "2025/2026", clubId: "c11", pos: 1, expected: 6, n: 8 },
  ];
}

describe("the job market", () => {
  it("lists vacancies with the user's chances, better after good seasons", () => {
    const w = setup();
    const id = vacancy(w);
    expect(jobMarket(w).open.map((j) => j.clubId)).toContain(id);
    const before = candidacy(w, id);
    starRecord(w);
    const after = candidacy(w, id);
    expect(after.chance).toBeGreaterThan(before.chance);
    expect(after.label).toBe("Strong candidate");
    expect(after.reason).toMatch(/serious option|ahead of/);
    // The two things the board weighs, shown with each job: ability (his track record) and reputation.
    expect(before.you.ability).toBe(MANAGER_TUNING.abilityMean);
    expect(after.you.ability).toBeGreaterThan(MANAGER_TUNING.abilityMean + 10);
    expect(after.you.reputation).toBe(90);
    expect(after.needs).toBe(w.clubs[id].reputation - MANAGER_TUNING.clubReach);
    expect(after.rival).not.toBeNull();
    // A complete unknown has no chance at a big club.
    userManager(w)!.reputation = 15;
    userManager(w)!.seasons = [];
    expect(candidacy(w, id).label).toBe("No chance");
  });

  it("applying: the board answers, holds the job, and taking it moves the user", () => {
    const w = setup();
    const id = vacancy(w);
    starRecord(w);
    expect(applyForJob(w, id).ok).toBe(true);
    expect(applyForJob(w, id).ok).toBe(false); // once per vacancy
    const decideOn = w.jobLeads![0].decideOn!;
    expect(w.clubs[id].vacancy!.fillOn > decideOn).toBe(true);
    expect(careersDay(w, decideOn)).toBe(1);
    const offer = jobOffersOpen({ ...w, meta: { ...w.meta, date: decideOn } })[0];
    expect(offer.clubId).toBe(id);
    // The club waits for the answer.
    boardDay(w, decideOn);
    expect(w.clubs[id].managerId).toBeNull();

    w.meta.date = decideOn;
    const r = answerJob(w, id, true);
    expect(r.ok).toBe(true);
    expect(w.meta.userClubId).toBe(id);
    const me = userManager(w)!;
    expect(me.clubId).toBe(id);
    expect(me.career.find((s) => s.clubId === "c11")).toMatchObject({ to: decideOn, left: "poached" });
    // The old club has a caretaker and appoints its own man.
    expect(w.clubs.c11.managerId).toBeNull();
    expect(w.clubs.c11.vacancy).toBeTruthy();
    boardDay(w, w.clubs.c11.vacancy!.fillOn);
    expect(managerOf(w, "c11")?.user).toBeFalsy();
    expect(managerOf(w, "c11")).not.toBeNull();
  });

  it("a bigger club about to appoint asks a strong user first; turning it down costs nothing", () => {
    const w = setup();
    const id = vacancy(w);
    w.clubs.c11.reputation = Math.min(w.clubs.c11.reputation, w.clubs[id].reputation - 5);
    starRecord(w);
    const due = w.clubs[id].vacancy!.fillOn;
    expect(careersDay(w, due)).toBe(1);
    expect(w.jobLeads!.at(-1)).toMatchObject({ clubId: id, kind: "approach", status: "offered" });
    boardDay(w, due);
    expect(w.clubs[id].managerId).toBeNull();

    w.meta.date = due;
    expect(answerJob(w, id, false).ok).toBe(true);
    const rep = userManager(w)!.reputation;
    boardDay(w, addDays(due, 1));
    expect(managerOf(w, id)?.user).toBeFalsy();
    expect(managerOf(w, id)).not.toBeNull();
    expect(w.meta.userClubId).toBe("c11");
    expect(userManager(w)!.reputation).toBe(rep);
    // Asked once per vacancy.
    expect(careersDay(w, addDays(due, 1))).toBe(0);
  });
});
