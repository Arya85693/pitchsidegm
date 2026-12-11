/**
 * The assistant manager: a few plain suggestions for the user's side during a live match, so a
 * change is never made blind. Each one says why, and most come with the change ready to make.
 *
 * It reads the match state only (fitness, cards, injuries, the score, the clock, how each
 * player is rating so far, and how he is doing in his own duels) and draws no random numbers, so asking for advice never changes a
 * match. The figures it quotes come from the engine itself: a tired player plays at
 * 0.8 + 0.2 x his fitness of his level, and an injured one at 85%.
 */
import { ratingInPosition } from "../ratings";
import { POSITION_GROUP, type Position, type Tactics } from "../types";
import { liveRating, matchMinute } from "./engine";
import type { MatchPlayer, MatchState, Side, TeamState } from "./types";

export const ADVICE_TUNING = {
  /** Fitness below which a player is worth replacing: before and from the 75th minute. */
  tired: 72,
  tiredLate: 80,
  /** Fitness gap below that line that makes it urgent. */
  veryTired: 10,
  /** Live rating at or below which a player is struggling (from the 55th minute): about the
   *  worst tenth of outfield players at that stage. */
  poorRating: 5.7,
  poorFrom: 55,
  /** A booked player is at risk from this minute if he is rating below this or keeps fouling. */
  yellowFrom: 55,
  yellowRating: 6.0,
  yellowFouls: 4,
  /** Chasing the game from this minute; protecting a one-goal lead from this one. */
  chaseFrom: 65,
  protectFrom: 80,
  /** Winning his duels: balls won (tackles and interceptions) at this rate per 90 or better (about
   *  the top third of outfield players in this engine), at least 3, and twice the times he has been
   *  dribbled past. Such a player stays on even when quiet going forward. */
  duelsWonPer90: 8,
  duelsWonMin: 3,
  /** Losing his duels: dribbled past at this rate per 90 or worse (the worst tenth), at least 4
   *  times, and more often than he wins the ball. */
  beatenPer90: 7,
  beatenMin: 4,
  /** From this minute a lost duel is worth acting on. */
  duelFrom: 30,
  /** A player rating this well is playing well. */
  goodRating: 7.3,
  /** Tired players before the press is worth dropping. */
  tiredToEasePress: 4,
  maxItems: 3,
};

export interface Advice {
  id: string;
  /** 3 = act now (an injury), 2 = worth doing soon, 1 = worth a thought. */
  urgency: 1 | 2 | 3;
  title: string;
  reason: string;
  sub?: { outId: string; inId: string };
  tactics?: Partial<Tactics>;
}

const group = (p: Position) => POSITION_GROUP[p];

/** How well a player would do in a role right now: his rating there, lowered by tiredness. */
function fitIn(p: MatchPlayer, role: Position): number {
  return ratingInPosition(p, role) * (0.8 + 0.2 * (p.condition / 100)) * (p.injured ? 0.85 : 1);
}

function bench(t: TeamState, taken: Set<string>): MatchPlayer[] {
  return t.players.filter((p) => !p.onPitch && p.enteredAt === -1 && !p.red && !taken.has(p.id));
}

/** The best substitute for a role (a keeper only for a keeper). */
function bestFor(t: TeamState, role: Position, taken: Set<string>): MatchPlayer | null {
  let best: MatchPlayer | null = null;
  for (const m of bench(t, taken)) {
    if ((role === "GK") !== (m.positions[0] === "GK")) continue;
    if (!best || fitIn(m, role) > fitIn(best, role)) best = m;
  }
  return best;
}

const surname = (p: MatchPlayer) => p.name.split(" ").slice(-1)[0] || p.name;

/** Ball won back against times beaten: how a player is doing against his direct opponent. */
export function duels(s: MatchState, p: MatchPlayer): { won: number; beaten: number; winning: boolean; losing: boolean } {
  const a = ADVICE_TUNING;
  const won = p.c.tackles + p.c.interceptions;
  const beaten = p.c.beaten;
  const left = p.leftAt >= 0 ? p.leftAt : s.elapsed;
  const per90 = 90 / Math.max(15, (left - Math.max(0, p.enteredAt)) / 60);
  return {
    won,
    beaten,
    winning: won >= a.duelsWonMin && won * per90 >= a.duelsWonPer90 && won >= 2 * beaten,
    losing: beaten >= a.beatenMin && beaten * per90 >= a.beatenPer90 && beaten > won,
  };
}

