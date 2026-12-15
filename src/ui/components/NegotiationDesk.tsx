/**
 * Transfers › Negotiations, laid out like a mail app: every conversation listed on the left (bids
 * for your players, your transfer, loan and contract talks, your loan requests), the one you pick
 * open on the right with its offers, replies and next step. On a phone the list and the
 * conversation take turns, with Back. The pick is in the address (?tab=talks&talk=...).
 */
import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { formatDate, formatDay } from "../../engine/calendar";
import { tension, type Negotiation } from "../../engine/transfers/negotiation";
import type { TransferOffer } from "../../engine/transfers/market";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import { ClubBadge, PlayerLink } from "./bits";
import { BidTalks, CounterForm, FeeStage, GradeChip, LoanStage, Notice, TensionMeter, TermsStage, Timeline } from "./Talks";

const STAGE: Record<Negotiation["stage"], string> = { fee: "Agreeing a fee", terms: "Agreeing terms", done: "Signed", off: "Ended" };
const LOAN_STAGE: Record<Negotiation["stage"], string> = { fee: "Agreeing a loan", terms: "Agreeing a loan", done: "On loan", off: "Ended" };
const OUTCOME: Record<TransferOffer["status"], string> = {
  pending: "Waiting for their answer", accepted: "Accepted", countered: "Countered", rejected: "Rejected",
  refused: "Player said no", expired: "Expired", completed: "Completed", withdrawn: "Withdrawn",
};

type Item =
  | { key: string; kind: "bid"; offer: TransferOffer }
  | { key: string; kind: "talk"; neg: Negotiation }
  | { key: string; kind: "loanAsk"; offer: TransferOffer };

const live = (n: Negotiation) => n.stage === "fee" || n.stage === "terms";

