import { describe, expect, it } from "vitest";
import { addDays, weekday } from "./calendar";
import { pull } from "./legacy";
import { createRng } from "./rng";
import { RUMOUR_TUNING, rumourDay, rumourEffect, rumouredTargets } from "./rumours";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";

function game() {
  const snap = syntheticSnapshot(2, 10, 4);
  return newGame(snap, { userClubId: snap.leagues[0].clubIds[5], startMode: "season-start", seed: 4 });
}

/** A player at a small club, and a clearly bigger club. */
function setup() {
  const w = game();
  const ids = w.leagues[0].clubIds;
  const [small, big] = [w.clubs[ids[8]], w.clubs[ids[0]]];
  small.reputation = 60;
  small.prestige = 60;
  big.reputation = 88;
  big.prestige = 88;
  expect(pull(big) - pull(small)).toBeGreaterThan(RUMOUR_TUNING.bigger);
  const p = Object.values(w.players).find((x) => x.clubId === small.id)!;
  p.transferStatus = "none";
  p.morale = 60;
  p.personality = { ambition: 10, loyalty: 10, professionalism: 10 };
  const link = (tier: 1 | 2 | 3) => ({ kind: "link" as const, playerId: p.id, clubId: small.id, toClubId: big.id, tier });
  return { w, p, small, big, link };
}

describe("rumours: how a player takes them", () => {
  it("knocks an ambitious player linked with a bigger club, and a reliable report can turn his head", () => {
    const { w, p, link } = setup();
    p.personality.ambition = 17;
    const effects = new Set<string>();
    for (let i = 0; i < 20; i++) {
      p.transferStatus = "none";
      p.morale = 60;
      effects.add(rumourEffect(w, link(1), createRng(i)));
      expect(p.morale).toBeLessThan(60);
    }
    expect(effects).toEqual(new Set(["down", "unsettled"]));
  });

  it("flatters a player of middling ambition, and a loyal one shrugs it off", () => {
    const { w, p, link } = setup();
    expect(rumourEffect(w, link(2), createRng(1))).toBe("flattered");
    expect(p.morale).toBe(60 + RUMOUR_TUNING.morale.flattered[1]);
    p.personality.loyalty = 18;
    p.personality.ambition = 17;
    expect(rumourEffect(w, link(1), createRng(1))).toBe("none");
    expect(p.morale).toBe(62);
  });

  it("does nothing for a link with a club no bigger than his, unless he wants out", () => {
    const { w, p, small, big } = setup();
    p.personality.ambition = 17;
    const sideways = { kind: "link" as const, playerId: p.id, clubId: big.id, toClubId: small.id, tier: 1 as const };
    expect(rumourEffect(w, sideways, createRng(1))).toBe("none");
    p.transferStatus = "listed";
    expect(rumourEffect(w, sideways, createRng(1))).toBe("lifted");
  });

  it("hurts a player told he could be sold, unless he is listed already", () => {
    const { w, p, small } = setup();
    const exit = { kind: "exit" as const, playerId: p.id, clubId: small.id, tier: 2 as const };
    expect(rumourEffect(w, exit, createRng(1))).toBe("down");
    expect(p.morale).toBe(60 - RUMOUR_TUNING.morale.exit[1]);
    p.transferStatus = "listed";
    expect(rumourEffect(w, exit, createRng(1))).toBe("none");
  });
});

describe("rumours: the papers", () => {
  it("run on Tuesdays and Fridays, about the user's players too, and remember only true links", () => {
    const w = game();
    let date = "2026-06-01";
    let total = 0;
    for (let i = 0; i < 70; i++, date = addDays(date, 1)) {
      w.meta.date = date;
      const n = rumourDay(w, date);
      if (!RUMOUR_TUNING.days.includes(weekday(date))) expect(n).toBe(0);
      total += n;
    }
    expect(total).toBeGreaterThan(20);
    const stories = w.news.filter((n) => n.category === "rumours");
    expect(stories).toHaveLength(total);
    expect(stories.some((n) => n.clubIds[0] === w.meta.userClubId && /Your staff say/.test(n.body))).toBe(true);

    const targets = rumouredTargets(w, date);
    const links = (w.rumours ?? []).filter((r) => r.kind === "link");
    expect(links.length).toBeGreaterThan(0);
    for (const r of links) expect(targets.has(`${r.toClubId}|${r.playerId}`)).toBe(r.real || links.some((x) => x.real && x.toClubId === r.toClubId && x.playerId === r.playerId));
  });
});
