/**
 * Press conferences: a few questions before and after the big games.
 *
 * The big games are a derby, a league game against a side in the top four, and a cup or
 * European knockout tie. The morning of one, the press is waiting; after it (and after any
 * heavy defeat) they want a word again. Each answer moves the squad's morale, sometimes one
 * player's, and the fans' mood, which the board listens to. A bold claim ("we'll win the
 * derby") pleases the fans now and is judged by the result. Facing the press is optional:
 * a conference nobody turns up to lapses at kick-off. Set by design: there is no real record
 * of press conferences to fit.
 */
import { daysBetween } from "./calendar";
import { fanReact } from "./fans";
import { postInbox } from "./inbox";
import { tableFor } from "./news";
import { overall } from "./ratings";
import { rivalryTier } from "./transfers/rivals";
import { recentForm } from "./conversations";
import type { Fixture, Player } from "./types";
import type { GameWorld } from "./world";

export const PRESS_TUNING = {
  /** A league opponent this high in the table makes it a big game, once this many games are played. */
  topSide: 4,
  topFrom: 4,
  /** A defeat by this many goals brings the press after any game. */
  heavyDefeat: 3,
  /** Form (average rating over recent games) for the questions about one player. */
  poorForm: 6.5,
  goodForm: 7.5,
  /** Personality from which criticism is taken well. */
  professional: 13,
  /** The squad: the best this many players hear it. */
  squad: 16,
  /** Below this board confidence the press ask about your job. */
  nervous: 50,
  /** An unanswered after-match conference lapses after this many days. */
  postDays: 3,
  log: 20,
};

export type BigGame = "derby" | "top" | "knockout";

/** What an answer does. Squad morale goes to the first team; `squadPro` instead to its professionals. */
export interface PressAnswer {
  label: string;
  hint: string;
  reaction: string;
  fans: number;
  squad: number;
  squadPro?: number;
  playerId?: string;
  player?: number;
  claim?: PressClaim;
}

export interface PressQuestion {
  text: string;
  answers: PressAnswer[];
  chosen?: number;
}

export interface PressConference {
  id: string;
  kind: "pre" | "post";
  fixtureId: string;
  date: string;
  title: string;
  questions: PressQuestion[];
}

/** A bold claim, judged by a result or, for "keep", by the player still being here at the end of the season. */
export interface PressClaim {
  kind: "win" | "notLose" | "keep";
  fixtureId?: string;
  playerId?: string;
  text: string;
  success: { fans: number; squad: number };
  fail: { fans: number; squad: number };
}

export interface PressState {
  pending: PressConference | null;
  claims: PressClaim[];
  log: { date: string; title: string; text: string }[];
}

const press = (world: GameWorld): PressState => (world.press ??= { pending: null, claims: [], log: [] });

/** Why a fixture is a big game for the user's club, if it is. */
export function bigGame(world: GameWorld, f: Fixture): { kind: BigGame; text: string } | null {
  const us = world.meta.userClubId;
  const themId = f.homeId === us ? f.awayId : f.homeId;
  const them = world.clubs[themId];
  if (!them) return null;
  if (rivalryTier(us, themId)) return { kind: "derby", text: `the derby against ${them.name}` };
  const comp = world.competitions?.find((c) => c.id === f.competitionId && c.season === f.season);
  if (comp && f.round > 100) {
    const round = comp.rounds[f.round - 101]?.name ?? "knockout";
    return { kind: "knockout", text: `the ${comp.name} ${round.toLowerCase()} against ${them.name}` };
  }
  const league = world.leagues.find((l) => l.id === f.competitionId);
  if (league) {
    const table = tableFor(world, league.id);
    const i = table.findIndex((r) => r.clubId === themId);
    if (i >= 0 && i < PRESS_TUNING.topSide && table[i].played >= PRESS_TUNING.topFrom) {
      return { kind: "top", text: `${them.name}, ${ordinalWord(i + 1)} in the table` };
    }
  }
  return null;
}

const ordinalWord = (n: number) => ["first", "second", "third", "fourth"][n - 1] ?? `${n}th`;

