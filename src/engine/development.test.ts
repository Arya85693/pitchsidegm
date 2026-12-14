import { describe, expect, it } from "vitest";
import { growthCap,
  DEVELOPMENT_TUNING,
  applyChange,
  curveAge,
  developWorld,
  eliteFactor,
  expectedChange,
  plannedChange,
  reestimatePotential,
  retirementAnnouncements,
} from "./development";
import { addDays } from "./calendar";
import { renewContract } from "./transfers/market";
import { ageOn, overall } from "./ratings";
import { createRng } from "./rng";
import { newGame, playDay, playUntil, seasonComplete } from "./season";
import { fakeSimulator, syntheticSnapshot } from "./testing/synthetic";
import type { Player } from "./types";
import { modelValue } from "./value";

function freshWorld(seed = 3) {
  const snap = syntheticSnapshot(1, 6, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

function samplePlayer(w: ReturnType<typeof freshWorld>): Player {
  return structuredClone(Object.values(w.players).find((p) => p.positions[0] !== "GK")!);
}

describe("age curve", () => {
  it("rises when young, peaks around 27 and falls after", () => {
    expect(expectedChange(18)).toBeGreaterThan(3);
    expect(expectedChange(27)).toBe(0);
    expect(expectedChange(33)).toBeLessThan(-2);
    expect(expectedChange(15)).toBe(expectedChange(16));
    expect(expectedChange(41)).toBe(expectedChange(37));
  });

  it("times the decline by position and by the player's longevity", () => {
    const at = (pos: Player["positions"][number], longevity = 0) => ({ positions: [pos], longevity }) as Player;
    expect(curveAge(at("CM"), 31)).toBe(31);
    expect(curveAge(at("GK"), 31)).toBe(28); // keepers about three years later
    expect(curveAge(at("LW"), 31)).toBe(32); // wingers a year earlier
    // +3 longevity: a plateau of three extra years after 27, then the usual decline.
    expect(curveAge(at("CM", 3), 29)).toBe(27);
    expect(curveAge(at("CM", 3), 33)).toBe(30);
    expect(curveAge(at("CM", -2), 30)).toBe(32);
    // Growth before 24 is untouched.
    expect(curveAge(at("CM", 3), 21)).toBe(21);
    expect(expectedChange(30.5)).toBeCloseTo((expectedChange(30) + expectedChange(31)) / 2, 5);
  });

  it("slows growth near the top of the scale", () => {
    expect(eliteFactor(70)).toBe(1);
    expect(eliteFactor(87)).toBeCloseTo(0.5, 1);
    expect(eliteFactor(97)).toBe(0.1);
  });
});

describe("planned change", () => {
  it("does not grow a player with no room left", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    p.potential = overall(p);
    expect(plannedChange(p, 20, 0.9, null)).toBe(0);
  });

  it("rewards professionalism and minutes for young players", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    p.potential = overall(p) + 20;
    p.personality.professionalism = 18;
    const hard = plannedChange(p, 20, 0.8, null);
    p.personality.professionalism = 3;
    const lazy = plannedChange(p, 20, 0.05, null);
    expect(hard).toBeGreaterThan(lazy + 1.5);
  });

  it("lets a standout season hold off the decline at 30, even at his ceiling", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    p.potential = overall(p);
    p.personality.professionalism = 10;
    expect(plannedChange(p, 31, 0.9, 0, 0, 33)).toBeLessThan(-1);
    expect(plannedChange(p, 31, 0.9, 2.2, 0, 33)).toBeGreaterThan(0);
    expect(plannedChange(p, 31, 0.9, -2, 0, 33)).toBeLessThan(plannedChange(p, 31, 0.9, 0, 0, 33) - 1);
    // A handful of games proves little.
    expect(plannedChange(p, 31, 0.1, 2.2, 0, 6)).toBe(plannedChange(p, 31, 0.1, null, 0, 6));
  });

  it("declines veterans whatever their potential", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    p.personality.professionalism = 10;
    expect(plannedChange(p, 34, 0.9, null)).toBeLessThan(-2);
  });
});

describe("applying a change", () => {
  it("moves overall by about the requested amount", () => {
    const w = freshWorld();
    for (const change of [-4, -1, 2, 5]) {
      const p = samplePlayer(w);
      const before = overall(p);
      applyChange(p, change, createRng(11));
      expect(Math.abs(overall(p) - (before + change))).toBeLessThanOrEqual(1);
    }
  });

  it("never improves an outfield player's goalkeeping", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    const gk = p.attrs.goalkeeping;
    applyChange(p, 6, createRng(5));
    expect(p.attrs.goalkeeping).toBe(gk);
  });

  it("keeps potential at or above overall, and equal to it from 28", () => {
    const w = freshWorld();
    const p = samplePlayer(w);
    expect(reestimatePotential(p, 21, createRng(1))).toBeGreaterThanOrEqual(overall(p));
    expect(reestimatePotential(p, 29, createRng(1))).toBe(overall(p));
  });
});