export function NegotiationDesk() {
  const world = useWorld();
  const me = world.meta.userClubId;
  const [params, setParams] = useSearchParams();
  const bids: Item[] = (world.offers ?? []).filter((o) => o.status === "pending" && o.sellerId === me).map((o) => ({ key: `bid-${o.id}`, kind: "bid", offer: o }));
  const talks = [...(world.negotiations ?? [])].filter((n) => n.buyerId === me).reverse().slice(0, 20);
  const open: Item[] = talks.filter(live).map((n) => ({ key: `talk-${n.id}`, kind: "talk", neg: n }));
  const closed: Item[] = talks.filter((n) => !live(n)).map((n) => ({ key: `talk-${n.id}`, kind: "talk", neg: n }));
  const asks: Item[] = [...(world.offers ?? [])].filter((o) => o.buyerId === me && o.loan).reverse().slice(0, 15).map((o) => ({ key: `ask-${o.id}`, kind: "loanAsk", offer: o }));
  const groups: [string, Item[]][] = [["Bids for your players", bids], ["Talks under way", open], ["Your loan requests", asks], ["Finished talks", closed]];
  const all = groups.flatMap(([, g]) => g);

  const asked = params.get("talk");
  const picked = all.find((i) => i.key === asked) ?? all[0];
  const choose = (key: string | null) => {
    const next = new URLSearchParams(params);
    if (key) next.set("talk", key); else next.delete("talk");
    setParams(next, { replace: true });
  };

  if (!all.length) {
    return (
      <div className="py-16 text-center">
        <p className="font-display text-2xl">No negotiations yet</p>
        <p className="mt-1 text-sm text-muted">Shortlist a player, then Buy or Loan. Bids for your players land here too.</p>
        {world.notice && <p className="mt-3 text-sm text-muted">{world.notice.text}</p>}
      </div>
    );
  }

  return (
    <div className="grid overflow-hidden rounded-[3px] border border-line lg:min-h-[32rem] lg:grid-cols-[22rem_1fr]">
      <nav aria-label="Negotiations" className={`border-line bg-card lg:block lg:border-r ${asked ? "hidden" : ""}`}>
        {groups.map(([title, items]) => items.length > 0 && (
          <section key={title}>
            <h2 className="border-b border-line px-4 pb-1.5 pt-3 font-display text-base text-muted">{title}</h2>
            <ul>
              {items.map((it) => (
                <li key={it.key}>
                  <button
                    type="button"
                    onClick={() => choose(it.key)}
                    aria-current={picked?.key === it.key ? "true" : undefined}
                    className={`flex w-full items-center gap-3 border-b border-line px-4 py-2.5 text-left transition-colors hover:bg-card-hover ${picked?.key === it.key ? "bg-raised shadow-[inset_3px_0_0_var(--color-accent)]" : ""}`}
                  >
                    <Row item={it} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <section aria-label="Conversation" className={`min-w-0 bg-bg lg:block ${asked ? "" : "hidden"}`}>
        <button type="button" className="flex items-center gap-1 px-4 pt-3 text-sm text-muted hover:text-text lg:hidden" onClick={() => choose(null)}>‹ All negotiations</button>
        {picked && <Pane item={picked} />}
      </section>
    </div>
  );
}

/** One line in the list: who, about whom, where it stands. */
function Row({ item }: { item: Item }) {
  const world = useWorld();
  if (item.kind === "bid") {
    const o = item.offer;
    const p = world.players[o.playerId];
    return (
      <>
        <ClubBadge club={world.clubs[o.buyerId]} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{p.name}</span>
          <span className="block truncate text-xs text-muted">{world.clubs[o.buyerId].shortName} · {o.loan ? "loan" : money(o.fee)}</span>
        </span>
        <span className="shrink-0 rounded-sm bg-neg px-1.5 py-0.5 text-[11px] font-bold text-white">Your answer</span>
      </>
    );
  }
  if (item.kind === "loanAsk") {
    const o = item.offer;
    const p = world.players[o.playerId];
    const club = p.clubId ? world.clubs[p.clubId] : null;
    return (
      <>
        {club ? <ClubBadge club={club} size={30} /> : <span className="h-[30px] w-[30px]" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{p.name}</span>
          <span className="block truncate text-xs text-muted">Loan request · {Math.round((o.loan?.wageShare ?? 0) * 100)}% of wages</span>
        </span>
        <span className={`shrink-0 text-xs font-semibold ${o.status === "completed" ? "text-pos" : o.status === "countered" ? "text-warn" : "text-muted"}`}>{OUTCOME[o.status]}</span>
      </>
    );
  }
  const n = item.neg;
  const p = world.players[n.playerId];
  const other = n.kind === "renewal" ? world.clubs[n.buyerId] : n.sellerId ? world.clubs[n.sellerId] : null;
  const stage = (n.kind === "loan" ? LOAN_STAGE : STAGE)[n.stage];
  return (
    <>
      {other ? <ClubBadge club={other} size={30} /> : <span className="h-[30px] w-[30px]" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{p.name}</span>
        <span className="block truncate text-xs text-muted">{n.kind === "renewal" ? "New contract" : n.kind === "loan" ? "Loan" : n.kind === "free" ? "Free agent" : "Transfer"} · {stage}</span>
      </span>
      {live(n) ? (
        <span className="shrink-0 rounded-sm bg-accent px-1.5 py-0.5 text-[11px] font-bold text-on-accent">Your move</span>
      ) : n.grade ? <GradeChip grade={n.grade} /> : <span className={`shrink-0 text-xs ${n.stage === "done" ? "text-pos" : "text-muted"}`}>{stage}</span>}
    </>
  );
}

/** The top of the open conversation: the player, the other side, and where it stands. */
function Head({ player: p, club, line, badge }: { player: Player; club: { colors: { primary: string; secondary: string }; badgeUrl: string | null; abbrev: string; name: string } | null; line: ReactNode; badge?: ReactNode }) {
  return (
    <header className="flex items-center gap-3 border-b border-line px-5 py-4">
      {club && <ClubBadge club={club} size={44} />}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-2xl leading-tight"><PlayerLink player={p} /></h2>
        <p className="text-sm text-muted">{line}</p>
      </div>
      {badge}
    </header>
  );
}

function Pane({ item }: { item: Item }) {
  const world = useWorld();
  const { run, busy } = useGame();

  if (item.kind === "bid") {
    const o = item.offer;
    const p = world.players[o.playerId];
    const buyer = world.clubs[o.buyerId];
    return (
      <div>
        <Head player={p} club={buyer} line={<>{buyer.name} · expires {o.expires ? formatDate(o.expires) : "soon"}</>} />
        <div className="space-y-4 px-5 py-4">
          <p className="text-lg">
            {o.loan
              ? <>{buyer.name} want him on loan, paying <span className="num font-bold">{Math.round(o.loan.wageShare * 100)}%</span> of his wages.</>
              : <>{buyer.name} offer <span className="num text-2xl font-bold">{money(o.fee)}</span> <span className="text-sm text-muted">(his value {money(p.value)})</span></>}
          </p>
          {o.reason && <p className="text-sm text-muted">{o.reason}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn btn-primary text-sm" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: true })}>Accept</button>
            <button className="btn text-sm" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: false })}>Reject</button>
            {!o.loan && <CounterForm offerId={o.id} />}
          </div>
          {!o.loan && <BidTalks offer={o} />}
          {world.notice?.playerId === p.id && <p className={`text-sm font-semibold ${world.notice.ok ? "text-pos" : "text-neg"}`}>{world.notice.text}</p>}
        </div>
      </div>
    );
  }

  if (item.kind === "loanAsk") {
    const o = item.offer;
    const p = world.players[o.playerId];
    const club = p.clubId ? world.clubs[p.clubId] : null;
    return (
      <div>
        <Head player={p} club={club} line={<>Loan request · {formatDay(o.date)}</>} />
        <div className="space-y-3 px-5 py-4">
          <p className="text-lg">You offered to pay <span className="num font-bold">{Math.round((o.loan?.wageShare ?? 0) * 100)}%</span> of his wages.</p>
          <p className={`font-display text-2xl font-bold ${o.status === "completed" ? "text-pos" : o.status === "countered" ? "text-warn" : ""}`}>{OUTCOME[o.status]}</p>
          {o.reason && o.status !== "completed" && <p className="text-sm text-muted">{o.reason}</p>}
          <Link to={`/transfers/loan/${p.id}`} className="btn text-sm">Open loan talks</Link>
        </div>
      </div>
    );
  }

  const n = item.neg;
  const p = world.players[n.playerId];
  const loan = n.kind === "loan";
  const other = n.kind === "renewal" ? world.clubs[n.buyerId] : n.sellerId ? world.clubs[n.sellerId] : null;
  const stage = (loan ? LOAN_STAGE : STAGE)[n.stage];
  const full = n.kind === "renewal" ? `/player/${p.id}` : `/transfers/${loan ? "loan" : "buy"}/${p.id}`;
  const latest = n.stage === "fee" ? (n.loan ? `They want ${Math.round(n.loan.shareAsk * 100)}% of his wages` : `Their price ${money(n.ask)}`) : n.stage === "terms" && n.wageAsk ? `His agent wants ${wage(n.wageAsk)}` : null;
  return (
    <div>
      <Head
        player={p}
        club={other}
        line={<>{n.kind === "renewal" ? "New contract" : loan ? "Loan" : n.kind === "free" ? "Free agent" : `Talks with ${other?.name ?? "his club"}`} · {stage}{latest ? ` · ${latest}` : ""}</>}
        badge={n.grade ? <GradeChip grade={n.grade} /> : undefined}
      />
      <div className="px-5 pb-4 pt-4 [&>ol:first-child]:mt-0 [&>ol:first-child]:border-t-0">
        <Timeline neg={n} limit={30} />
        <h3 className="mb-3 mt-6 border-t border-line pt-4 font-display text-xl">{live(n) ? "Your next step" : "Where it ended"}</h3>
        {live(n) ? (
          <>
            {n.rival && (
              <p className="mb-3 border-l-4 border-neg bg-neg/10 px-3 py-2 text-sm">
                <span className="font-semibold">{world.clubs[n.rival.clubId].shortName}</span> are also in for him. Close the deal by {n.rival.until}.
              </p>
            )}
            <TensionMeter x={tension(n)} />
            <div className="max-w-xl">
              {loan ? <LoanStage player={p} neg={n} /> : n.stage === "fee" ? <FeeStage player={p} neg={n} /> : <TermsStage neg={n} />}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn text-xs" disabled={busy} onClick={() => run({ type: "walkAway", negId: n.id })}>Walk away</button>
              <Link to={full} className="btn text-xs">{n.kind === "renewal" ? "His page" : "Full deal screen"}</Link>
            </div>
            <Notice playerId={p.id} loan={loan} />
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className={`font-display text-2xl font-bold ${n.stage === "done" ? "text-pos" : "text-muted"}`}>{stage}</p>
            <Link to={full} className="btn text-xs">{n.kind === "renewal" ? "His page" : "Full deal screen"}</Link>
          </div>
        )}
      </div>
    </div>
  );
}