function firstTeam(world: GameWorld): Player[] {
  return Object.values(world.players).filter((p) => p.clubId === world.meta.userClubId && !p.retired && !p.loanFrom)
    .sort((a, b) => overall(b) - overall(a)).slice(0, PRESS_TUNING.squad);
}

const pro = (p: Player) => p.personality.professionalism >= PRESS_TUNING.professional;

/** The opening question before a big game. */
function gameQuestion(world: GameWorld, f: Fixture, big: { kind: BigGame; text: string }): PressQuestion {
  const them = world.clubs[f.homeId === world.meta.userClubId ? f.awayId : f.homeId]!;
  if (big.kind === "derby") {
    return {
      text: `It's ${them.name} today. What does the derby mean to you?`,
      answers: [
        { label: "\"We're going to win it.\"", hint: "Bold: the fans love it now, and won't forget it if you lose.", reaction: "The back pages lead on it: the fans are fired up.",
          fans: 3, squad: 0, claim: { kind: "win", fixtureId: f.id, text: `You promised to beat ${them.shortName}`, success: { fans: 4, squad: 2 }, fail: { fans: -6, squad: -2 } } },
        { label: "\"It's the game our fans wait all season for.\"", hint: "Safe: the fans like hearing it.", reaction: "The fans like what they hear.", fans: 2, squad: 0 },
        { label: "\"Three points, like any other game.\"", hint: "Takes the pressure off the players; the fans want more than that.", reaction: "The players are calm; some fans wanted more fire.", fans: -2, squad: 2 },
      ],
    };
  }
  if (big.kind === "knockout") {
    const tie = big.text.replace(/^the /, "");
    return {
      text: `${tie[0].toUpperCase()}${tie.slice(1)}. How seriously do you take it?`,
      answers: [
        { label: "\"We want to win this competition.\"", hint: "The fans love it; a defeat now will sting.", reaction: "The fans are dreaming of a cup run.",
          fans: 3, squad: 0, claim: { kind: "notLose", fixtureId: f.id, text: `You said you wanted to win the ${compName(world, f)}`, success: { fans: 2, squad: 1 }, fail: { fans: -4, squad: -1 } } },
        { label: "\"Every game matters.\"", hint: "Steady: nothing to judge you on.", reaction: "Nothing for the papers to get hold of.", fans: 0, squad: 1 },
        { label: "\"The league comes first.\"", hint: "Honest, but the fans love a cup run.", reaction: "Some fans don't like hearing that the cup comes second.", fans: -3, squad: 0 },
      ],
    };
  }
  return {
    text: `You face ${big.text}. Can you beat them?`,
    answers: [
      { label: "\"We fear nobody.\"", hint: "Bold: the fans like it; a defeat will be thrown back at you.", reaction: "A headline for the fans to enjoy.",
        fans: 2, squad: 1, claim: { kind: "notLose", fixtureId: f.id, text: `You said you feared nobody before ${them.shortName}`, success: { fans: 3, squad: 2 }, fail: { fans: -4, squad: -2 } } },
      { label: "\"They're favourites, but we'll make it hard.\"", hint: "Safe: no pressure either way.", reaction: "Sensible, and soon forgotten.", fans: 0, squad: 1 },
      { label: "\"The pressure is all on them.\"", hint: "Lifts the players; the fans would rather hear fight.", reaction: "The players take it as confidence.", fans: -1, squad: 3 },
    ],
  };
}

function compName(world: GameWorld, f: Fixture): string {
  return world.competitions?.find((c) => c.id === f.competitionId && c.season === f.season)?.name ?? "cup";
}

