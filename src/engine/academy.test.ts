import { describe, expect, it } from "vitest";
import { ACADEMY_TUNING, academyLimit, academyOverflow, academyRating, academySummer, initAcademies, intakeSize, promoteProspect, prospectsOf, releaseProspect } from "./academy";
import { DEVELOPMENT_TUNING, developWorld, moveOnChance, ratingScale, scaleCorrection, shiftScale } from "./development";
import { ageOn, overall } from "./ratings";
import { createRng } from "./rng";
import { newGame, playUntil, seasonComplete } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";

function freshWorld(seed = 3, ratings?: number[]) {
  const snap = syntheticSnapshot(1, 6, seed);
  if (ratings) snap.clubs.forEach((c, i) => (c.academy = { rating: ratings[i % ratings.length], graduates: [] }));
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

describe("academies", () => {
  it("start every save with a youth squad of 15- to 20-year-olds outside the first team", () => {
    const w = freshWorld(3, [40, 80]);
    const summer = "2026-07-01";
    expect(Object.keys(w.prospects ?? {}).length).toBeGreaterThan(0);
    for (const club of Object.values(w.clubs)) {
      const kids = prospectsOf(w, club.id);
      expect(kids.length).toBeGreaterThan(5);
      for (const p of kids) {
        expect(w.players[p.id]).toBeUndefined();
        const a = ageOn(p.birthDate, summer);
        expect(a).toBeGreaterThanOrEqual(ACADEMY_TUNING.intakeAge);
        expect(a).toBeLessThanOrEqual(ACADEMY_TUNING.lastAge);
        expect(p.academy && p.generated).toBe(true);
      }
    }
    // Better academies take in more players, and better ones.
    const by = (r: number) => Object.values(w.clubs).filter((c) => academyRating(c) === r).flatMap((c) => prospectsOf(w, c.id));
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(by(80).length).toBeGreaterThan(by(40).length);
    expect(mean(by(80).map((p) => p.potential))).toBeGreaterThan(mean(by(40).map((p) => p.potential)) + 8);
  });

  it("does not create academies twice", () => {
    const w = freshWorld();
    const n = Object.keys(w.prospects!).length;
    initAcademies(w);
    expect(Object.keys(w.prospects!).length).toBe(n);
  });

  it("takes in more prospects at a stronger academy", () => {
    const rng = createRng(1);
    const avg = (r: number) => Array.from({ length: 400 }, () => intakeSize(r, rng)).reduce((a, b) => a + b, 0) / 400;
    // A fifth of the squad (16 to 20) each year, a little more to cover releases.
    expect(avg(35)).toBeCloseTo(3.5, 0);
    expect(avg(85)).toBeCloseTo(4.4, 0);
  });

  it("develops, promotes, releases and takes in a new intake every summer", () => {
    const w = freshWorld(5, [60]);
    const summer = "2027-07-01";
    const before = structuredClone(w.prospects!);
    const report = academySummer(w, summer);
    expect(report.intake.length).toBeGreaterThan(0);
    // The year group of 15s, topped up with 16-year-olds where places are free.
    for (const id of report.intake) expect([ACADEMY_TUNING.intakeAge, ACADEMY_TUNING.intakeAge + 1]).toContain(ageOn(w.prospects![id].birthDate, summer));
    // Nobody is left in an academy past the last age.
    for (const p of Object.values(w.prospects!)) expect(ageOn(p.birthDate, summer)).toBeLessThanOrEqual(ACADEMY_TUNING.lastAge);
    // Promoted players are in the first team with a contract; released ones are gone or free agents.
    for (const id of report.promoted) {
      const p = w.players[id];
      expect(p.clubId).toBe(before[id].clubId);
      expect(p.contract.expires).toBe(2030);
      expect(p.academy).toBe(true);
      expect(w.prospects![id]).toBeUndefined();
    }
    for (const id of report.released) {
      expect(w.prospects![id]).toBeUndefined();
      if (w.players[id]) expect(w.players[id].clubId).toBeNull();
    }
    // The user's prospects are only decided for them at 21.
    const user = w.meta.userClubId;
    for (const id of report.promoted) {
      if (before[id].clubId === user) expect(ageOn(before[id].birthDate, summer)).toBeGreaterThan(ACADEMY_TUNING.lastAge);
    }
  });

  it("lets the user promote or release a prospect", () => {
    const w = freshWorld(7);
    const user = w.meta.userClubId;
    const [a, b] = prospectsOf(w, user);
    const up = promoteProspect(w, a.id);
    expect(up.ok).toBe(true);
    expect(w.players[a.id].clubId).toBe(user);
    expect(w.prospects![a.id]).toBeUndefined();
    const out = releaseProspect(w, b.id);
    expect(out.ok).toBe(true);
    expect(w.prospects![b.id]).toBeUndefined();
    expect(promoteProspect(w, a.id).ok).toBe(false); // no longer in the academy
    const other = Object.values(w.prospects!).find((p) => p.clubId !== user)!;
    expect(promoteProspect(w, other.id).ok).toBe(false); // not the user's
  });

  it("will not promote into a full squad", () => {
    const w = freshWorld(8);
    const user = w.meta.userClubId;
    let added = 0;
    for (const p of Object.values(w.prospects!)) {
      if (p.clubId !== user) continue;
      if (promoteProspect(w, p.id).ok) added++;
    }
    const squad = Object.values(w.players).filter((p) => p.clubId === user && !p.loanFrom);
    expect(squad.length).toBeLessThanOrEqual(DEVELOPMENT_TUNING.maxSquad);
    expect(added).toBeGreaterThan(0);
  });

  it("leaves the user's academy over its limit to the user, with an urgent message", () => {
    const w = freshWorld(5, [60]);
    const club = w.clubs[w.meta.userClubId];
    const limit = academyLimit(club);
    // Fill the academy right up before the summer intake arrives.
    const other = Object.values(w.clubs).find((c) => c.id !== club.id)!;
    for (const p of prospectsOf(w, other.id)) if (prospectsOf(w, club.id).length < limit) p.clubId = club.id;
    academySummer(w, "2027-07-01");
    const over = academyOverflow(w);
    expect(over).not.toBeNull();
    expect(over!.count).toBeGreaterThan(limit);
    expect((w.inbox ?? []).some((m) => m.title.startsWith("Urgent: the academy is over its limit") && m.link?.to === "/academy")).toBe(true);
    // Computer-run academies are still kept to size.
    for (const c of Object.values(w.clubs)) if (c.id !== club.id) expect(prospectsOf(w, c.id).length).toBeLessThanOrEqual(academyLimit(c));
    // Releasing enough clears it.
    const extra = prospectsOf(w, club.id).sort((a, b) => a.potential - b.potential).slice(0, over!.count - over!.limit);
    for (const p of extra) expect(releaseProspect(w, p.id).ok).toBe(true);
    expect(academyOverflow(w)).toBeNull();
  });

  it("is the same for the same seed", () => {
    const run = () => {
      const w = freshWorld(4);
      const r = academySummer(w, "2027-07-01");
      return JSON.stringify([r, Object.values(w.prospects!).map((p) => [p.id, p.attrs, p.potential])]);
    };
    expect(run()).toBe(run());
  });
});

describe("moving on to leagues outside the game", () => {
  it("is likelier for older and weaker players", () => {
    expect(moveOnChance(30, 70, 70)).toBeGreaterThan(moveOnChance(22, 70, 70));
    expect(moveOnChance(26, 62, 70)).toBeGreaterThan(moveOnChance(26, 78, 70));
    expect(moveOnChance(26, 40, 70)).toBeLessThanOrEqual(0.6);
  });

  it("never takes the user's players, and sold players bring in a fee", () => {
    const w = freshWorld(9);
    playUntil(w, fakeSimulator, seasonComplete, 400);
    const user = w.meta.userClubId;
    const mine = new Set(Object.values(w.players).filter((p) => p.clubId === user).map((p) => p.id));
    const report = developWorld(w, { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null });
    for (const id of report.movedOn) {
      expect(mine.has(id)).toBe(false);
      expect(w.players[id].leftFor).toBe("abroad");
      expect(w.players[id].clubId).toBeNull();
    }
    const sales = (w.transfers ?? []).filter((t) => t.kind === "abroad" && t.toClubId === null);
    expect(sales.length).toBe(report.movedOn.length);
    for (const t of sales) expect(overall(w.players[t.playerId])).toBeGreaterThan(0);
  });
});

describe("rating scale", () => {
  it("is recorded when a save starts, and needs no correction while ratings hold", () => {
    const w = freshWorld();
    expect(w.ratingScale).toEqual(ratingScale(w));
    const fix = scaleCorrection(w);
    for (const ovr of [50, 65, 80, 90]) expect(fix(ovr)).toBeCloseTo(0, 5);
  });

  it("pulls every rating back when the whole scale creeps up, at most a couple of points a year", () => {
    const t = DEVELOPMENT_TUNING;
    for (const [creep, rngSeed] of [[1, 1], [3, 2]]) {
      const world = freshWorld();
      const r = createRng(rngSeed);
      for (const p of Object.values(world.players)) shiftScale(p, creep, r);
      const fix = scaleCorrection(world);
      for (const ovr of [55, 70, 85]) expect(fix(ovr)).toBeCloseTo(-Math.min(t.scaleMaxStep, creep * t.scalePull), 1);
    }
  });

  it("moves a player by whole points on every attribute, so the order of players never changes", () => {
    const w = freshWorld();
    const rng = createRng(2);
    const ps = Object.values(w.players).filter((p) => p.positions[0] !== "GK").slice(0, 20);
    const before = ps.map((p) => [overall(p), p.potential]);
    for (const p of ps) shiftScale(p, -2, rng);
    ps.forEach((p, i) => {
      expect(overall(p)).toBe(before[i][0] - 2);
      expect(p.potential).toBeGreaterThanOrEqual(overall(p));
    });
  });
});