/** His attacking output so far: goals, assists, chances made, shots and dribbles. */
function attacking(p: MatchPlayer): number {
  const c = p.c;
  return c.goals + c.assists * 0.6 + c.keyPasses * 0.15 + c.shotsOnTarget * 0.08 + c.dribblesWon * 0.1 - c.dispossessed * 0.06;
}

export interface PlayerNote {
  text: string;
  tone: "good" | "warn" | "bad" | "neutral";
}

/** One line on how a player on the pitch is doing, for the substitutions list. */
export function playerNote(s: MatchState, p: MatchPlayer): PlayerNote {
  const a = ADVICE_TUNING;
  const { minute } = matchMinute(s);
  const line = minute >= 75 ? a.tiredLate : a.tired;
  const d = duels(s, p);
  const r = liveRating(s, p);
  if (p.injured) return { text: "Injured: playing at about 85%", tone: "bad" };
  if (p.role !== "GK" && d.losing) return { text: `Beaten ${d.beaten} times by his man, won the ball back ${d.won}`, tone: "bad" };
  if (p.yellow === 1 && p.c.fouls >= a.yellowFouls) return { text: `Booked, ${p.c.fouls} fouls: at risk of a second yellow`, tone: "warn" };
  if (p.role !== "GK" && p.condition < line) return { text: `Tiring: ${Math.round(p.condition)}% fitness`, tone: "warn" };
  if (p.yellow === 1) return { text: "Booked", tone: "warn" };
  if (r >= a.goodRating) return { text: d.winning ? "Playing well, winning his duels" : "Playing well", tone: "good" };
  // A midfielder or forward doing little going forward can still be doing his job against his man.
  if (p.role && group(p.role) !== "DEF" && p.role !== "GK" && d.winning && attacking(p) < 0.3) {
    return { text: `Quiet going forward but winning his duels (${d.won} won, beaten ${d.beaten}): keep him on`, tone: "good" };
  }
  if (d.winning) return { text: `Winning his duels (${d.won} won, beaten ${d.beaten})`, tone: "good" };
  return { text: "", tone: "neutral" };
}