describe("market value model", () => {
  it("prices the same player higher in a richer league", () => {
    expect(modelValue(80, 26, 82, "eng1")).toBeGreaterThan(modelValue(80, 26, 82, "esp1") * 1.8);
    expect(modelValue(80, 26, 82, "ger2")).toBeLessThan(modelValue(80, 26, 82, "ger1"));
  });

  it("rises with overall and falls with age past the prime", () => {
    expect(modelValue(85, 25, 88)).toBeGreaterThan(modelValue(80, 25, 83) * 2);
    expect(modelValue(80, 33, 80)).toBeLessThan(modelValue(80, 27, 80) / 3);
    expect(modelValue(99, 21, 99)).toBeLessThanOrEqual(250_000_000);
  });
});

describe("summer of a whole world", () => {
  it("records history, retires only veterans and fills squads", () => {
    const w = freshWorld(9);
    playUntil(w, fakeSimulator, seasonComplete, 400);
    const before = new Set(Object.keys(w.players));
    playDay(w, fakeSimulator); // season rolls over and the summer runs
    const record = w.history.at(-1)!;
    expect(record).toBeDefined();
    for (const p of Object.values(w.players)) {
      if (!before.has(p.id)) continue;
      expect(p.history?.at(-1)?.season).toBe(record.season);
      if (p.retired) expect(ageOn(p.birthDate, "2027-07-01") >= 32 || p.clubId === null).toBe(true);
    }
    const youth = Object.values(w.players).filter((p) => !before.has(p.id));
    expect(youth.length).toBeGreaterThan(0);
    for (const y of youth) {
      expect(y.generated && y.academy).toBe(true);
      expect(y.name.split(" ").length).toBeGreaterThanOrEqual(2);
      expect(overall(y)).toBeGreaterThan(30);
      expect(y.potential).toBeGreaterThanOrEqual(overall(y));
    }
    for (const id of w.leagues[0].clubIds) {
      const squad = Object.values(w.players).filter((p) => p.clubId === id && !p.retired);
      expect(squad.length).toBeGreaterThanOrEqual(DEVELOPMENT_TUNING.minSquad);
    }
  });

  it("is the same for the same seed", () => {
    const run = () => {
      const w = freshWorld(4);
      playUntil(w, fakeSimulator, seasonComplete, 400);
      const report = developWorld(w, { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null });
      return JSON.stringify([report, Object.values(w.players).map((p) => [p.id, p.attrs, p.potential, p.value])]);
    };
    expect(run()).toBe(run());
  }, 30_000);
});

describe("retirement announcements", () => {
  it("veterans decide in the spring, the user hears about his own, and the summer keeps to it", () => {
    const w = freshWorld(5);
    const mine = Object.values(w.players).filter((p) => p.clubId === w.meta.userClubId).slice(0, 6);
    // Six of the user's players at 37 with their contracts up: most will stop.
    for (const p of mine) {
      p.birthDate = "1990-01-01";
      p.contract.expires = 2027;
    }
    const end = Number(w.meta.season.slice(0, 4)) + 1;
    for (let d = `${end}-02-25`; d <= `${end}-05-20`; d = addDays(d, 1)) retirementAnnouncements(w, d);
    for (const p of mine) expect(p.retirePlan?.season).toBe(w.meta.season);
    const going = mine.filter((p) => p.retirePlan!.retire);
    const staying = mine.filter((p) => !p.retirePlan!.retire);
    expect(going.length).toBeGreaterThan(0);
    for (const p of going) {
      expect(w.inbox!.some((m) => m.playerIds.includes(p.id) && /retire/.test(m.title))).toBe(true);
      w.clubs[w.meta.userClubId].finances.wageBudget = 1e9;
      expect(renewContract(w, p.id, p.contract.wage * 3, 1).ok).toBe(false);
    }
    developWorld(w, { season: w.meta.season, tables: {}, champions: {}, topScorers: {}, userFinish: null });
    for (const p of going) expect(p.retired).toBe(w.meta.season);
    for (const p of staying) expect(p.leftFor === "retirement").toBe(false);
  });
});

describe("growth needs a season behind it", () => {
  it("caps a summer's rise by the season played", () => {
    // A right-back's 32 games at an ordinary rating: two points at most.
    expect(growthCap(24, 32, 6.75)).toBe(2);
    expect(growthCap(21, 32, 6.75)).toBe(3);
    // A standout season lets a young player jump.
    expect(growthCap(20, 30, 7.4)).toBe(6);
    expect(growthCap(26, 30, 7.4)).toBe(4);
    // A world-class season: the climb of a teenager who is already one of the best.
    expect(growthCap(18, 35, 7.8)).toBe(8);
    // Hardly playing: a point (two for a teenager still in youth football).
    expect(growthCap(23, 3, 6.9)).toBe(1);
    expect(growthCap(18, 0, null)).toBe(2);
    // A teenager splitting time with the academy counts as playing regularly.
    expect(growthCap(18, 2, null, true)).toBe(3);
  });
});
