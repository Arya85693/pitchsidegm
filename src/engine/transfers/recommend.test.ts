import { describe, expect, it } from "vitest";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import { negotiationTerms, termsCache } from "./market";
import { recommendSignings, UNIT_POSITIONS } from "./recommend";

function world(seed = 3) {
  const snap = syntheticSnapshot(2, 8, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

const keepers = (w: ReturnType<typeof world>, clubId: string) =>
  Object.values(w.players).filter((p) => p.clubId === clubId && p.positions[0] === "GK");

describe("chief scout's recommendations", () => {
  it("only reads the world, and gives the same answer twice", () => {
    const w = world();
    const before = JSON.stringify(w);
    const a = recommendSignings(w);
    expect(JSON.stringify(w)).toBe(before);
    expect(recommendSignings(w)).toEqual(a);
  });

  it("flags a position left without cover", () => {
    const w = world();
    const me = w.meta.userClubId;
    // Every keeper but one leaves.
    for (const p of keepers(w, me).slice(1)) p.clubId = null;
    const rec = recommendSignings(w);
    const gk = rec.needs.find((n) => n.unit === "GK");
    expect(gk).toBeDefined();
    expect(gk!.reasons.join(" ")).toMatch(/fit player/);
  });

  it("suggests players of the right position whom the club can afford", () => {
    const w = world();
    const me = w.meta.userClubId;
    for (const p of keepers(w, me).slice(1)) p.clubId = null;
    const rec = recommendSignings(w);
    const cache = termsCache(w);
    expect(rec.needs.flatMap((n) => n.targets).length).toBeGreaterThan(0);
    for (const need of rec.needs) {
      for (const t of need.targets) {
        const p = w.players[t.playerId];
        expect(UNIT_POSITIONS[need.unit]).toContain(p.positions[0]);
        expect(p.clubId).not.toBe(me);
        const terms = negotiationTerms(w, p.id, me, cache);
        expect(terms.blocked).toBeNull();
        expect(terms.refuses).toBeNull();
        expect(terms.asking).toBeLessThanOrEqual(rec.budget.fee);
        expect(terms.wage).toBeLessThanOrEqual(rec.budget.wageRoom);
      }
    }
  });

  it("offers nothing it can't pay for when the money runs out", () => {
    const w = world();
    const me = w.meta.userClubId;
    for (const p of keepers(w, me).slice(1)) p.clubId = null;
    w.clubs[me].finances.transferBudget = 0;
    const rec = recommendSignings(w);
    for (const need of rec.needs) for (const t of need.targets) expect(w.players[t.playerId].clubId).toBeNull(); // free agents only
  });

  it("gives the same terms with or without the shared lookups", () => {
    const w = world();
    const me = w.meta.userClubId;
    const cache = termsCache(w);
    const others = Object.values(w.players).filter((p) => p.clubId && p.clubId !== me).slice(0, 30);
    for (const p of others) expect(negotiationTerms(w, p.id, me, cache)).toEqual(negotiationTerms(w, p.id, me));
  });
});
