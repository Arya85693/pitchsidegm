import { describe, expect, it } from "vitest";
import { newGame } from "../season";
import { syntheticSnapshot } from "../testing/synthetic";
import { negotiationTerms, termsCache } from "./market";
import { recommendSignings, stillImproving, UNIT_POSITIONS } from "./recommend";
import { overall } from "../ratings";
import { systemFit } from "../managers";

function world(seed = 3) {
  const snap = syntheticSnapshot(2, 8, seed);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[0], startMode: "season-start", seed });
}

const keepers = (w: ReturnType<typeof world>, clubId: string) =>
  Object.values(w.players).filter((p) => p.clubId === clubId && p.positions[0] === "GK");

describe("chief scout's recommendations", () => {
  it("never suggests a poor fit for your system", () => {
    const w = world();
    expect(w.managers).toBeTruthy();
    const me = w.clubs[w.meta.userClubId];
    me.tactics = { ...me.tactics, pressing: "high", tempo: "fast" };
    const rec = recommendSignings(w);
    const ids = rec.needs.flatMap((n) => [...n.targets, ...(n.stretch ?? []), ...(n.later ?? [])].map((x) => x.playerId));
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) expect(systemFit(w, w.players[id], me.id, false)).toBeGreaterThan(-0.15);
  });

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
    const gk = rec.needs.filter((n) => n.unit === "GK");
    expect(gk.length).toBeGreaterThan(0);
    expect(gk.flatMap((n) => n.reasons).join(" ")).toMatch(/fit player|No cover at goalkeeper/);
    // Cover is bought for value: a keeper who can do the job, not the best one going.
    const cover = gk.find((n) => n.role === "cover");
    if (cover) for (const x of cover.targets) expect(w.players[x.playerId].positions).toContain("GK");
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

  it("backs a young starter still improving, and turns on him once he stalls", () => {
    const w = world();
    const me = w.meta.userClubId;
    const gk = keepers(w, me).sort((a, b) => overall(b) - overall(a));
    // The first-choice keeper is far below the team, but 20 with plenty of growth left.
    const kid = gk[0];
    for (const k of Object.keys(kid.attrs) as (keyof typeof kid.attrs)[]) kid.attrs[k] = Math.min(kid.attrs[k], 45);
    for (const other of gk.slice(1)) other.clubId = null;
    w.players[gk[1].id].clubId = me; // keep cover so depth isn't the story
    w.players[gk[2]?.id ?? gk[1].id].clubId = me;
    for (const other of gk.slice(1)) for (const k of Object.keys(other.attrs) as (keyof typeof other.attrs)[]) other.attrs[k] = Math.min(other.attrs[k], 40);
    kid.birthDate = "2006-03-01";
    kid.potential = 88;
    kid.history = [];
    expect(stillImproving(kid, 20, overall(kid))).toBe(true);
    const backed = recommendSignings(w).needs.find((n) => n.unit === "GK");
    expect(backed?.reasons.join(" ") ?? "").not.toMatch(/below the team's level/);
    // Two summers without progress: now he is a weakness.
    kid.history = [
      { season: "2024/2025", clubId: me, overall: overall(kid), potential: 88, value: kid.value },
      { season: "2025/2026", clubId: me, overall: overall(kid), potential: 88, value: kid.value },
    ];
    const stalled = recommendSignings(w).needs.find((n) => n.unit === "GK");
    expect(stalled?.reasons.join(" ")).toMatch(/stopped improving/);
  });

  it("still names players to target when nobody is affordable", () => {
    const w = world();
    const me = w.meta.userClubId;
    for (const p of keepers(w, me).slice(1)) p.clubId = null;
    w.clubs[me].finances.transferBudget = 0;
    for (const p of Object.values(w.players)) if (!p.clubId) p.clubId = w.leagues[0].clubIds[1]; // no free agents
    const rec = recommendSignings(w);
    const named = rec.needs.flatMap((n) => [...n.targets, ...n.stretch, ...n.later]);
    expect(named.length).toBeGreaterThan(0);
    for (const n of rec.needs) for (const t of n.stretch) expect(t.asking).toBeGreaterThan(0);
  });
});
