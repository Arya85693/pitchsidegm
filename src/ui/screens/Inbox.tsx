/**
 * The manager's inbox (engine/inbox.ts), newest first, laid out like a mail program: the
 * messages on the left, the one you pick open on the right (full screen on a phone, with Back).
 * Opening a message marks it read. Only messages: injuries and contracts have their own pages.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import type { InboxKind, InboxMessage } from "../../engine/inbox";
import type { GameWorld } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { KIND_COLOUR } from "../components/HomeBits";
import { KIND_LABEL } from "../lib/inbox";
import { Tip } from "../components/Tip";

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
  const waiting = inbox.filter((m) => m.offerId && world.offers?.find((o) => o.id === m.offerId)?.status === "pending").length;

  const shown = useMemo(() => {
    const f = FILTERS.find((x) => x.id === filter)!;
    if (filter === "unread") return inbox.filter((m) => !m.read);
    return f.kinds ? inbox.filter((m) => f.kinds!.includes(m.kind)) : inbox;
  }, [inbox, filter]);
  const opened = openId ? inbox.find((m) => m.id === openId) ?? null : null;

  const open = (m: InboxMessage) => {
    setOpenId(m.id);
    if (!m.read) void run({ type: "readInbox", ids: [m.id] });
  };

  return (
    <>
      <Tip id="inbox">Messages from the board, your staff and other clubs. Bids and talks open from the message.</Tip>
      <div className={`mb-4 flex flex-wrap items-end justify-between gap-3 ${opened ? "max-lg:hidden" : ""}`}>
        <div>
          <h1 className="text-4xl leading-none">Inbox</h1>
          <p className="mt-1 text-sm text-muted">
            <span className="num font-semibold text-text">{unread}</span> unread of {inbox.length}
            {waiting > 0 && <>, <span className="num font-semibold text-accent">{waiting}</span> waiting for your answer</>}
          </p>
        </div>
        <div className="flex gap-2">
          {(world.reviews?.length ?? 0) > 0 && <Link to="/review" className="btn">Season reviews</Link>}
          <button className="btn" disabled={unread === 0} onClick={() => run({ type: "readInbox", ids: "all" })}>Mark all read</button>
        </div>
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,2fr)_3fr]">
        <div data-tour="inbox-list" className={`grid min-w-0 gap-3 ${opened ? "max-lg:hidden" : ""}`}>
          <div role="tablist" aria-label="Messages" className="tabstrip">
            {FILTERS.map((f) => {
              const count = f.id === "unread" ? unread : f.kinds ? inbox.filter((m) => !m.read && f.kinds!.includes(m.kind)).length : 0;
              return (
                <button key={f.id} role="tab" type="button" aria-selected={filter === f.id} className="tab !px-3 !text-base" onClick={() => setFilter(f.id)}>
                  {f.label}
                  {count > 0 && <span className="num ml-1.5 text-accent">{count}</span>}
                </button>
              );
            })}
          </div>
          {shown.length === 0 ? (
            <p className="bg-card px-4 py-8 text-center text-muted">{inbox.length === 0 ? "Messages arrive as the season goes on." : "No messages here."}</p>
          ) : (
            <ul aria-label="Messages" className="grid gap-px bg-line lg:max-h-[calc(100vh-15rem)] lg:overflow-y-auto">
              {shown.map((m) => <Row key={m.id} world={world} m={m} selected={opened?.id === m.id} onOpen={() => open(m)} />)}
            </ul>
          )}
        </div>
        <div className={`lg:sticky lg:top-28 ${opened ? "" : "max-lg:hidden"}`}>
          {opened ? <Reader world={world} m={opened} onBack={() => setOpenId(null)} /> : (
            <div className="grid min-h-64 place-items-center bg-card px-6 py-16 text-center text-muted">Pick a message to read it here.</div>
          )}
        </div>
      </div>
    </>
  );
}

/** A message in the list: its kind in colour, the date, the title; unread ones bold. */
function Row({ world, m, selected, onOpen }: { world: GameWorld; m: InboxMessage; selected: boolean; onOpen: () => void }) {
  const colour = KIND_COLOUR[m.kind];
  const offer = m.offerId ? world.offers?.find((o) => o.id === m.offerId) : undefined;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={`flex w-full items-stretch text-left ${selected ? "bg-raised shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : "bg-card hover:bg-card-hover"}`}
      >
        <span className={`shrink-0 ${selected || !m.read ? "w-1.5" : "w-1"}`} style={{ background: selected ? "var(--color-accent)" : colour }} />
        <span className="min-w-0 flex-1 px-3 py-2.5">
          <span className="flex items-center gap-2 text-xs">
            <span className="font-bold" style={{ color: colour }}>{KIND_LABEL[m.kind].text}</span>
            {offer?.status === "pending" && <span className="font-semibold text-accent">Needs an answer</span>}
            <span className="num ml-auto shrink-0 text-muted">{formatDate(m.date)}</span>
          </span>
          <span className={`mt-0.5 block truncate leading-snug ${m.read ? "text-muted" : "font-semibold text-text"}`}>{m.title}</span>
          <span className="block truncate text-sm text-dim">{m.body}</span>
        </span>
      </button>
    </li>
  );
}

/** The open message: what it is, when, the whole text, the players it names and what to do. */
function Reader({ world, m, onBack }: { world: GameWorld; m: InboxMessage; onBack: () => void }) {
  const colour = KIND_COLOUR[m.kind];
  const offer = m.offerId ? world.offers?.find((o) => o.id === m.offerId) : undefined;
  const players = m.playerIds.map((id) => world.players[id]).filter(Boolean);
  return (
    <article aria-label={m.title} className="bg-card" style={{ borderTop: `4px solid ${colour}` }}>
      <div className="px-5 pt-4 lg:hidden">
        <button type="button" className="btn text-sm" onClick={onBack}>‹ Back</button>
      </div>
      <header className="border-b border-line px-5 py-4 sm:px-7 sm:py-5">
        <p className="flex flex-wrap items-center gap-x-3 text-sm">
          <span className="font-bold" style={{ color: colour }}>{KIND_LABEL[m.kind].text}</span>
          <span className="num text-muted">{formatDate(m.date)}</span>
          {offer && <span className={`font-semibold ${offer.status === "pending" ? "text-accent" : "text-muted"}`}>{OFFER_STATUS[offer.status]}</span>}
        </p>
        <h2 className="mt-2 text-3xl leading-tight">{m.title}</h2>
      </header>
      <div className="grid gap-5 px-5 py-5 sm:px-7">
        <p className="max-w-prose whitespace-pre-line leading-relaxed">{m.body}</p>
        {players.length > 0 && players.length <= 8 && (
          <p className="flex flex-wrap gap-2 text-sm">
            {players.map((p) => <Link key={p.id} to={`/player/${p.id}`} className="bg-raised px-2.5 py-1 font-semibold hover:text-accent">{p.name}</Link>)}
          </p>
        )}
        {m.link && <div><Link to={m.link.to} className="btn btn-primary">{m.link.label}</Link></div>}
      </div>
    </article>
  );
}
