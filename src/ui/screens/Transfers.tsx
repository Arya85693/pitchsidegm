/**
 * Transfers: the chief scout's recommendations, bids for your players, your own recent bids,
 * who is available, and every deal done around Europe.
 */
import { feeAdvice, type FeeAdvice } from "../../engine/transfers/advice";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatDate, formatDay } from "../../engine/calendar";
import { overall } from "../../engine/ratings";
import { negotiationTerms, windowStatus } from "../../engine/transfers/market";
import { recommendSignings, type Need } from "../../engine/transfers/recommend";
import type { PositionGroup } from "../../engine/types";
import { POSITION_GROUP } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, PageTitle, Panel, PlayerLink, PosTag, Rating, StatusTag, FitChip } from "../components/bits";
import { money, wage } from "../lib/format";
import { BidTalks, CounterForm, GradeChip, TalksList } from "../components/Talks";
import { age } from "../lib/select";

type Tab = "scout" | "inbox" | "market" | "deals";

const STATUS_TEXT: Record<string, string> = {
  pending: "Waiting for you",
  accepted: "Accepted",
  countered: "Countered",
  rejected: "Rejected",
  refused: "Player said no",
  expired: "Expired",
  completed: "Completed",
  withdrawn: "Withdrawn",
};

export function TransfersScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.meta.userClubId;
  const pending = (world.offers ?? []).filter((o) => o.status === "pending" && o.sellerId === me);
  const [tab, setTab] = useState<Tab>(pending.length ? "inbox" : "scout");
  const window = windowStatus(world.meta.date);
  const myBids = [...(world.offers ?? [])].filter((o) => o.buyerId === me && o.loan).reverse().slice(0, 15);
  const club = world.clubs[me];

  return (
    <div>
      <PageTitle
        kicker={window.label}
        title="Transfers"
        right={<span className="text-sm text-muted">Budget <span className="num text-text font-semibold">{money(club.finances.transferBudget)}</span></span>}
      />
      <div className="flex gap-2 mb-4">
        <button className={`btn text-sm ${tab === "scout" ? "btn-primary" : ""}`} onClick={() => setTab("scout")}>Recommended</button>
        <button className={`btn text-sm ${tab === "inbox" ? "btn-primary" : ""}`} onClick={() => setTab("inbox")}>
          Offers {pending.length > 0 && <span className="ml-1 rounded-full bg-bg px-1.5 text-text num">{pending.length}</span>}
        </button>
        <button className={`btn text-sm ${tab === "market" ? "btn-primary" : ""}`} onClick={() => setTab("market")}>Available</button>
        <button className={`btn text-sm ${tab === "deals" ? "btn-primary" : ""}`} onClick={() => setTab("deals")}>Done deals</button>
      </div>

      {tab === "inbox" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Bids for your players">
            {pending.length === 0 ? (
              <p className="text-sm text-muted">No offers right now.</p>
            ) : (
              <ul className="space-y-3">
                {pending.map((o) => {
                  const p = world.players[o.playerId];
                  const buyer = world.clubs[o.buyerId];
                  return (
                    <li key={o.id} className="rounded-md border border-line p-3">
                      <div className="flex items-center gap-3">
                        <ClubBadge club={buyer} size={28} />
                        <div className="min-w-0 flex-1 text-sm">
                          {o.loan ? (
                            <p><span className="font-semibold">{buyer.name}</span> want <PlayerLink player={p} /> on loan, paying <span className="num font-semibold">{Math.round(o.loan.wageShare * 100)}%</span> of his wages</p>
                          ) : (
                            <p><span className="font-semibold">{buyer.name}</span> offer <span className="num font-semibold">{money(o.fee)}</span> for <PlayerLink player={p} /></p>
                          )}
                          <p className="text-xs text-muted">Value {money(p.value)} · expires {o.expires ? formatDate(o.expires) : "soon"}</p>
                        </div>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button className="btn btn-primary text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: true })}>Accept</button>
                        <button className="btn text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: false })}>Reject</button>
                        {!o.loan && <CounterForm offerId={o.id} />}
                      </div>
                      {o.reason && <p className="mt-1 text-xs text-muted">{o.reason}</p>}
                      {!o.loan && <BidTalks offer={o} />}
                    </li>
                  );
                })}
              </ul>
            )}
            {world.notice && pending.length === 0 && <p className="mt-3 text-sm text-muted">{world.notice.text}</p>}
          </Panel>
          <Panel title="Your talks">
            <TalksList />
          </Panel>
          <Panel title="Your loan requests">
            {myBids.length === 0 ? (
              <p className="text-sm text-muted">Ask about a loan on a player's page.</p>
            ) : (
              <table className="table-broadcast text-sm">
                <thead><tr><th>Player</th><th className="text-right">Fee</th><th>Outcome</th></tr></thead>
                <tbody>
                  {myBids.map((o) => (
                    <tr key={o.id}>
                      <td><PlayerLink player={world.players[o.playerId]} /></td>
                      <td className="num text-right">{o.loan ? `Loan (${Math.round(o.loan.wageShare * 100)}%)` : money(o.fee)}</td>
                      <td className="text-xs">
                        <span className={o.status === "completed" ? "text-pos" : o.status === "countered" ? "text-warn" : "text-muted"}>{STATUS_TEXT[o.status]}</span>
                        {o.reason && o.status !== "completed" ? <span className="block text-muted">{o.reason}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>
          <Loans />
        </div>
      )}

      {tab === "scout" && <Recommended />}
      {tab === "market" && <Available />}
      {tab === "deals" && <Deals />}
    </div>
  );
}

function payRange(a: FeeAdvice | null | undefined): string {
  if (!a) return "–";
  if (a.low === a.high) return a.clause === a.low ? `Clause ${money(a.low)} + wages` : money(a.low);
  return `${money(a.low)}–${money(a.high)}`;
}

function TargetTable({ rows }: { rows: Need["targets"] }) {
  const world = useWorld();
  const pay = useMemo(() => new Map(rows.map((x) => [x.playerId, feeAdvice(world, world.players[x.playerId])])), [world, rows]);
  return (
    <div className="overflow-x-auto">
      <table className="table-broadcast text-sm min-w-[720px]">
        <thead><tr><th>Player</th><th>Pos</th><th className="text-right">Age</th><th className="text-right">Rating</th><th title="How well he suits your tactics (the scout's estimate)">Fit</th><th>Club</th><th className="text-right">Asking</th><th className="text-right" title="The scout's range: where the fee is likely to settle">Pay</th><th className="text-right">Wants</th><th>Why</th></tr></thead>
        <tbody>
          {rows.map((x) => {
            const p = world.players[x.playerId];
            const club = p.clubId ? world.clubs[p.clubId] : null;
            return (
              <tr key={x.playerId}>
                <td><PlayerLink player={p} /></td>
                <td><PosTag pos={p.positions[0]} /></td>
                <td className="num text-right">{x.age}</td>
                <td className="text-right"><Rating value={x.rating} /></td>
                <td>{world.managers ? <FitChip fit={x.fit} /> : null}</td>
                <td>{club ? <span className="flex items-center gap-2"><ClubBadge club={club} size={18} /><Link to={`/club/${club.id}`} className="hover:text-accent">{club.shortName}</Link></span> : <span className="text-muted">Free agent</span>}</td>
                <td className="num text-right">{club ? money(x.asking) : "Free"}</td>
                <td className="num text-right whitespace-nowrap" title={pay.get(x.playerId)?.text}>{payRange(pay.get(x.playerId))}</td>
                <td className="num text-right">{wage(x.wage)}</td>
                <td className="text-xs text-muted">{x.why}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const urgencyDot = (u: Need["urgency"]) => (u === 3 ? "bg-neg" : u === 2 ? "bg-accent" : "bg-dim");

/** The chief scout's needs for your squad, each with players you can afford. */
function Recommended() {
  const world = useWorld();
  const rec = useMemo(() => recommendSignings(world), [world]);
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">
        Your chief scout reads the squad against your formation (depth, the weakest starters, form, age and contracts) and how
        the team is playing, then lists players who would help and whom you can afford: transfer budget{" "}
        <span className="num text-text font-semibold">{money(rec.budget.fee)}</span>, room for{" "}
        <span className="num text-text font-semibold">{wage(rec.budget.wageRoom)}</span> more in wages.
        {!rec.window.open && " The window is shut: plan now and bid when it opens (1 January or 1 June). Free agents can be signed at any time."}
      </p>
      {rec.backing.length > 0 && (
        <ul className="space-y-0.5 text-sm text-pos">{rec.backing.map((b) => <li key={b}>{b}</li>)}</ul>
      )}
      {rec.needs.length === 0 && <Panel title="No needs"><p className="text-sm text-muted">The squad is well covered everywhere. Nothing stands out.</p></Panel>}
      {rec.needs.map((n) => (
        <Panel key={n.unit} title={<span className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${urgencyDot(n.urgency)}`} />{n.title}</span>}>
          <ul className="mb-3 space-y-0.5 text-sm text-muted">
            {n.reasons.map((r) => <li key={r}>· {r}</li>)}
          </ul>
          {n.backing && <p className="mb-3 text-sm text-pos">{n.backing}</p>}
          {n.targets.length > 0 && <TargetTable rows={n.targets} />}
          {n.targets.length === 0 && n.stretch.length === 0 && n.later.length === 0 && (
            <p className="text-sm">Nobody suitable is available right now. Look again in the next window, or to the academy.</p>
          )}
          {n.stretch.length > 0 && (
            <>
              <p className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{n.targets.length ? "Worth stretching for" : "Targets just out of reach"}</p>
              <TargetTable rows={n.stretch} />
            </>
          )}
          {n.later.length > 0 && (
            <>
              <p className="mt-3 mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Not for sale now, but watch</p>
              <TargetTable rows={n.later} />
            </>
          )}
        </Panel>
      ))}
    </div>
  );
}

/** Players you have lent out and players you have borrowed. */
function Loans() {
  const world = useWorld();
  const me = world.meta.userClubId;
  const out = Object.values(world.players).filter((p) => p.loanFrom === me);
  const inn = Object.values(world.players).filter((p) => p.clubId === me && p.loanFrom);
  if (out.length + inn.length === 0) return null;
  const row = (p: (typeof out)[number], clubId: string) => (
    <tr key={p.id}>
      <td><PlayerLink player={p} /></td>
      <td><span className="flex items-center gap-2"><ClubBadge club={world.clubs[clubId]} size={18} />{world.clubs[clubId].shortName}</span></td>
      <td className="num text-right">{Math.round((p.loan?.wageShare ?? 1) * 100)}%</td>
      <td className="num text-right text-muted">{p.loan ? formatDay(p.loan.until) : "–"}</td>
    </tr>
  );
  return (
    <Panel title="Loans" className="lg:col-span-2">
      <table className="table-broadcast text-sm">
        <thead><tr><th>Player</th><th>Club</th><th className="text-right">Borrower pays</th><th className="text-right">Returns</th></tr></thead>
        <tbody>
          {out.length > 0 && <tr><td colSpan={4} className="label pt-2">Out on loan</td></tr>}
          {out.map((p) => row(p, p.clubId!))}
          {inn.length > 0 && <tr><td colSpan={4} className="label pt-2">On loan with you</td></tr>}
          {inn.map((p) => row(p, p.loanFrom!))}
        </tbody>
      </table>
    </Panel>
  );
}

type Kind = "all" | "listed" | "loanListed" | "wants" | "free";

function matchesKind(p: { clubId: string | null; transferStatus: string }, kind: Kind): boolean {
  if (kind === "free") return !p.clubId;
  if (kind === "all") return !p.clubId || p.transferStatus !== "none";
  if (!p.clubId) return false;
  if (kind === "wants") return p.transferStatus === "requested" || p.transferStatus === "unsettled";
  return p.transferStatus === kind;
}

function Available() {
  const world = useWorld();
  const me = world.meta.userClubId;
  const [kind, setKind] = useState<Kind>("all");
  const [group, setGroup] = useState<PositionGroup | "">("");
  const rows = useMemo(() => {
    return Object.values(world.players)
      .filter((p) => !p.retired && p.clubId !== me && !p.loanFrom)
      .filter((p) => matchesKind(p, kind))
      .filter((p) => !group || POSITION_GROUP[p.positions[0]] === group)
      .map((p) => ({ p, ovr: overall(p) }))
      .sort((a, b) => b.ovr - a.ovr)
      .slice(0, 60);
  }, [world, kind, group, me]);
  return (
    <Panel
      title="Available players"
      action={
        <div className="flex flex-wrap justify-end gap-2 text-sm">
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="max-w-[11rem] sm:max-w-none rounded-md bg-raised border border-line-strong px-2 py-1">
            <option value="all">Everyone available</option>
            <option value="listed">Transfer listed</option>
            <option value="loanListed">Loan listed</option>
            <option value="wants">Wants out</option>
            <option value="free">Free agents</option>
          </select>
          <select value={group} onChange={(e) => setGroup(e.target.value as PositionGroup | "")} className="rounded-md bg-raised border border-line-strong px-2 py-1">
            <option value="">All positions</option>
            <option value="GK">Goalkeepers</option>
            <option value="DEF">Defenders</option>
            <option value="MID">Midfielders</option>
            <option value="ATT">Attackers</option>
          </select>
        </div>
      }
    >
      {rows.length === 0 ? (
        <Empty>Nobody fits right now.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-broadcast text-sm min-w-[760px]">
            <thead>
              <tr><th>Player</th><th>Pos</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Pot</th><th>Club</th><th>Status</th><th className="text-right">Asking</th><th className="text-right">Wants</th></tr>
            </thead>
            <tbody>
              {rows.map(({ p, ovr }) => {
                const t = negotiationTerms(world, p.id, me);
                const club = p.clubId ? world.clubs[p.clubId] : null;
                return (
                  <tr key={p.id}>
                    <td><PlayerLink player={p} /></td>
                    <td><PosTag pos={p.positions[0]} /></td>
                    <td className="num text-right">{age(world, p)}</td>
                    <td className="text-right"><Rating value={ovr} /></td>
                    <td className="num text-right text-muted">{p.potential}</td>
                    <td>{club ? <Link to={`/club/${club.id}`} className="hover:text-accent">{club.shortName}</Link> : <span className="text-muted">Free agent</span>}</td>
                    <td>{!club ? <span className="text-xs text-muted">Free agent</span> : <StatusTag player={p} />}</td>
                    <td className="num text-right">{club ? money(t.asking) : "–"}</td>
                    <td className="num text-right">{wage(t.wage)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function Deals() {
  const world = useWorld();
  const me = world.meta.userClubId;
  const myLeague = world.clubs[me].leagueId;
  const [scope, setScope] = useState<"league" | "all" | "mine">("league");
  const deals = useMemo(
    () =>
      [...(world.transfers ?? [])]
        .filter((t) => t.kind !== "release" && (t.toClubId || t.kind === "abroad"))
        .filter((t) =>
          scope === "mine"
            ? t.toClubId === me || t.fromClubId === me
            : scope === "league"
              ? world.clubs[t.toClubId!]?.leagueId === myLeague || (t.fromClubId && world.clubs[t.fromClubId]?.leagueId === myLeague)
              : true,
        )
        .reverse()
        .slice(0, 80),
    [world, scope, me, myLeague],
  );
  return (
    <Panel
      title="Done deals"
      action={
        <select value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm">
          <option value="league">Your league</option>
          <option value="all">All five leagues</option>
          <option value="mine">Your club</option>
        </select>
      }
    >
      {deals.length === 0 ? (
        <Empty>No deals yet. The summer window opens on 1 June, the winter window on 1 January.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="table-broadcast text-sm min-w-[720px]">
            <thead><tr><th>Date</th><th>Player</th><th>From</th><th>To</th><th className="text-right">Fee</th><th className="text-center" title="How good value the fee was against similar players">Grade</th></tr></thead>
            <tbody>
              {deals.map((t, i) => {
                const p = world.players[t.playerId];
                const from = t.fromClubId ? world.clubs[t.fromClubId] : null;
                const to = t.toClubId ? world.clubs[t.toClubId] : null;
                return (
                  <tr key={`${t.playerId}-${t.date}-${i}`}>
                    <td className="num text-muted">{formatDate(t.date)}</td>
                    <td><PlayerLink player={p} /> <span className="text-muted text-xs">{p.positions[0]} · {overall(p)}</span></td>
                    <td>{from ? <span className="flex items-center gap-2"><ClubBadge club={from} size={18} />{from.shortName}</span> : <span className="text-muted">{t.kind === "abroad" ? "Abroad" : "Free agent"}</span>}</td>
                    <td>{to ? <span className="flex items-center gap-2"><ClubBadge club={to} size={18} />{to.shortName}</span> : <span className="text-muted">Abroad</span>}</td>
                    <td className="num text-right">{t.kind === "loan" ? <span className="text-muted">Loan</span> : t.fee > 0 ? money(t.fee) : "Free"}</td>
                    <td className="text-center">{t.grade && t.fee > 0 ? <GradeChip grade={t.grade} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
