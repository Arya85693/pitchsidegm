/**
 * Buying or borrowing one player, on a screen of its own (/transfers/buy/:id, /transfers/loan/:id).
 *
 * Left: his card. Middle: the talks, step by step (for a transfer the fee,
 * then his personal terms; for a free agent only the terms; for a loan the loan's terms), with the
 * offers and answers as a conversation. Right: what the deal does to your budget and wage bill,
 * and where he would stand in your squad at his position. The rules are the negotiation engine's
 * (transfers/negotiation.ts): this screen only lays them out.
 */
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { weeklyWageBill } from "../../engine/finance";
import { negotiationTerms, windowStatus } from "../../engine/transfers/market";
import { activeTalks, lastTalks, tension, type Negotiation } from "../../engine/transfers/negotiation";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { Empty, Panel, PosTag, Rating, StatusTag } from "../components/bits";
import { PlayerCard } from "../components/PlayerCard";
import { ShortlistButton } from "../components/QuickView";
import { FeeStage, LoanOpening, LoanStage, Notice, Opening, TensionMeter, TermsStage, Timeline } from "../components/Talks";
import { money, wage } from "../lib/format";
import { ovr } from "../lib/select";

type Kind = "buy" | "loan";

export function DealScreen({ kind }: { kind: Kind }) {
  const world = useWorld();
  const navigate = useNavigate();
  const { playerId } = useParams();
  const p = playerId ? world.players[playerId] : undefined;
  if (!p) return <Empty>Player not found.</Empty>;
  const me = world.meta.userClubId;
  const loan = kind === "loan";
  const neg = activeTalks(world, p.id, loan);
  const last = lastTalks(world, p.id, loan);
  const free = !p.clubId || (neg?.kind ?? last?.kind) === "free";
  const signed = !neg && last?.stage === "done";
  const win = windowStatus(world.meta.date, world.clubs[me]?.country);
  const steps = loan ? ["Loan terms", "Agreed"] : free ? ["Personal terms", "Signed"] : ["Fee", "Personal terms", "Signed"];
  const at = signed ? steps.length - 1 : !neg ? -1 : loan || free ? 0 : neg.stage === "fee" ? 0 : 1;
  const verb = loan ? "Loan" : free ? "Sign" : "Buy";

  return (
    <div>
      <nav className="mb-2 flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide text-muted">
        <button type="button" onClick={() => navigate(-1)} className="hover:text-text">‹ Back</button>
        <span aria-hidden>·</span>
        <Link to="/transfers?tab=shortlist" className="hover:text-text">Shortlist</Link>
        <span aria-hidden>·</span>
        <Link to="/transfers?tab=talks" className="hover:text-text">Negotiations</Link>
      </nav>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label">{win.label}</p>
          <h1 className="text-5xl leading-none">{verb} {p.name}</h1>
        </div>
        <Steps steps={steps} at={at} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,300px)]">
        <div className="grid content-start gap-4">
          <PlayerCard player={p} />
          {(p.transferStatus !== "none" || p.loanFrom) && <StatusTag player={p} withReason />}
          <div className="flex flex-wrap gap-2">
            <ShortlistButton player={p} />
            <Link to={`/player/${p.id}`} className="btn text-sm">Full profile</Link>
            {!signed && p.clubId && p.clubId !== world.meta.userClubId && <Link to={`/transfers/${loan ? "buy" : "loan"}/${p.id}`} className="btn text-sm">{loan ? "Buy instead" : "Loan instead"}</Link>}
          </div>
        </div>

        <Talking player={p} neg={neg} last={last} loan={loan} signed={signed} />

        <div className="grid content-start gap-4">
          <Budget player={p} neg={neg} loan={loan} />
          <Depth player={p} />
        </div>
      </div>
    </div>
  );
}

/** Where the deal is: each step, the current one lit. */
function Steps({ steps, at }: { steps: string[]; at: number }) {
  return (
    <ol className="flex items-center gap-2 text-sm">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2">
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

/** The middle: talks under way, the way in before they start, or the result. */
function Talking({ player: p, neg, last, loan, signed }: { player: Player; neg?: Negotiation; last?: Negotiation; loan: boolean; signed: boolean }) {
  const world = useWorld();
  const { run, busy } = useGame();
  if (signed && last) {
    const home = p.clubId === world.meta.userClubId;
    return (
      <Panel title={loan ? "Loan agreed" : "Done deal"}>
        <p className="text-lg font-semibold text-pos">{home ? (loan ? `${p.name} joins you on loan.` : `${p.name} is your player.`) : "Agreed: he joins when the window opens."}</p>
        <Timeline neg={last} />
        <div className="mt-4 flex gap-2">
          <Link to={`/player/${p.id}`} className="btn btn-primary text-sm">His page</Link>
          <Link to="/transfers?tab=shortlist" className="btn text-sm">Back to the shortlist</Link>
        </div>
      </Panel>
    );
  }
  if (neg) {
    return (
      <Panel title={loan ? "Loan talks" : neg.stage === "fee" ? `Talks with ${world.clubs[neg.sellerId!]?.name ?? "his club"}` : "Personal terms with his agent"}>
        {neg.rival && (
          <p className="mb-3 rounded-md border border-neg px-3 py-2 text-sm">
            <span className="font-semibold">{world.clubs[neg.rival.clubId].shortName}</span> are also in for him. Close the deal by {neg.rival.until}.
          </p>
        )}
        <TensionMeter x={tension(neg)} />
        {loan ? <LoanStage player={p} neg={neg} /> : neg.stage === "fee" ? <FeeStage player={p} neg={neg} /> : <TermsStage neg={neg} />}
        <button className="btn mt-2 w-full text-xs" disabled={busy} onClick={() => run({ type: "walkAway", negId: neg.id })}>Walk away</button>
        <Timeline neg={neg} />
        <Notice playerId={p.id} loan={loan} />
      </Panel>
    );
  }
  return (
    <Panel title={loan ? "Ask about a loan" : p.clubId ? "Make an approach" : "Talk to his agent"}>
      {loan ? <LoanOpening player={p} /> : <Opening player={p} />}
      {last && last.stage === "off" && <Timeline neg={last} />}
      <Notice playerId={p.id} loan={loan} />
    </Panel>
  );
}

/** Your money before and after: the fee against the transfer budget, his wage against the room left. */
function Budget({ player: p, neg, loan }: { player: Player; neg?: Negotiation; loan: boolean }) {
  const world = useWorld();
  const me = world.clubs[world.meta.userClubId];
  const terms = negotiationTerms(world, p.id, me.id);
  const fee = loan || !p.clubId ? 0 : neg?.agreed?.fee ?? neg?.ask ?? (terms.blocked ? 0 : terms.asking);
  const weekly = loan ? p.contract.wage * (neg?.loan?.shareAsk ?? 1) : neg?.wageAsk ?? terms.wage;
  const room = me.finances.wageBudget - weeklyWageBill(world, me.id);
  const rows: [string, number, number, (n: number) => string][] = [];
  if (fee) rows.push(["Transfer budget", me.finances.transferBudget, me.finances.transferBudget - fee, money]);
  rows.push(["Wage room", room, room - weekly, wage]);
  return (
    <Panel title="Your money">
      <p className="mb-3 text-xs text-muted">
        {loan ? `If you pay ${neg?.loan ? `${Math.round(neg.loan.shareAsk * 100)}%` : "all"} of his ${wage(p.contract.wage)} wage.` : `At ${fee ? `${neg?.agreed ? "the agreed fee" : "their price"} of ${money(fee)} and ` : ""}his wage demand of ${wage(weekly)}.`}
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