export function matchAdvice(s: MatchState, side: Side): Advice[] {
  if (s.phase === "full_time") return [];
  const a = ADVICE_TUNING;
  const t = s[side];
  const o = s[side === "home" ? "away" : "home"];
  const { minute } = matchMinute(s);
  const secondHalf = s.half === 2 || s.phase === "half_time";
  const subsLeft = s.maxSubs - t.subsUsed;
  const out: Advice[] = [];
  const takenIn = new Set<string>();
  const takenOut = new Set<string>();

  const offerSub = (p: MatchPlayer, urgency: Advice["urgency"], title: (inn: MatchPlayer) => string, reason: string, role = p.role!) => {
    if (subsLeft <= 0 || takenOut.has(p.id)) return;
    const inn = bestFor(t, role, takenIn);
    if (!inn) return;
    takenIn.add(inn.id);
    takenOut.add(p.id);
    out.push({ id: `sub-${p.id}-${inn.id}`, urgency, title: title(inn), reason, sub: { outId: p.id, inId: inn.id } });
  };

  const onPitch = t.pitch.filter((p) => p.role);

  // 1. Injuries: he plays on at 85% and can make it worse.
  for (const p of onPitch.filter((x) => x.injured)) {
    offerSub(p, 3, (inn) => `Replace the injured ${surname(p)} with ${surname(inn)}`,
      `${p.name} is carrying an injury: he plays at about 85% and risks making it worse.`);
  }

  // 2. A booked player who is struggling or fouling: a second yellow leaves you with ten.
  if (minute >= a.yellowFrom) {
    for (const p of onPitch.filter((x) => x.yellow === 1 && x.role !== "GK")) {
      const r = liveRating(s, p);
      if (r >= a.yellowRating && p.c.fouls < a.yellowFouls) continue;
      offerSub(p, p.c.fouls >= a.yellowFouls ? 2 : 1, (inn) => `Take off the booked ${surname(p)} for ${surname(inn)}`,
        `On a yellow card${p.c.fouls >= a.yellowFouls ? ` with ${p.c.fouls} fouls` : ""} and rating ${r.toFixed(1)}: a second booking would leave you with ten.`);
    }
  }

  // 3. Chasing the game: a defender off for an attacker, and attack.
  const behind = t.goals < o.goals;
  if (behind && minute >= a.chaseFrom) {
    const defenders = onPitch.filter((p) => group(p.role!) === "DEF");
    if (defenders.length > 3) {
      const weakest = [...defenders].sort((x, y) => fitIn(x, x.role!) - fitIn(y, y.role!))[0];
      offerSub(weakest, 2, (inn) => `Chase the game: ${surname(inn)} on for ${surname(weakest)}`,
        `You're ${o.goals - t.goals} down with ${Math.max(1, 90 - minute)} minutes left: an extra forward in place of a defender.`, "ST");
    }
    if (t.tactics.mentality !== "attacking") {
      out.push({ id: "attack", urgency: 2, title: "Switch to an attacking mentality", reason: "You need a goal: push more players forward and shoot more often.", tactics: { mentality: "attacking" } });
    }
  }

  // 4. Tired players, worst first.
  const line = minute >= 75 ? a.tiredLate : a.tired;
  if (secondHalf) {
    const tired = onPitch.filter((p) => p.role !== "GK" && p.condition < line).sort((x, y) => x.condition - y.condition);
    for (const p of tired) {
      const below = Math.round((1 - (0.8 + 0.2 * (p.condition / 100))) * 100);
      offerSub(p, p.condition < line - a.veryTired ? 2 : 1, (inn) => `Fresh legs: ${surname(inn)} for ${surname(p)}`,
        `${p.name} is down to ${Math.round(p.condition)}% fitness, playing about ${below}% below his level, and tired muscles get injured more often.`);
    }
  }

  // 5. Losing his own battle: his man keeps getting past him.
  if (minute >= a.duelFrom) {
    for (const p of onPitch.filter((x) => x.role !== "GK" && duels(s, x).losing)) {
      const d = duels(s, p);
      offerSub(p, 1, (inn) => `${surname(p)} is losing his duel: try ${surname(inn)}`,
        `His man has gone past him ${d.beaten} times and he has won the ball back only ${d.won}.`);
    }
  }

  // 6. Struggling players with a better option on the bench. A player who is quiet going forward
  //    but winning his own duels is doing his job, and stays on.
  if (minute >= a.poorFrom) {
    for (const p of onPitch.filter((x) => x.role !== "GK")) {
      const r = liveRating(s, p);
      if (r > a.poorRating || takenOut.has(p.id) || duels(s, p).winning) continue;
      const inn = bestFor(t, p.role!, takenIn);
      if (!inn || fitIn(inn, p.role!) < fitIn(p, p.role!)) continue;
      offerSub(p, 1, (x) => `${surname(p)} is struggling: try ${surname(x)}`,
        `${p.name} is rating ${r.toFixed(1)} so far, and ${inn.name} would do at least as well at ${p.role}.`);
    }
  }

  // 7. Protecting a one-goal lead late on.
  if (t.goals - o.goals === 1 && minute >= a.protectFrom && t.tactics.mentality === "attacking") {
    out.push({ id: "protect", urgency: 1, title: "Protect the lead: switch to balanced", reason: "One goal up late on: fewer players committed forward means fewer counter-attacks against you.", tactics: { mentality: "balanced" } });
  } else if (t.goals - o.goals === 1 && minute >= a.protectFrom + 5 && t.tactics.mentality === "balanced") {
    out.push({ id: "protect", urgency: 1, title: "See it out: switch to defensive", reason: "A one-goal lead with the clock running down: sit deeper and keep your shape.", tactics: { mentality: "defensive" } });
  }

  // 8. A high press with a tired team.
  const tiredCount = onPitch.filter((p) => p.role !== "GK" && p.condition < line).length;
  if (t.tactics.pressing === "high" && tiredCount >= a.tiredToEasePress) {
    out.push({ id: "press", urgency: 1, title: "Ease off the press", reason: `${tiredCount} of your players are tiring. Pressing high drains them about a fifth faster.`, tactics: { pressing: "medium" } });
  }

  return out.sort((x, y) => y.urgency - x.urgency).slice(0, a.maxItems);
}