/** A question about one player: one out of form, one who wants to go, or one in great form. */
function playerQuestion(world: GameWorld): PressQuestion | null {
  const t = PRESS_TUNING;
  const date = world.meta.date;
  const team = firstTeam(world);
  const poor = team.filter((p) => (recentForm(p, date) ?? 99) < t.poorForm).sort((a, b) => recentForm(a, date)! - recentForm(b, date)!)[0];
  if (poor) {
    return {
      text: `${poor.name} has struggled lately. Is his place under threat?`,
      answers: [
        { label: "\"He has my full backing.\"", hint: `Lifts ${poor.name}.`, reaction: `${poor.name} appreciates the support.`, fans: 0, squad: 0, playerId: poor.id, player: 6 },
        { label: "\"Everyone has to earn his place.\"", hint: pro(poor) ? "He's a professional: he'll take it as a challenge." : "He may take it badly; the squad hears that places are open.",
          reaction: pro(poor) ? `${poor.name} takes it as a challenge.` : `${poor.name} isn't happy to read it.`, fans: 1, squad: 1, playerId: poor.id, player: pro(poor) ? 2 : -5 },
        { label: "\"I don't talk about individuals.\"", hint: "Nothing either way.", reaction: "The question goes nowhere.", fans: 0, squad: 0 },
      ],
    };
  }
  const leaving = team.find((p) => p.transferStatus === "requested" || p.transferStatus === "unsettled");
  if (leaving) {
    const wants = leaving.transferStatus === "requested";
    return {
      text: `Reports say ${leaving.name} wants to leave. Will he be here next season?`,
      answers: [
        { label: "\"He's going nowhere.\"", hint: `The fans love it, and will remember it if he's sold this season.${wants ? " He wants out, so he won't." : ""}`,
          reaction: "The fans are relieved.", fans: 3, squad: 0, playerId: leaving.id, player: wants ? -3 : 3,
          claim: { kind: "keep", playerId: leaving.id, text: `You said ${leaving.name} was going nowhere`, success: { fans: 0, squad: 0 }, fail: { fans: -6, squad: 0 } } },
        { label: "\"Every player has a price.\"", hint: wants ? "He'll like it; the fans won't." : "The fans won't like it, and nor will he.",
          reaction: wants ? `${leaving.name} takes it as a way out.` : "The fans don't like what they hear.", fans: -3, squad: 0, playerId: leaving.id, player: wants ? 4 : -4 },
        { label: "\"No comment.\"", hint: "The fans read something into it.", reaction: "The papers read something into it.", fans: -1, squad: 0 },
      ],
    };
  }
  const star = team.filter((p) => (recentForm(p, date) ?? 0) >= t.goodForm).sort((a, b) => recentForm(b, date)! - recentForm(a, date)!)[0];
  if (star) {
    return {
      text: `${star.name} is in brilliant form. Is he the best in the league right now?`,
      answers: [
        { label: "\"He's world class.\"", hint: "He'll love it; the others may not.", reaction: `${star.name} is delighted.`, fans: 1, squad: 0, playerId: star.id, player: 4, squadPro: 0 },
        { label: "\"It's a team effort.\"", hint: "The squad likes the credit.", reaction: "The squad likes that.", fans: 0, squad: 1 },
        { label: "\"He can do even better.\"", hint: pro(star) ? "A professional: he'll take it as a challenge." : "He may feel unappreciated.",
          reaction: pro(star) ? `${star.name} takes it as a challenge.` : `${star.name} expected more.`, fans: 0, squad: 0, playerId: star.id, player: pro(star) ? 3 : -2 },
      ],
    };
  }
  return null;
}

/** After the game: a question on the result. */
function resultQuestion(world: GameWorld, f: Fixture): PressQuestion {
  const us = f.homeId === world.meta.userClubId;
  const mine = us ? f.result!.homeGoals : f.result!.awayGoals;
  const theirs = us ? f.result!.awayGoals : f.result!.homeGoals;
  const score = `${mine}-${theirs}`;
  if (mine > theirs) {
    return {
      text: `A ${score} win. Who deserves the credit?`,
      answers: [
        { label: "\"The players were magnificent.\"", hint: "The squad loves it.", reaction: "The players enjoy reading it.", fans: 0, squad: 3 },
        { label: "\"The fans drove us on.\"", hint: "The fans love it.", reaction: "The fans love it.", fans: 3, squad: 0 },
        { label: "\"We can still play much better.\"", hint: "The professionals push on; the rest feel it's harsh.", reaction: "The professionals agree; some of the others think it's harsh.", fans: 0, squad: -1, squadPro: 2 },
      ],
    };
  }
  if (mine === theirs) {
    return {
      text: `${score}. A fair result?`,
      answers: [
        { label: "\"We should have won.\"", hint: "The fans like the ambition; it puts pressure on the players.", reaction: "The fans like the ambition.", fans: 1, squad: -1 },
        { label: "\"I'm proud of the effort.\"", hint: "The players like it; the fans wanted a win.", reaction: "The players appreciate it.", fans: -1, squad: 2 },
        { label: "\"A point is a fair result.\"", hint: "Nothing either way.", reaction: "Nothing for the papers.", fans: 0, squad: 0 },
      ],
    };
  }
  return {
    text: `A ${score} defeat. What went wrong?`,
    answers: [
      { label: "\"I take full responsibility.\"", hint: "Shields the players; the fans respect it.", reaction: "The players appreciate you taking the blame.", fans: 1, squad: 2 },
      { label: "\"The players let themselves down.\"", hint: "The fans agree; the professionals take it, the others sulk.", reaction: "The fans agree. Some of the players don't.", fans: 2, squad: -4, squadPro: 1 },
      { label: "\"We were unlucky.\"", hint: "The players like it; the fans saw the game.", reaction: "The fans don't buy it.", fans: -3, squad: 1 },
    ],
  };
}

