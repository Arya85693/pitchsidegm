/**
 * Talking to players as tiles: the talk on a player's page, and the dressing room on Squad
 * (every player's mood as a tile, the squad meeting and recent talks beside it).
 */
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { daysBetween, formatDay } from "../../engine/calendar";
import { leftOut, nextTalk, recentResults, talkOptions, teamTalkReady, TALK_TUNING, type PlayerTalk, type TeamTalk } from "../../engine/conversations";
import { dressingRoom } from "../../engine/managers";
import { promiseProgress } from "../../engine/transfers/promises";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { StatusTag } from "./bits";
import { Figure, Tile } from "./kit";
import { attrColour, groupColour } from "./SquadKit";
import { KitShirt } from "./KitShirt";
import { ovr, squad, userClub } from "../lib/select";

/** Scroll to this block when the link's hash names it. */
function useAnchor(id: string) {
  const hash = useLocation().hash;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hash === `#${id}`) ref.current?.scrollIntoView({ block: "start" }); }, [hash, id]);
  return ref;
}

/** The player page: how he feels, and what you can say to him. */
export function TalkTile({ player: p }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const wait = nextTalk(p);
  const waiting = !!wait && wait > world.meta.date;
  const last = (world.talks ?? []).find((t) => t.playerId === p.id);
  const pr = promiseProgress(world, p);
  const ref = useAnchor("talk");
  return (
    <div id="talk" ref={ref} className="max-w-2xl scroll-mt-28">
      <div>
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl">Talk to him</h2>
          <span className="text-right">
            <span className="num block text-4xl font-extrabold leading-none" style={{ color: attrColour(p.morale) }}>{Math.round(p.morale)}</span>
            <span className="text-sm text-muted">{moraleWord(p.morale)}</span>
          </span>
        </div>
        {p.statusReason && <p className="mt-2 text-sm text-muted">{p.statusReason}.</p>}
        {pr && (
          <p className="mt-2 text-sm text-muted">
            Promised {p.promise!.role === "starter" ? "a starting place" : "regular football"}: {pr.matches === 0
              ? "judged once he has been fit for 8 league games."
              : `${p.promise!.role === "starter" ? `${pr.starts} starts` : `${pr.apps} games`} of the ${pr.needed} he needs from ${pr.matches} so far${p.promise!.broken ? " (broken)" : ""}.`}
          </p>
        )}
        <ul className="mt-3 grid gap-2">
          {talkOptions(world, p).map((o) => (
            <li key={o.talk}>
              <button className="w-full rounded-sm bg-raised px-3 py-2 text-left transition-colors hover:bg-card-hover disabled:opacity-50"
                disabled={busy || waiting || !o.ok} onClick={() => run({ type: "talkPlayer", playerId: p.id, talk: o.talk as PlayerTalk })}>
                <span className="block font-display text-lg font-bold leading-tight">{o.label}</span>
                <span className="block text-xs text-muted">{o.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        {waiting && <p className="mt-3 text-xs text-muted">You spoke to him on {formatDay(p.talkedOn!)}: next chat from {formatDay(wait!)}.</p>}
        {last && <p className="mt-2 text-sm"><span className="font-semibold">Last time: </span>{last.text}</p>}
      </div>
    </div>
  );
}

const MEETINGS: { talk: TeamTalk; label: string; when: string }[] = [
  { talk: "rally", label: "Rally the squad", when: "After bad results" },
  { talk: "praise", label: "Praise the squad", when: "After good results" },
  { talk: "demand", label: "Demand more", when: "When they've let you down: the professionals respond, others sulk" },
];

/** Squad: the dressing room, a squad meeting, and every player's mood. */
export function DressingRoomTiles() {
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
  const mood = room.label === "split" ? "Split" : room.label === "unrest" ? "Unrest" : "Settled";
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Tile tone={room.label === "split" ? "neg" : room.label === "unrest" ? "warn" : "pos"} className="tile-cut">
            <Figure size="lg" label="The dressing room" value={mood} />
          </Tile>
          <Tile>
            <Figure size="lg" label="Average morale" value={<span style={{ color: attrColour(average) }}>{Math.round(average)}</span>} />
          </Tile>
        </div>
        <p className="text-sm text-muted">
          {room.label === "settled" ? "No more than one of your best 16 players is unsettled or wants to leave." : `${room.unhappy.join(", ")} ${room.unhappy.length === 1 ? "is" : "are"} unsettled or want${room.unhappy.length === 1 ? "s" : ""} to leave. The board counts it if results turn.`}
        </p>
        <h2 className="pt-2 text-2xl">Every player's mood</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {sorted.map((p) => {
            const next = nextTalk(p);
            const canTalk = !next || next <= world.meta.date;
            const notes = issues(p);
            return (
              <li key={p.id} className="player-tile flex items-center gap-3" style={{ "--group": groupColour(p) } as React.CSSProperties}>
                <KitShirt player={p} club={club} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    <Link to={`/player/${p.id}`} className="truncate font-semibold hover:text-accent">{p.name}</Link>
                    <span className="num text-xs text-muted">{ovr(p)}</span>
                    <StatusTag player={p} />
                  </p>
                  <p className="text-xs text-muted">{moraleWord(p.morale)}{notes.length ? `: ${notes.join(", ")}` : ""}</p>
                </div>
                <span className="num text-2xl font-extrabold" style={{ color: attrColour(p.morale) }}>{Math.round(p.morale)}</span>
                <Link to={`/player/${p.id}#talk`} className={`shrink-0 text-sm font-semibold ${canTalk ? "link-accent" : "text-muted"}`}>{canTalk ? "Talk" : `From ${formatDay(next!)}`}</Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="grid content-start gap-4">
        <Tile tone="club" club={club}>
          <h2 className="text-2xl">Squad meeting</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--slab-soft)" }}>
            {r.games ? `${r.wins} win${r.wins === 1 ? "" : "s"} and ${r.losses} defeat${r.losses === 1 ? "" : "s"} in your last ${r.games}. ` : "No games yet. "}
            Your best {TALK_TUNING.squad} hear it; one a week.
          </p>
          <ul className="mt-3 grid gap-2">
            {MEETINGS.map((m) => (
              <li key={m.talk}>
                <button className="w-full rounded-sm bg-black/25 px-3 py-2 text-left transition-colors hover:bg-black/40 disabled:opacity-50"
                  disabled={busy || !!wait} onClick={() => run({ type: "teamTalk", talk: m.talk })} aria-label={`${m.label}: hold it`}>
                  <span className="block font-display text-lg font-bold leading-tight">{m.label}</span>
                  <span className="block text-xs opacity-75">{m.when}</span>
                </button>
              </li>
            ))}
          </ul>
          {wait && <p className="mt-3 text-sm" style={{ color: "var(--slab-soft)" }}>Next meeting from {formatDay(wait)}.</p>}
          {lastMeeting && <p className="mt-2 text-sm"><span className="font-semibold">Last meeting: </span>{lastMeeting.text}</p>}
        </Tile>
        <Tile>
          <h2 className="text-2xl">Recent talks</h2>
          {(world.talks ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">You haven't spoken to anyone yet.</p> : (
            <ul className="mt-2 grid gap-2 text-sm">
              {(world.talks ?? []).slice(0, 8).map((t, i) => (
                <li key={i} className="flex gap-2">
                  <span className={`num w-8 shrink-0 text-right font-bold ${t.delta > 0 ? "text-pos" : t.delta < 0 ? "text-neg" : "text-muted"}`}>{t.delta > 0 ? "+" : ""}{t.delta}</span>
                  <span><span className="num mr-2 text-xs text-muted">{formatDay(t.date)}</span>{t.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Tile>
      </div>
    </div>
  );
}

/** How a player feels, in a word. */
export function moraleWord(m: number): string {
  return m >= 80 ? "Delighted" : m >= 65 ? "Happy" : m >= 50 ? "Content" : m >= 35 ? "Frustrated" : m >= 20 ? "Unhappy" : "Very unhappy";
}
