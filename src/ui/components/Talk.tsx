/**
 * Talking to players (the player page), squad meetings and the dressing room (Squad), and the
 * fans (Home).
 */
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { daysBetween, formatDay } from "../../engine/calendar";
import { leftOut, nextTalk, recentResults, talkOptions, teamTalkReady, TALK_TUNING, type PlayerTalk, type TeamTalk } from "../../engine/conversations";
import { attendanceFactor, fanParts } from "../../engine/fans";
import { dressingRoom } from "../../engine/managers";
import { promiseProgress } from "../../engine/transfers/promises";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { Bar, Panel, PlayerLink, StatusTag } from "./bits";
import { ovr, squad, userClub } from "../lib/select";

/** Scroll to this panel when the link's hash names it. */
function useAnchor(id: string) {
  const hash = useLocation().hash;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hash === `#${id}`) ref.current?.scrollIntoView({ block: "start" }); }, [hash, id]);
  return ref;
}

export function moraleWord(m: number): string {
  return m >= 80 ? "Delighted" : m >= 65 ? "Happy" : m >= 50 ? "Content" : m >= 35 ? "Frustrated" : m >= 20 ? "Unhappy" : "Very unhappy";
}

function moraleTone(m: number): "pos" | "accent" | "neg" {
  return m >= 60 ? "pos" : m >= 35 ? "accent" : "neg";
}

/** The player page: how he feels, and what you can say to him. */
export function TalkPanel({ player: p }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const wait = nextTalk(p);
  const waiting = !!wait && wait > world.meta.date;
  const last = (world.talks ?? []).find((t) => t.playerId === p.id);
  const pr = promiseProgress(world, p);
  const ref = useAnchor("talk");
  return (
    <div id="talk" ref={ref} className="scroll-mt-28">
      <Panel title="Talk to him">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-semibold">{moraleWord(p.morale)}</span>
          <span className="num text-sm text-muted">Morale {Math.round(p.morale)}/100</span>
        </div>
        <div className="mt-2"><Bar value={p.morale} tone={moraleTone(p.morale)} /></div>
        {p.statusReason && <p className="mt-2 text-xs text-muted">{p.statusReason}.</p>}
        {pr && (
          <p className="mt-2 text-xs text-muted">
            Promised {p.promise!.role === "starter" ? "a starting place" : "regular football"}: {pr.matches === 0
              ? "judged once he has been fit for 8 league games."
              : `${p.promise!.role === "starter" ? `${pr.starts} starts` : `${pr.apps} games`} of the ${pr.needed} he needs from ${pr.matches} so far${p.promise!.broken ? " (broken)" : ""}.`}
          </p>
        )}
        <ul className="mt-3 grid gap-2">
          {talkOptions(world, p).map((o) => (
            <li key={o.talk} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{o.label}</p>
                <p className="text-xs text-muted">{o.hint}</p>
              </div>
              <button className="btn text-xs shrink-0" disabled={busy || waiting || !o.ok} onClick={() => run({ type: "talkPlayer", playerId: p.id, talk: o.talk as PlayerTalk })}>Talk</button>
            </li>
          ))}
        </ul>
        {waiting && <p className="mt-3 text-xs text-muted">You spoke to him on {formatDay(p.talkedOn!)}: next chat from {formatDay(wait!)}.</p>}
        {last && <p className="mt-2 text-xs"><span className="label mr-1">Last time</span>{last.text}</p>}
      </Panel>
    </div>
  );
}

const MEETINGS: { talk: TeamTalk; label: string; when: string }[] = [
  { talk: "rally", label: "Rally the squad", when: "After bad results." },
  { talk: "praise", label: "Praise the squad", when: "After good results." },
  { talk: "demand", label: "Demand more", when: "When they've let you down: the professionals respond, others sulk." },
];