/** After a heavy defeat or when the board is losing patience. */
function jobQuestion(world: GameWorld): PressQuestion | null {
  // The board's confidence as last logged (each Monday).
  const last = [...(world.boardLog ?? [])].reverse().find((x) => x.clubId === world.meta.userClubId && x.season === world.meta.season);
  if (!last || last.confidence >= PRESS_TUNING.nervous) return null;
  return {
    text: "Is your job under threat?",
    answers: [
      { label: "\"I'm the right man for this club.\"", hint: "Fight: the fans like it.", reaction: "The fans like the fight in it.", fans: 2, squad: 0 },
      { label: "\"That's for the board to decide.\"", hint: "The players sense the uncertainty.", reaction: "The players read it as a manager on his way out.", fans: 0, squad: -2 },
      { label: "\"We'll turn this round together.\"", hint: "The squad rallies round.", reaction: "The squad rallies round.", fans: 0, squad: 2 },
    ],
  };
}

function notify(world: GameWorld, c: PressConference, body: string): void {
  postInbox(world, {
    key: `press:${c.id}`, date: world.meta.date, kind: "club", title: c.title, body,
    playerIds: [], clubIds: [], link: { to: "/dashboard#press", label: "Face the press" },
  });
}

/** The morning: a big game today brings the press; an after-match conference not faced lapses. */
export function pressMorning(world: GameWorld): void {
  const s = press(world);
  const date = world.meta.date;
  const id = world.meta.userClubId;
  const of = s.pending && world.fixtures.find((x) => x.id === s.pending!.fixtureId);
  // Lapsed: an after-match one left too long, or one from a club you no longer manage.
  if (s.pending && (!of || (of.homeId !== id && of.awayId !== id)
    || (s.pending.kind === "post" && daysBetween(s.pending.date, date) > PRESS_TUNING.postDays))) s.pending = null;
  const f = world.fixtures.find((x) => !x.result && x.date === date && (x.homeId === id || x.awayId === id));
  if (!f || s.pending?.fixtureId === f.id) return;
  const big = bigGame(world, f);
  if (!big) return;
  const questions = [gameQuestion(world, f, big), playerQuestion(world)].filter((q): q is PressQuestion => !!q);
  const c: PressConference = { id: `pre-${f.id}`, kind: "pre", fixtureId: f.id, date, title: `Press conference: ${big.text}`, questions };
  s.pending = c;
  notify(world, c, `The press are waiting before ${big.text}. Your answers reach the players and the fans; skip it and it lapses at kick-off.`);
}

/** After the user's match: bold claims are judged, and the press want a word after a big game or a heavy defeat. */
export function pressAfterMatch(world: GameWorld, f: Fixture): void {
  const s = press(world);
  judgeClaims(world, f);
  if (s.pending?.kind === "pre" && s.pending.fixtureId === f.id) s.pending = null;
  const us = f.homeId === world.meta.userClubId;
  const margin = us ? f.result!.awayGoals - f.result!.homeGoals : f.result!.homeGoals - f.result!.awayGoals;
  const big = bigGame(world, f);
  if (!big && margin < PRESS_TUNING.heavyDefeat) return;
  const them = world.clubs[us ? f.awayId : f.homeId];
  const questions = [resultQuestion(world, f), jobQuestion(world)].filter((q): q is PressQuestion => !!q);
  const c: PressConference = { id: `post-${f.id}`, kind: "post", fixtureId: f.id, date: world.meta.date, title: `After the game: ${them?.name ?? "the match"}`, questions };
  s.pending = c;
  notify(world, c, "The press want your thoughts on the game.");
}

