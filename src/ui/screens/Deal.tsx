/**
 * Buying, borrowing or re-signing one player, each on a screen of its own
 * (/transfers/buy/:id, /transfers/loan/:id, /transfers/renew/:id), all in one layout:
 *
 *   top strip   who he is, the numbers that matter (their price or his wage, the scout's
 *               estimate) and how tense the talks are;
 *   middle      the talks as a conversation, full width like a chat, with the offer form as the
 *               reply box under it;
 *   side        your money, where he would stand in your squad, and the other ways in
 *               (below everything on a phone).
 *
 * The rules are the negotiation engine's (transfers/negotiation.ts): this screen only lays them out.
 */
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { daysBetween } from "../../engine/calendar";
import { weeklyWageBill } from "../../engine/finance";
import { ageOn } from "../../engine/ratings";
import { ADVICE_TUNING, feeAdvice, wageAdvice } from "../../engine/transfers/advice";
import { negotiationTerms, windowStatus } from "../../engine/transfers/market";
import {
  activeTalks, expectedWage, lastTalks, loanShareEstimate, scoutEstimate, tension, type Negotiation,
} from "../../engine/transfers/negotiation";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, Panel, PosTag, Rating, StatusTag } from "../components/bits";
import { Flag } from "../components/Flag";
import { ShortlistButton } from "../components/QuickView";
import { FeeStage, LoanOpening, LoanStage, Notice, Opening, TensionMeter, TermsStage } from "../components/Talks";
import { money, wage } from "../lib/format";
import { ovr } from "../lib/select";

export type DealKind = "buy" | "loan" | "renew";

export function DealScreen({ kind }: { kind: DealKind }) {
  const world = useWorld();
  const navigate = useNavigate();
  const { playerId } = useParams();
  const p = playerId ? world.players[playerId] : undefined;
  if (!p) return <Empty>Player not found.</Empty>;
  const me = world.meta.userClubId;
  const renew = kind === "renew";
  const loan = kind === "loan";
  const neg = activeTalks(world, p.id, loan);
  const last = lastTalks(world, p.id, loan);
  // A finished deal stays on show: a transfer or loan for good, a renewal for a month (then he
  // can be offered the next one).
  const signed = !neg && last?.stage === "done" && (renew ? last.kind === "renewal" && daysBetween(last.opened, world.meta.date) <= 30 : last.kind !== "renewal");
  if (renew && p.clubId !== me) return <Empty>{p.name} is not your player: only your own players can be offered a new contract.</Empty>;
  if (!renew && p.clubId === me && !signed) return <Empty>{p.name} is already your player. <Link to={`/transfers/renew/${p.id}`} className="underline">Offer him a new contract</Link>.</Empty>;
  const free = !renew && (!p.clubId || (neg?.kind ?? last?.kind) === "free");
  const win = windowStatus(world.meta.date, world.clubs[me]?.country);
  const steps = renew ? ["New terms", "Signed"] : loan ? ["Loan terms", "Agreed"] : free ? ["Personal terms", "Signed"] : ["Fee", "Personal terms", "Signed"];
  const at = signed ? steps.length - 1 : !neg ? -1 : renew || loan || free ? 0 : neg.stage === "fee" ? 0 : 1;
  const verb = renew ? "Re-sign" : loan ? "Loan" : free ? "Sign" : "Buy";

  return (
    <div>
      <nav className="mb-2 flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide text-muted">
        <button type="button" onClick={() => navigate(-1)} className="hover:text-text">‹ Back</button>
        <span aria-hidden>·</span>
        {renew ? <Link to="/contracts" className="hover:text-text">Contracts</Link> : <Link to="/transfers?tab=shortlist" className="hover:text-text">Shortlist</Link>}
        <span aria-hidden>·</span>
        <Link to="/transfers?tab=talks" className="hover:text-text">Negotiations</Link>
      </nav>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">{renew ? `Contract to ${p.contract.expires}` : win.label}</p>
          <h1 className="text-5xl leading-none">{verb} {p.name}</h1>
        </div>
        <Steps steps={steps} at={at} />
      </div>

      <Strip player={p} neg={neg} last={signed ? last : undefined} kind={kind} free={free} />

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        <Conversation player={p} neg={neg} last={last} kind={kind} signed={signed} />
        <aside className="grid content-start gap-4" aria-label="Deal details">
          <Budget player={p} neg={neg} kind={kind} signed={signed} />
          <Depth player={p} />
          <div className="flex flex-wrap gap-2">
            {!renew && <ShortlistButton player={p} />}
            <Link to={`/player/${p.id}`} className="btn text-sm">Full profile</Link>
            {!renew && !signed && p.clubId && <Link to={`/transfers/${loan ? "buy" : "loan"}/${p.id}`} className="btn text-sm">{loan ? "Buy instead" : "Loan instead"}</Link>}
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Where the deal is: each step, the current one lit. */
function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i === at ? "step" : undefined}>
          <span className={`grid h-7 w-7 place-items-center rounded-full border text-xs font-bold num ${
            i < at ? "border-pos bg-pos text-bg" : i === at ? "border-accent bg-accent text-on-accent" : "border-line-strong text-muted"}`}>
            {i < at ? "✓" : i + 1}
          </span>
          <span className={i === at ? "font-semibold" : "text-muted"}>{s}</span>
          {i < steps.length - 1 && <span className="mx-1 h-px w-6 bg-line-strong" aria-hidden />}
        </li>
      ))}
    </ol>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The top strip: who he is, the two or three numbers the talks turn on, and the tension. */
