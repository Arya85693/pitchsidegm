/**
 * The manager's inbox: messages for the user's club (engine/inbox.ts), newest first.
 * Opening a message marks it read; the side panel shows who is out injured right now.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { daysBetween, formatDate, formatDay } from "../../engine/calendar";
import { howLong, type InboxKind, type InboxMessage } from "../../engine/inbox";
import type { GameWorld } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { Empty, PageTitle, Panel, PlayerLink } from "../components/bits";
import { KIND_LABEL } from "../lib/inbox";

const FILTERS: { id: string; label: string; kinds: InboxKind[] | null }[] = [
  { id: "all", label: "All", kinds: null },
  { id: "unread", label: "Unread", kinds: null },
  { id: "medical", label: "Medical", kinds: ["injury", "fit"] },
  { id: "transfers", label: "Transfers", kinds: ["offer", "loan-offer", "request", "unhappy", "arrival", "departure", "contracts"] },
  { id: "club", label: "Club & board", kinds: ["club", "board", "international", "training"] },
  { id: "season", label: "Season reviews", kinds: ["season"] },
];

const OFFER_STATUS: Record<string, string> = {
  pending: "Waiting for your answer",
  accepted: "Accepted",
  countered: "You countered",
  rejected: "Rejected",
  refused: "Refused",
  expired: "Expired",
  completed: "Deal done",
  withdrawn: "Withdrawn",
};

export function InboxScreen() {
  const world = useWorld();
  const { run } = useGame();
  const [filter, setFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const inbox = world.inbox ?? [];
  const unread = inbox.filter((m) => !m.read).length;

  const shown = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    if (filter === "unread") return inbox.filter((m) => !m.read);
    return f.kinds ? inbox.filter((m) => f.kinds!.includes(m.kind)) : inbox;
  }, [inbox, filter]);

  const open = (m: InboxMessage) => {
    setOpenId(openId === m.id ? null : m.id);
    if (!m.read) void run({ type: "readInbox", ids: [m.id] });
  };

  return (
    <>
      <PageTitle
        kicker="Manager's office"
        title="Inbox"
        right={
          <div className="flex gap-2">
            {(world.reviews?.length ?? 0) > 0 && <Link to="/review" className="btn">Season reviews</Link>}
            <button className="btn" disabled={unread === 0} onClick={() => run({ type: "readInbox", ids: "all" })}>
              Mark all read
            </button>
          </div>
        }
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2 grid gap-3 content-start">
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => {
              const count = f.id === "unread" ? unread : f.kinds ? inbox.filter((m) => !m.read && f.kinds!.includes(m.kind)).length : 0;
              return (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={`font-display uppercase tracking-wide text-sm px-3 py-1.5 rounded border ${
                    filter === f.id ? "border-accent text-text bg-accent-soft" : "border-line text-muted hover:text-text"
                  }`}
                >
                  {f.label}
                  {count > 0 && <span className="ml-1.5 num text-accent">{count}</span>}
                </button>
              );
            })}
          </div>
          <section className="card">
            {shown.length === 0 ? (
              <Empty>{inbox.length === 0 ? "Nothing yet. Messages arrive as the season goes on." : "No messages here."}</Empty>
            ) : (
              <ul className="divide-y divide-line">
                {shown.map((m) => (
                  <Message key={m.id} world={world} m={m} open={openId === m.id} onOpen={() => open(m)} />
                ))}
              </ul>
            )}
          </section>
        </div>
        <div className="grid gap-5 content-start">
          <InjuryList world={world} />
          <ContractList world={world} />
        </div>
      </div>
    </>
  );
}

function Message({ world, m, open, onOpen }: { world: GameWorld; m: InboxMessage; open: boolean; onOpen: () => void }) {
  const kind = KIND_LABEL[m.kind];
  const offer = m.offerId ? world.offers?.find((o) => o.id === m.offerId) : undefined;
  const players = m.playerIds.map((id) => world.players[id]).filter(Boolean);
  return (
    <li className={m.read ? "" : "bg-accent-soft/40"}>
      <button onClick={onOpen} className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-white/5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${m.read ? "bg-transparent" : "bg-accent"}`} aria-label={m.read ? undefined : "Unread"} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${kind.tone}`}>{kind.text}</span>
            <span className="text-xs text-muted num">{formatDate(m.date)}</span>
            {offer && <span className={`text-xs ${offer.status === "pending" ? "text-accent" : "text-muted"}`}>{OFFER_STATUS[offer.status]}</span>}
          </span>
          <span className={`block mt-1 leading-snug ${m.read ? "" : "font-semibold"}`}>{m.title}</span>
          {!open && <span className="block text-sm text-muted truncate">{m.body}</span>}
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 pl-9 grid gap-3">
          <p className="text-sm">{m.body}</p>
          {players.length > 0 && players.length <= 8 && (
            <p className="text-sm flex flex-wrap gap-x-3 gap-y-1">
              {players.map((p) => <PlayerLink key={p.id} player={p} />)}
            </p>
          )}
          {m.link && (
            <div>
              <Link to={m.link.to} className="btn btn-primary">{m.link.label}</Link>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function InjuryList({ world }: { world: GameWorld }) {
  const today = world.meta.date;
  const out = Object.values(world.players)
    .filter((p) => p.clubId === world.meta.userClubId && p.injury)
    .sort((a, b) => (a.injury!.until < b.injury!.until ? 1 : -1));
  return (
    <Panel title="Out injured" action={<Link to="/injuries" className="link-accent text-sm">Injury report</Link>}>
      {out.length === 0 ? (
        <p className="text-pos text-sm">Nobody is injured.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {out.map((p) => (
            <li key={p.id} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">
                <PlayerLink player={p} />
                <span className="block text-xs text-muted truncate">{p.injury!.description}</span>
              </span>
              <span className="text-right shrink-0">
                <span className="num block">{formatDay(p.injury!.until)}</span>
                <span className="text-xs text-muted">{howLong(Math.max(1, daysBetween(today, p.injury!.until)))}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ContractList({ world }: { world: GameWorld }) {
  const endYear = Number(world.meta.season.slice(0, 4)) + 1;
  const ending = Object.values(world.players)
    .filter((p) => p.clubId === world.meta.userClubId && !p.loanFrom && p.contract.expires <= endYear);
  if (ending.length === 0) return null;
  return (
    <Panel title="Contracts ending in June">
      <ul className="space-y-1 text-sm">
        {ending.map((p) => (
          <li key={p.id}><PlayerLink player={p} /></li>
        ))}
      </ul>
    </Panel>
  );
}