/** Squad: the dressing room, a squad meeting, and every player's mood. */
export function DressingRoomView() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const room = dressingRoom(world, club);
  const r = recentResults(world);
  const wait = teamTalkReady(world);
  const players = squad(world, club.id).filter((p) => !p.loanFrom);
  const average = players.length ? players.reduce((s, p) => s + p.morale, 0) / players.length : 0;
  const endYear = Number(world.meta.season.slice(0, 4)) + 1;
  const lastMeeting = (world.talks ?? []).find((t) => t.playerId === null);
  const issues = (p: Player): string[] => {
    const out: string[] = [];
    const pr = promiseProgress(world, p);
    if (p.promise?.broken && p.promise.season === world.meta.season) out.push("Broken promise");
    else if (pr) out.push(`Promised ${p.promise!.role === "starter" ? "a place" : "football"}: ${p.promise!.role === "starter" ? pr.starts : pr.apps}/${pr.needed}`);
    const lastGame = p.medical?.lastMatch;
    if (leftOut(world, p)) out.push(lastGame ? `No game for ${Math.max(2, Math.floor(daysBetween(lastGame, world.meta.date) / 7))} weeks` : "Hasn't played yet");
    if (p.retirePlan?.retire && p.retirePlan.season === world.meta.season) out.push("Retiring");
    else if (p.contract.expires <= endYear) out.push("Contract ends this season");
    return out;
  };
  const sorted = [...players].sort((a, b) => a.morale - b.morale);
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Panel title="The dressing room">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <span className={`font-display text-xl font-bold uppercase ${room.label === "split" ? "text-neg" : room.label === "unrest" ? "text-warn" : "text-pos"}`}>
            {room.label === "split" ? "Split" : room.label === "unrest" ? "Unrest" : "Settled"}
          </span>
          <span className="num text-sm text-muted">Average morale {Math.round(average)}/100</span>
        </div>
        <p className="mt-1 text-xs text-muted">
          {room.label === "settled" ? "No more than one of your best 16 players is unsettled or wants to leave." : `${room.unhappy.join(", ")} ${room.unhappy.length === 1 ? "is" : "are"} unsettled or want${room.unhappy.length === 1 ? "s" : ""} to leave. The board counts it if results turn.`}
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="label text-left">
                <th className="py-1 pr-2">Player</th>
                <th className="py-1 pr-2 w-40">Morale</th>
                <th className="py-1 pr-2">Status</th>
                <th className="py-1 pr-2">What's on his mind</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => {
                const next = nextTalk(p);
                const canTalk = !next || next <= world.meta.date;
                return (
                  <tr key={p.id} className="border-t border-line">
                    <td className="py-1.5 pr-2"><PlayerLink player={p} /> <span className="num text-xs text-muted">{ovr(p)}</span></td>
                    <td className="py-1.5 pr-2">
                      <div className="flex items-center gap-2"><Bar value={p.morale} tone={moraleTone(p.morale)} /><span className="text-xs text-muted w-20">{moraleWord(p.morale)}</span></div>
                    </td>
                    <td className="py-1.5 pr-2"><StatusTag player={p} /></td>
                    <td className="py-1.5 pr-2 text-xs text-muted">{issues(p).join(" · ")}</td>
                    <td className="py-1.5 text-right">
                      <Link to={`/player/${p.id}#talk`} className={`text-xs ${canTalk ? "link-accent" : "text-muted"}`}>{canTalk ? "Talk" : `From ${formatDay(next!)}`}</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-5 content-start">
        <Panel title="Squad meeting">
          <p className="text-sm">{r.games ? `${r.wins} win${r.wins === 1 ? "" : "s"} and ${r.losses} defeat${r.losses === 1 ? "" : "s"} in your last ${r.games}.` : "No games yet."}</p>
          <p className="text-xs text-muted">Your best {TALK_TUNING.squad} players hear it. One meeting a week; say what fits the results.</p>
          <ul className="mt-3 grid gap-2">
            {MEETINGS.map((m) => (
              <li key={m.talk} className="flex items-center justify-between gap-3">
                <div><p className="text-sm font-medium">{m.label}</p><p className="text-xs text-muted">{m.when}</p></div>
                <button className="btn text-xs shrink-0" disabled={busy || !!wait} onClick={() => run({ type: "teamTalk", talk: m.talk })}>Hold it</button>
              </li>
            ))}
          </ul>
          {wait && <p className="mt-3 text-xs text-muted">Next meeting from {formatDay(wait)}.</p>}
          {lastMeeting && <p className="mt-2 text-xs"><span className="label mr-1">Last meeting</span>{lastMeeting.text}</p>}
        </Panel>
        <Panel title="Recent talks">
          {(world.talks ?? []).length === 0 ? <p className="text-sm text-muted">You haven't spoken to anyone yet.</p> : (
            <ul className="grid gap-2 text-sm">
              {(world.talks ?? []).slice(0, 8).map((t, i) => (
                <li key={i}>
                  <span className="num text-xs text-muted mr-2">{formatDay(t.date)}</span>
                  {t.text}
                  <span className={`num text-xs ml-1 ${t.delta > 0 ? "text-pos" : t.delta < 0 ? "text-neg" : "text-muted"}`}>{t.delta > 0 ? "+" : ""}{t.delta}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** Home: the fans' mood, why, and what it does. */
export function FansPanel() {
  const world = useWorld();
  const club = userClub(world);
  const fans = club.fans;
  const parts = fanParts(world, club);
  const mood = fans?.mood ?? parts.mood;
  const label = fans?.label ?? "Content";
  const tone = mood >= 65 ? "text-pos" : mood >= 30 ? "text-warn" : "text-neg";
  const seats = Math.round((attendanceFactor(club) - 1) * 100);
  const sign = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  const ref = useAnchor("fans");
  return (
    <div id="fans" ref={ref} className="scroll-mt-28">
      <Panel title="The fans">
        <div className="flex items-baseline justify-between gap-3">
          <span className={`font-display text-xl font-bold uppercase ${tone}`}>{label}</span>
          <span className="num text-sm text-muted">Mood {mood}/100</span>
        </div>
        <div className="mt-2"><Bar value={mood} tone={mood >= 65 ? "pos" : mood >= 30 ? "accent" : "neg"} /></div>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
          <div><dt className="label">Results</dt><dd className="num">{sign(parts.results)}</dd></div>
          <div><dt className="label">Season</dt><dd className="num">{sign(parts.season)}</dd></div>
          <div><dt className="label">Events</dt><dd className="num">{sign(parts.events)}</dd></div>
        </dl>
        {(fans?.events ?? []).length > 0 && (
          <ul className="mt-3 grid gap-1 text-sm">
            {fans!.events.slice(0, 5).map((e, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span><span className="num text-xs text-muted mr-2">{formatDay(e.date)}</span>{e.text}</span>
                <span className={`num text-xs ${e.delta > 0 ? "text-pos" : "text-neg"}`}>{sign(e.delta)}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">
          {seats === 0 ? "Attendances as usual." : `Attendances ${seats > 0 ? "up" : "down"} about ${Math.abs(seats)}% on a normal crowd.`}
          {label === "Protesting" || label === "Angry" ? " The board is listening to them." : label === "Euphoric" ? " The board is enjoying it." : ""}
          {" "}Updated every Monday; events fade over about two months.
        </p>
      </Panel>
    </div>
  );
}