function Strip({ player: p, neg, last, kind, free }: { player: Player; neg?: Negotiation; last?: Negotiation; kind: DealKind; free: boolean }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const club = p.clubId ? world.clubs[p.clubId] : null;
  const figures: [string, ReactNode, string?][] = [];

  if (last) {
    // Done: what was agreed.
    if (last.agreed?.fee) figures.push(["Fee", money(last.agreed.fee)]);
    figures.push([kind === "loan" ? "His wage" : "Wage", wage(p.contract.wage)]);
    if (kind !== "loan") figures.push(["Contract to", String(p.contract.expires)]);
  } else if (kind === "renew") {
    const advice = wageAdvice(world, p);
    figures.push(["Current deal", `${wage(p.contract.wage)} to ${p.contract.expires}`]);
    if (neg?.wageAsk) figures.push(["His agent asks", wage(neg.wageAsk)]);
    if (advice && advice.verdict !== "wont-sign") figures.push(["Scout: offer", `${wage(advice.low)} – ${wage(advice.high)}`, "What the scout thinks it takes to keep him"]);
  } else if (kind === "loan") {
    if (neg?.loan) {
      const share = loanShareEstimate(world, neg);
      figures.push([`${world.clubs[neg.sellerId!]?.shortName ?? "They"} want`, `${pct(neg.loan.shareAsk)} of his wage`]);
      figures.push(["Scout's estimate", `${pct(share.low)} – ${pct(share.high)}`, "The lowest share of his wage they would accept, by the scout's read"]);
    }
    figures.push(["His wage", wage(p.contract.wage)]);
  } else if (neg?.stage === "terms" || free) {
    if (neg?.agreed) figures.push(["Fee agreed", money(neg.agreed.fee)]);
    const terms = negotiationTerms(world, p.id, me);
    figures.push(["His agent asks", wage(neg?.wageAsk ?? terms.wage)]);
    const settle = expectedWage(world, neg ?? { playerId: p.id, buyerId: me });
    figures.push(["Scout: he'll settle for", `${wage(settle * ADVICE_TUNING.wageRange[0])} – ${wage(settle * ADVICE_TUNING.wageRange[1])}`, "Agents usually settle a little under what they ask"]);
  } else {
    const terms = negotiationTerms(world, p.id, me);
    const advice = feeAdvice(world, p);
    const clause = p.contract.releaseClause;
    if (!neg && terms.blocked && clause) figures.push(["Release clause", money(clause), "Not for sale, but this buys him out of his contract"]);
    else figures.push([`${club?.shortName ?? "They"} want`, neg ? money(neg.ask) : terms.blocked ? "Not for sale" : money(terms.asking)]);
    if (neg) { const est = scoutEstimate(world, neg); figures.push(["Scout's estimate", `${money(est.low)} – ${money(est.high)}`, "What the scout thinks it would take"]); }
    else if (advice) figures.push(["Scout: pay", `${money(advice.low)} – ${money(advice.high)}`]);
    figures.push(["Wants to earn", wage(terms.wage)]);
  }

  return (
    <section className="deal-strip" aria-label="The deal at a glance">
      <div className="flex min-w-0 items-center gap-3">
        <Rating value={ovr(p)} size="lg" />
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-display text-xl font-bold leading-tight">
            <PosTag pos={p.positions[0]} /><span className="truncate">{p.name}</span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <Flag code={p.nationality} name={p.nationalityName} height={11} />
            <span>Age {ageOn(p.birthDate, world.meta.date)}</span>
            {club ? <span className="flex min-w-0 items-center gap-1.5"><ClubBadge club={club} size={16} /><span className="truncate">{club.shortName}</span></span> : <span>Free agent</span>}
            <span>Potential {p.potential}</span>
          </p>
          {(p.transferStatus !== "none" || p.loanFrom) && <div className="mt-1"><StatusTag player={p} withReason /></div>}
        </div>
      </div>
      <dl className="deal-figures">
        {figures.map(([label, value, title]) => (
          <div key={label} title={title}>
            <dt className="label">{label}</dt>
            <dd className="num mt-0.5 text-lg font-bold leading-tight">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="deal-tension">
        {neg ? <TensionMeter x={tension(neg)} /> : last ? <p className="text-sm font-semibold text-pos">Deal done.</p> : <p className="text-sm text-muted">No talks yet. Tension builds with every offer they turn down.</p>}
      </div>
    </section>
  );
}

/** The middle: the talks as a chat, newest at the bottom, and the reply box under them. */
function Conversation({ player: p, neg, last, kind, signed }: { player: Player; neg?: Negotiation; last?: Negotiation; kind: DealKind; signed: boolean }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const loan = kind === "loan";
  const renew = kind === "renew";
  const lines = (neg ?? last)?.log ?? [];
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [lines.length]);
  const title = signed ? (renew ? "Contract signed" : loan ? "Loan agreed" : "Done deal")
    : renew ? "Contract talks with his agent"
    : neg && !loan && neg.stage === "fee" ? `Talks with ${world.clubs[neg.sellerId!]?.name ?? "his club"}`
    : neg && !loan ? "Personal terms with his agent"
    : loan ? "Loan talks" : p.clubId ? "Make an approach" : "Talk to his agent";
  const who = { you: "You", club: "Club", player: "His agent", news: "News" } as const;

  return (
    <section className="deal-chat" aria-label={title}>
      <h2 className="deal-chat-title">{title}</h2>
      {neg?.rival && (
        <p className="mx-4 mt-3 rounded-md border border-neg px-3 py-2 text-sm">
          <span className="font-semibold">{world.clubs[neg.rival.clubId].shortName}</span> are also in for him. Close the deal by {neg.rival.until}.
        </p>
      )}
      <ol className="deal-log" aria-label="Conversation">
        {lines.length === 0 && (
          <li className="py-6 text-center text-sm text-muted">
            {renew ? "Nothing said yet. Open talks and his agent will say what he wants." : "Nothing said yet. Your first move opens the conversation."}
          </li>
        )}
        {lines.map((l, i) => (
          <li key={i} className={`flex ${l.who === "you" ? "justify-end" : l.who === "news" ? "justify-center" : "justify-start"}`}>
            {l.who === "news" ? (
              <span className="text-xs text-muted">{l.text}</span>
            ) : (
              <span className={`deal-bubble${l.who === "you" ? " is-you" : ""}`}>
                <span className="label block">{who[l.who]}</span>
                {l.text}
              </span>
            )}
          </li>
        ))}
        <li ref={end} aria-hidden />
      </ol>

      <div className="deal-reply">
        {signed ? (
          <>
            <p className="text-lg font-semibold text-pos">
              {renew ? `${p.name} signs on until ${p.contract.expires}.` : p.clubId === world.meta.userClubId ? (loan ? `${p.name} joins you on loan.` : `${p.name} is your player.`) : "Agreed: he joins when the window opens."}
            </p>
            <div className="mt-3 flex gap-2">
              <Link to={`/player/${p.id}`} className="btn btn-primary text-sm">His page</Link>
              <Link to={renew ? "/contracts" : "/transfers?tab=shortlist"} className="btn text-sm">{renew ? "Back to contracts" : "Back to the shortlist"}</Link>
            </div>
          </>
        ) : neg ? (
          <>
            {loan ? <LoanStage player={p} neg={neg} bare /> : neg.stage === "fee" ? <FeeStage player={p} neg={neg} bare /> : <TermsStage neg={neg} bare />}
            <button className="btn mt-2 w-full text-xs" disabled={busy} onClick={() => run({ type: "walkAway", negId: neg.id })}>Walk away</button>
          </>
        ) : loan ? <LoanOpening player={p} bare /> : <Opening player={p} bare />}
        {!signed && <Notice playerId={p.id} loan={loan} />}
      </div>
    </section>
  );
}

/** Your money before and after: the fee against the transfer budget, his wage against the room left. */
function Budget({ player: p, neg, kind, signed }: { player: Player; neg?: Negotiation; kind: DealKind; signed: boolean }) {
  const world = useWorld();
  const me = world.clubs[world.meta.userClubId];
  const loan = kind === "loan";
  const renew = kind === "renew";
  const terms = negotiationTerms(world, p.id, me.id);
  const fee = loan || renew || !p.clubId ? 0 : neg?.agreed?.fee ?? neg?.ask ?? (terms.blocked ? p.contract.releaseClause ?? 0 : terms.asking);
  // A renewal adds only the rise on what he earns now.
  const newWage = renew ? neg?.wageAsk ?? wageAdvice(world, p)?.high ?? p.contract.wage : 0;
  const weekly = loan ? p.contract.wage * (neg?.loan?.shareAsk ?? 1) : renew ? newWage - p.contract.wage : neg?.wageAsk ?? terms.wage;
  const room = me.finances.wageBudget - weeklyWageBill(world, me.id);
  if (signed) {
    return (
      <Panel title="Your money">
        <dl className="grid grid-cols-2 gap-y-2 text-sm">
          <dt className="text-muted">Transfer budget</dt><dd className="num text-right font-semibold">{money(me.finances.transferBudget)}</dd>
          <dt className="text-muted">Wage room</dt><dd className={`num text-right font-semibold ${room < 0 ? "text-neg" : ""}`}>{wage(room)}</dd>
        </dl>
      </Panel>
    );
  }
  const rows: [string, number, number, (n: number) => string][] = [];
  if (fee) rows.push(["Transfer budget", me.finances.transferBudget, me.finances.transferBudget - fee, money]);
  rows.push(["Wage room", room, room - weekly, wage]);
  return (
    <Panel title="Your money">
      <p className="mb-3 text-xs text-muted">
        {loan ? `If you pay ${neg?.loan ? pct(neg.loan.shareAsk) : "all"} of his ${wage(p.contract.wage)} wage.`
          : renew ? `If he signs for ${wage(newWage)}${neg?.wageAsk ? ", what his agent asks" : ", the top of the scout's range"}.`
          : `At ${fee ? `${neg?.agreed ? "the agreed fee" : "their price"} of ${money(fee)} and ` : ""}his wage demand of ${wage(weekly)}.`}
      </p>
      <ul className="space-y-3">
        {rows.map(([label, now, after, fmt]) => (
          <li key={label}>
            <p className="label">{label}</p>
            <p className="mt-0.5 flex items-baseline justify-between text-sm">
              <span className="num text-muted">{fmt(now)}</span>
              <span aria-hidden className="text-dim">→</span>
              <span className={`num text-lg font-bold ${after < 0 ? "text-neg" : ""}`}>{fmt(after)}</span>
            </p>
            {after < 0 && <p className="text-xs text-neg">Over by {fmt(-after)}</p>}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Your players at his position, with him slotted in by rating. */
function Depth({ player: p }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const pos = p.positions[0];
  const list = useMemo(
    () => [...Object.values(world.players).filter((q) => q.clubId === me && !q.retired && q.positions[0] === pos && q.id !== p.id), p]
      .sort((a, b) => ovr(b) - ovr(a)),
    [world.players, me, pos, p],
  );
  const rank = list.indexOf(p) + 1;
  const already = p.clubId === me;
  return (
    <Panel title={<span className="flex items-center gap-2">Your <PosTag pos={pos} /> options</span>}>
      <p className="mb-3 text-sm">
        {already ? `He is your number ${rank} here.` : rank === 1 ? "He would be your best player here." : `He would be number ${rank} of ${list.length} here.`}
      </p>
      <ol className="space-y-1 text-sm">
        {list.slice(0, 6).map((q, i) => (
          <li key={q.id} className={`flex items-center gap-2 rounded px-2 py-1 ${q.id === p.id ? "bg-accent-soft font-semibold" : ""}`}>
            <span className="num w-4 text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate">{q.id === p.id && !already ? `${q.name} (target)` : q.name}</span>
            <Rating value={ovr(q)} size="sm" />
          </li>
        ))}
      </ol>
    </Panel>
  );
}
