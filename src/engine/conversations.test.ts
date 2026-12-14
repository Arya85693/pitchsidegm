import { describe, expect, it } from "vitest";
import { addDays } from "./calendar";
import { TALK_TUNING, reassureChance, talkToPlayer, teamTalk } from "./conversations";
import { overall } from "./ratings";
import { newGame } from "./season";
import { syntheticSnapshot } from "./testing/synthetic";
import type { Player } from "./types";
import type { GameWorld } from "./world";

function save() {
  return newGame(syntheticSnapshot(2, 8, 3), { userClubId: "c11", startMode: "season-start", seed: 3 });
}

function mine(w: GameWorld): Player[] {
  return Object.values(w.players).filter((p) => p.clubId === "c11").sort((a, b) => overall(b) - overall(a));
}

/** He played recently, with these ratings. */
function played(w: GameWorld, p: Player, ratings: number[]) {
  p.lastRatings = ratings;
  (p.medical ??= { fragility: 1, recent: 0, log: [] }).lastMatch = addDays(w.meta.date, -3);
  p.morale = 60;
}

describe("talking to a player", () => {
  it("praise lands when it's deserved, and you can't keep talking to him", () => {
    const w = save();
    const [a, b] = mine(w);
    played(w, a, [7.4, 7.8, 7.2]);
    played(w, b, [6.0, 6.2, 5.9]);
    expect(talkToPlayer(w, a.id, "praise").ok).toBe(true);
    expect(talkToPlayer(w, b.id, "praise").ok).toBe(true);
    expect(a.morale).toBe(60 + TALK_TUNING.praise[0]);
    expect(b.morale).toBe(60 + TALK_TUNING.praise[2]);
    expect(talkToPlayer(w, a.id, "praise").ok).toBe(false);
    w.meta.date = addDays(w.meta.date, TALK_TUNING.playerEvery);
    played(w, a, [7.4, 7.8, 7.2]);
    expect(talkToPlayer(w, a.id, "praise").ok).toBe(true);
  });

  it("criticism: a professional takes it, anyone in good form thinks it unfair", () => {
    const w = save();
    const [a, b, c] = mine(w);
    played(w, a, [6.0, 6.1, 6.2]);
    a.personality.professionalism = 18;
    played(w, b, [6.0, 6.1, 6.2]);
    b.personality.professionalism = 5;
    played(w, c, [7.5, 7.5, 7.5]);
    for (const p of [a, b, c]) talkToPlayer(w, p.id, "criticise");
    expect(a.morale).toBe(60 + TALK_TUNING.criticiseTaken);
    expect(b.morale).toBe(60 + TALK_TUNING.criticiseSulk);
    expect(c.morale).toBe(60 + TALK_TUNING.criticiseUnfair);
  });

  it("a promise of football settles a player left out, and only so many can be promised a place", () => {
    const w = save();
    const squad = mine(w);
    const out = squad[squad.length - 1];
    out.transferStatus = "unsettled";
    out.morale = 30;
    expect(talkToPlayer(w, out.id, "promise-starter").ok).toBe(true);
    expect(out.promise?.role).toBe("starter");
    expect(out.transferStatus).toBe("none");
    expect(out.morale).toBe(30 + TALK_TUNING.promiseLeftOut);
    let made = 1;
    for (const p of squad.slice(0, 15)) if (talkToPlayer(w, p.id, "promise-starter").ok) made++;
    expect(made).toBe(TALK_TUNING.maxStarterPromises);
  });

  it("a loyal player at a big club is easier to talk round than an ambitious one", () => {
    const w = save();
    const [a, b] = mine(w);
    a.transferStatus = b.transferStatus = "requested";
    a.personality.loyalty = 18; a.personality.ambition = 6;
    b.personality.loyalty = 4; b.personality.ambition = 18;
    expect(reassureChance(w, a)).toBeGreaterThan(reassureChance(w, b) + 0.3);
    const r = talkToPlayer(w, a.id, "reassure");
    expect(r.ok).toBe(true);
    const status: string = a.transferStatus;
    expect(status === "none" || status === "requested").toBe(true);
    expect(w.talks?.[0].playerId).toBe(a.id);
    expect(talkToPlayer(w, mine(w)[5].id, "reassure").ok).toBe(false);
  });
});

describe("squad meetings", () => {
  it("rallying after defeats lifts the first team; one meeting a week", () => {
    const w = save();
    const games = w.fixtures.filter((f) => f.homeId === "c11" || f.awayId === "c11").sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
    for (const f of games) f.result = f.homeId === "c11" ? { homeGoals: 0, awayGoals: 2 } : { homeGoals: 2, awayGoals: 0 };
    const first = mine(w).slice(0, TALK_TUNING.squad);
    for (const p of first) p.morale = 50;
    expect(teamTalk(w, "rally").ok).toBe(true);
    for (const p of first) expect(p.morale).toBe(50 + TALK_TUNING.meetingFits);
    expect(teamTalk(w, "praise").ok).toBe(false);
    expect(w.talks?.[0].playerId).toBeNull();
  });
});
