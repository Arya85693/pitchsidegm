import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import {
  CATALOGUE, INJURY_TUNING, addMatchLoad, daysInjuredBetween, fadeRecent, injuryRisk, isMuscle, medicalOf,
  recordIllness, recordInjury, regainSharpness, returnFromInjury, rollInjury, sharpnessLoss, type InjuryCause,
} from "./injuries";
import { createRng } from "./rng";
import { plannedChange } from "./development";
import { makePlayer } from "./match/testkit";
import type { Player } from "./types";

const DATE = "2026-10-01";

function player(over: Partial<Player> = {}): Player {
  const p = makePlayer("p1", "CM", 70, createRng(1));
  return { ...p, birthDate: "2000-01-01", ...over };
}

describe("injury catalogue", () => {
  // Matches ~55% (a third of them contact), training ~45%: the mix the season produces.
  const rng = createRng(3);
  const rolls = Array.from({ length: 40000 }, (_, i) => {
    const cause: InjuryCause = i % 20 < 4 ? "contact" : i % 20 < 11 ? "muscle" : "training";
    return rollInjury(rng, cause);
  });

  it("lasts as long as real injuries: about 37% a week or less, 20% over four weeks", () => {
    const share = (lo: number, hi: number) => rolls.filter((r) => r.days >= lo && r.days <= hi).length / rolls.length;
    expect(share(0, 7)).toBeGreaterThan(0.32);
    expect(share(0, 7)).toBeLessThan(0.44);
    expect(share(29, 9999)).toBeGreaterThan(0.15);
    expect(share(29, 9999)).toBeLessThan(0.26);
  });

  it("is mostly muscle injuries, hamstrings first", () => {
    const muscle = rolls.filter((r) => isMuscle(r.type)).length / rolls.length;
    expect(muscle).toBeGreaterThan(0.38);
    expect(muscle).toBeLessThan(0.52);
    const counts: Record<string, number> = {};
    for (const r of rolls) counts[r.type] = (counts[r.type] ?? 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    expect(["hamstring", "knock"]).toContain(top);
  });

  it("knows every kind of injury, each with real names, and cruciate tears last most of a season", () => {
    const seen = new Set(rolls.map((r) => r.type));
    for (const k of CATALOGUE) expect(seen.has(k.type)).toBe(true);
    expect(new Set(rolls.map((r) => r.description)).size).toBeGreaterThan(50);
    const acl = rolls.filter((r) => r.description === "Cruciate ligament tear").map((r) => r.days).sort((a, b) => a - b);
    expect(acl[Math.floor(acl.length / 2)]).toBeGreaterThan(180);
  });

  it("contact injuries are knocks, sprains and breaks, not hamstrings", () => {
    const r = createRng(9);
    const contact = Array.from({ length: 5000 }, () => rollInjury(r, "contact"));
    const hamstrings = contact.filter((x) => x.type === "hamstring").length / contact.length;
    const knocks = contact.filter((x) => x.type === "knock").length / contact.length;
    expect(hamstrings).toBeLessThan(0.05);
    expect(knocks).toBeGreaterThan(0.3);
  });
});

describe("injury risk", () => {
  it("rises with fragility, recent injuries, age and fixture congestion", () => {
    const base = player({ medical: { fragility: 1, recent: 0, log: [] } });
    const fragile = player({ medical: { fragility: 2, recent: 0, log: [] } });
    const lately = player({ medical: { fragility: 1, recent: 200, log: [] } });
    const old = player({ birthDate: "1991-01-01", medical: { fragility: 1, recent: 0, log: [] } });
    const tired = player({ medical: { fragility: 1, recent: 0, log: [], lastMatch: addDays(DATE, -3) } });
    const r = (p: Player, match = false) => injuryRisk(p, DATE, match).muscle;
    expect(r(base)).toBeCloseTo(1);
    expect(r(fragile)).toBeCloseTo(2);
    expect(r(lately)).toBeCloseTo(1 + INJURY_TUNING.recentWeight * 2);
    expect(r(old)).toBeGreaterThan(1.1);
    expect(r(tired, true)).toBeCloseTo(INJURY_TUNING.congestion[3]);
    expect(r(tired, false)).toBeCloseTo(1);
    expect(injuryRisk(old, DATE).layoff).toBeGreaterThan(1);
  });

  it("overuse: a heavy run of matches raises the risk, a rest brings it down", () => {
    const p = player({ medical: { fragility: 1, recent: 0, log: [] } });
    for (let d = 0; d < 21; d += 3) addMatchLoad(p, addDays(DATE, d - 21), 90);
    expect(injuryRisk(p, DATE).muscle).toBeGreaterThan(1.3);
    for (let d = 0; d < 21; d++) fadeRecent(p.medical!);
    expect(injuryRisk(p, DATE).muscle).toBeLessThan(1.05);
  });

  it("a player just back from a hamstring tear is likelier to tear it again, for two months", () => {
    const p = player({ medical: { fragility: 1, recent: 0, log: [], returned: { type: "hamstring", date: DATE } } });
    const now = injuryRisk(p, DATE);
    expect(now.muscle).toBeGreaterThan(1.8);
    expect(now.reinjury?.type).toBe("hamstring");
    const later = injuryRisk(p, addDays(DATE, INJURY_TUNING.reinjuryDays));
    expect(later.muscle).toBeCloseTo(1);
    expect(later.reinjury).toBeNull();
  });

  it("players with no record get a typical fragility that differs from player to player", () => {
    const f = Array.from({ length: 400 }, (_, i) => medicalOf({ ...player(), id: `x${i}`, medical: undefined }).fragility);
    const mean = f.reduce((a, b) => a + b, 0) / f.length;
    expect(mean).toBeGreaterThan(0.9);
    expect(mean).toBeLessThan(1.1);
    expect(Math.max(...f) / Math.min(...f)).toBeGreaterThan(3);
  });
});

describe("the medical record", () => {
  it("an injury goes on the record and adds to recent injury days, which halve in a year", () => {
    const p = player({ medical: { fragility: 1, recent: 0, log: [] } });
    recordInjury(p, { type: "hamstring", description: "Hamstring strain", days: 20 }, DATE, createRng(1));
    expect(p.injury).toMatchObject({ type: "hamstring", until: addDays(DATE, 20), since: DATE });
    expect(p.medical!.log).toHaveLength(1);
    expect(p.medical!.recent).toBe(20);
    fadeRecent(p.medical!, INJURY_TUNING.recentHalfLife);
    expect(p.medical!.recent).toBeCloseTo(10);
  });

  it("illness keeps him out but is not an injury on his record", () => {
    const p = player({ medical: { fragility: 1, recent: 0, log: [] } });
    recordIllness(p, { description: "Flu", days: 6 }, DATE);
    expect(p.injury?.type).toBe("illness");
    expect(p.medical!.log).toHaveLength(0);
    expect(p.medical!.recent).toBe(0);
  });

  it("coming back after a long injury, he is short of match fitness", () => {
    const p = player({ condition: 100, medical: { fragility: 1, recent: 0, log: [] } });
    recordInjury(p, { type: "knee", description: "Medial ligament tear", days: 60 }, DATE, createRng(1));
    returnFromInjury(p, addDays(DATE, 60));
    expect(p.injury).toBeNull();
    expect(p.condition).toBeLessThan(85);
    expect(p.medical!.returned?.type).toBe("knee");
  });

  it("long injuries: most come back as good as before; a few lose pace, a very few are never the same", () => {
    let lasting = 0, neverSame = 0, retiring = 0;
    const n = 4000;
    const rng = createRng(5);
    for (let i = 0; i < n; i++) {
      const p = player({ id: `q${i}`, birthDate: "1997-01-01", medical: { fragility: 1, recent: 0, log: [] } });
      const out = recordInjury(p, { type: "acl", description: "Cruciate ligament tear", days: 240 }, DATE, rng);
      lasting += +out.lasting;
      neverSame += +out.neverSame;
      retiring += +out.retiring;
    }
    expect(lasting / n).toBeGreaterThan(0.15);
    expect(lasting / n).toBeLessThan(0.45);
    expect(neverSame / n).toBeGreaterThan(0.03);
    expect(neverSame / n).toBeLessThan(0.15);
    expect(retiring / n).toBeLessThan(0.01);
  });

  it("match sharpness: lost only after four weeks out, at most 4%, back after about four full games", () => {
    expect([10, 27, 28, 59, 60, 89, 90, 300].map(sharpnessLoss)).toEqual([0, 0, 2, 2, 3, 3, 4, 4]);
    const short = player({ medical: { fragility: 1, recent: 0, log: [] } });
    recordInjury(short, { type: "hamstring", description: "Hamstring strain", days: 20 }, DATE, createRng(1));
    returnFromInjury(short, addDays(DATE, 20));
    expect(short.sharpness).toBeUndefined();

    const p = player({ medical: { fragility: 1, recent: 0, log: [] } });
    recordInjury(p, { type: "acl", description: "Cruciate ligament tear", days: 200 }, DATE, createRng(1));
    returnFromInjury(p, addDays(DATE, 200));
    expect(p.sharpness).toBe(96);
    regainSharpness(p, 30);
    expect(p.sharpness).toBeCloseTo(96.33);
    for (let i = 0; i < 4; i++) regainSharpness(p, 90);
    expect(p.sharpness).toBeUndefined();

    const benched = player({ sharpness: 96 });
    regainSharpness(benched, 0, 39);
    expect(benched.sharpness).toBeLessThan(100);
    regainSharpness(benched, 0, 1);
    expect(benched.sharpness).toBeUndefined();
  });

  it("counts days out within a season for development", () => {
    const p = player({ medical: { fragility: 1, recent: 0, log: [
      { type: "acl", description: "Cruciate ligament tear", from: "2026-05-01", days: 200 },
    ] } });
    expect(daysInjuredBetween(p, "2026-07-01", "2027-07-01")).toBe(200 - 61);
  });
});

describe("injuries and development", () => {
  it("a young player who misses most of the season grows much less", () => {
    const p = player({ birthDate: "2007-01-01", potential: 88 });
    const fit = plannedChange(p, 19, 0.6, null, 0);
    const out = plannedChange(p, 19, 0.6, null, 0.9);
    expect(fit).toBeGreaterThan(0);
    expect(out).toBeLessThan(fit * 0.5);
  });
});