function judgeClaims(world: GameWorld, f: Fixture): void {
  const s = press(world);
  const club = world.clubs[world.meta.userClubId];
  const us = f.homeId === world.meta.userClubId;
  const margin = us ? f.result!.homeGoals - f.result!.awayGoals : f.result!.awayGoals - f.result!.homeGoals;
  s.claims = s.claims.filter((c) => {
    if (c.fixtureId !== f.id) return true;
    const ok = c.kind === "win" ? margin > 0 : margin >= 0;
    const e = ok ? c.success : c.fail;
    if (club) fanReact(world, club, ok ? `${c.text}, and delivered` : `${c.text}, and didn't`, e.fans);
    moveSquad(world, e.squad);
    s.log.unshift({ date: world.meta.date, title: ok ? "A claim made good" : "A claim thrown back at you", text: ok ? `${c.text}, and delivered.` : `${c.text}, and the papers remember it.` });
    return false;
  });
  s.log.length = Math.min(s.log.length, PRESS_TUNING.log);
}

/** One of the user's players leaves: a "he's going nowhere" is thrown back. */
export function pressTransfer(world: GameWorld, p: Player, fromId: string | null): void {
  if (!world.press || fromId !== world.meta.userClubId) return;
  const s = world.press;
  const broken = s.claims.filter((c) => c.kind === "keep" && c.playerId === p.id);
  if (!broken.length) return;
  s.claims = s.claims.filter((c) => !broken.includes(c));
  const club = world.clubs[fromId];
  for (const c of broken) {
    if (club) fanReact(world, club, `${c.text}, then sold him`, c.fail.fans);
    s.log.unshift({ date: world.meta.date, title: "A claim thrown back at you", text: `${c.text}, then sold him.` });
  }
}

/** The season is over: claims about keeping players are kept. */
export function pressSeasonEnd(world: GameWorld): void {
  if (world.press) world.press.claims = world.press.claims.filter((c) => c.kind !== "keep");
}

function moveSquad(world: GameWorld, delta: number, proDelta?: number): void {
  if (!delta && !proDelta) return;
  for (const p of firstTeam(world)) {
    const d = proDelta !== undefined && pro(p) ? proDelta : delta;
    p.morale = Math.max(0, Math.min(100, Math.round((p.morale + d) * 10) / 10));
  }
}

/** An answer to the pending conference's question. */
export function answerPress(world: GameWorld, question: number, answer: number): { ok: boolean; text: string } {
  const c = world.press?.pending;
  const q = c?.questions[question];
  const a = q?.answers[answer];
  if (!c || !q || !a) return { ok: false, text: "There's no press conference to answer." };
  if (q.chosen !== undefined) return { ok: false, text: "You've answered that one." };
  q.chosen = answer;
  const club = world.clubs[world.meta.userClubId];
  if (club) fanReact(world, club, `Press conference: ${a.label.replace(/^"|"$/g, "")}`, a.fans);
  moveSquad(world, a.squad, a.squadPro);
  const p = a.playerId ? world.players[a.playerId] : undefined;
  if (p && a.player && p.clubId === world.meta.userClubId) p.morale = Math.max(0, Math.min(100, Math.round((p.morale + a.player) * 10) / 10));
  if (a.claim) world.press!.claims.push(a.claim);
  const s = world.press!;
  s.log.unshift({ date: world.meta.date, title: c.title, text: `${q.text} ${a.label} ${a.reaction}` });
  s.log.length = Math.min(s.log.length, PRESS_TUNING.log);
  return { ok: true, text: a.reaction };
}

/** The pending conference, if it still has questions to answer. */
export function pressOpen(world: GameWorld): PressConference | null {
  const c = world.press?.pending;
  return c && c.questions.some((q) => q.chosen === undefined) ? c : null;
}
