/**
 * Transfer, loan and contract talks (engine: transfers/negotiation.ts): the pieces of the Buy and
 * Loan screens (screens/Deal.tsx), and the contract talks on your own players' pages.
 *
 * Fee stage: the club's current price, how tense talks are, the scout's estimate of what it would
 * take, a bid form (fee, instalments, add-on, sell-on, a player in part-exchange) with the
 * deal's grade at that fee, and the talks so far. Terms stage: the agent's demand and a
 * contract form (wage, years, signing-on fee, release clause, a promise of playing time).
 *
 * Loan talks (LoanOpening, LoanStage): the lending club's wanted share of the wage, the same
 * tension, and an offer form: the share, and for a loan-listed player an option or obligation to
 * buy and its fee.
 */
import { useEffect, useMemo, useState } from "react";
import { gradeDeal, sellerGrade } from "../../engine/transfers/grade";
import {
  NEGOTIATION_TUNING, activeTalks, bidEstimate, clauseRequired, exchangeValue, lastTalks, loanShareEstimate, scoutEstimate, suggestedTerms, tension,
  type DealPackage, type Negotiation, type Promise, type Tension,
} from "../../engine/transfers/negotiation";
import { negotiationTerms, windowStatus, type TransferOffer } from "../../engine/transfers/market";
import { loanTerms } from "../../engine/transfers/loans";
import { weeklyWageBill } from "../../engine/finance";
import { overall } from "../../engine/ratings";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import { FitChip, Panel } from "./bits";
import { systemFit } from "../../engine/managers";
import { ADVICE_TUNING, feeAdvice, wageAdvice } from "../../engine/transfers/advice";
import { expectedWage } from "../../engine/transfers/negotiation";

const field = "w-full rounded-md bg-raised border border-line-strong px-2 py-1.5 num";
const millions = (v: string) => Math.round(parseFloat(v || "0") * 1_000_000);
const thousands = (v: string) => Math.round(parseFloat(v || "0") * 1_000);
const onlyNumber = (v: string) => v.replace(/[^\d.]/g, "");

export function GradeChip({ grade }: { grade: string }) {
  const tone = grade.startsWith("A") ? "bg-pos text-bg" : grade.startsWith("B") ? "bg-pos/30 text-text" : grade.startsWith("C") ? "bg-raised text-text" : "bg-neg/40 text-text";
  return <span className={`inline-block min-w-8 rounded px-1.5 py-0.5 text-center text-xs font-bold num ${tone}`}>{grade}</span>;
}

/** How tense the talks are: a bar from calm to breaking point, with what it means. */
export function TensionMeter({ x }: { x: Tension }) {
  const tone = x.level >= 80 ? "bg-neg" : x.level >= 50 ? "bg-warn" : x.level >= 20 ? "bg-accent" : "bg-pos";
  return (
    <div className="mb-3">
      <div className="flex items-baseline justify-between text-xs">
        <span className="label">Tension</span>
        <span className={`font-semibold ${x.level >= 80 ? "text-neg" : x.level >= 50 ? "text-warn" : ""}`}>{x.label}</span>
      </div>
      <div className="mt-1 h-2 w-full overflow-hidden rounded-sm bg-line-strong" title={`${x.level} / 100`}>
        <div className={`h-full ${tone} transition-all`} style={{ width: `${Math.max(4, x.level)}%` }} />
      </div>
      <p className="mt-1 text-xs text-muted">{x.hint}</p>
    </div>
  );
}

/** The talks as a conversation: your offers on the right, the club's and the agent's answers on the left. */
export function Timeline({ neg, limit = 12 }: { neg: Negotiation; limit?: number }) {
  const lines = neg.log.slice(-limit);
  const who = { you: "You", club: "Club", player: "His agent", news: "News" } as const;
  if (!lines.length) return null;
  return (
    <ol className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
      {lines.map((l, i) => (
        <li key={i} className={`flex ${l.who === "you" ? "justify-end" : l.who === "news" ? "justify-center" : "justify-start"}`}>
          {l.who === "news" ? (
            <span className="text-xs text-muted">{l.text}</span>
          ) : (
            <span className={`max-w-[85%] rounded-lg px-3 py-2 ${l.who === "you" ? "rounded-br-sm bg-accent-soft" : "rounded-bl-sm bg-raised"}`}>
              <span className="label block">{who[l.who]}</span>
              {l.text}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

/** The negotiation panel for another club's player, a free agent, or one of the user's players (a new contract). */
export function Talks({ player, title, className = "", notice = true }: { player: Player; title: string; className?: string; notice?: boolean }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const neg = activeTalks(world, player.id);
  const last = useMemo(() => lastTalks(world, player.id), [world, player.id]);
  if (neg) {
    return (
      <Panel title={title} className={className}>
        {neg.rival && (
          <p className="mb-3 rounded-md border border-neg px-3 py-2 text-sm">
            <span className="font-semibold">{world.clubs[neg.rival.clubId].shortName}</span> are also in for him. Close the deal by {neg.rival.until}.
          </p>
        )}
        <TensionMeter x={tension(neg)} />
        {neg.stage === "fee" ? <FeeStage player={player} neg={neg} /> : <TermsStage neg={neg} />}
        <button className="btn mt-2 w-full text-xs" disabled={busy} onClick={() => run({ type: "walkAway", negId: neg.id })}>Walk away</button>
        <Timeline neg={neg} />
        {notice && <Notice playerId={player.id} />}
      </Panel>
    );
  }
  return (
    <Panel title={title} className={className}>
      <Opening player={player} />
      {last && last.stage !== "done" && <Timeline neg={last} />}
      {notice && <Notice playerId={player.id} />}
    </Panel>
  );
}

/** The answer to the last action on this player: transfer talks' or, with `loan`, loan talks'. */
export function Notice({ playerId, loan = false }: { playerId: string; loan?: boolean }) {
  const world = useWorld();
  const n = world.notice;
  if (!n || n.playerId !== playerId || !!n.loan !== loan) return null;
  return <p className={`mt-3 text-sm font-semibold ${n.ok ? "text-pos" : "text-neg"}`}>{n.text}</p>;
}

/** Before talks: the asking price, what he wants to earn, and a button to start. */
export function Opening({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const own = player.clubId === me.id;
  const terms = negotiationTerms(world, player.id, me.id);
  const window = windowStatus(world.meta.date, world.clubs[world.meta.userClubId]?.country);
  const free = !player.clubId;
  // A player who won't join can't be talked round: no button, just his reason.
  const canTalk = (own || free || window.open) && (own || !terms.refuses);
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        {!free && !own && (<><dt className="text-muted">Asking price</dt><dd className="num text-right font-semibold">{terms.blocked ? "Not for sale" : money(terms.asking)}</dd></>)}
        {own && (<><dt className="text-muted">Current deal</dt><dd className="num text-right">{wage(player.contract.wage)} to {player.contract.expires}</dd></>)}
        {!own && (<><dt className="text-muted">Wants to earn</dt><dd className="num text-right">{wage(terms.wage)}</dd></>)}
        {player.contract.releaseClause && (<><dt className="text-muted">Release clause</dt><dd className="num text-right">{money(player.contract.releaseClause)}</dd></>)}
        {!own && world.managers && (<><dt className="text-muted" title="The scout's estimate: how his attributes suit your formation, press and tempo">Fit with your tactics</dt><dd className="text-right"><FitChip fit={systemFit(world, player, me.id, false)} /></dd></>)}
        {!own && (<><dt className="text-muted">Your transfer budget</dt><dd className="num text-right">{money(me.finances.transferBudget)}</dd></>)}
        {!own && !free && (<><dt className="text-muted">Window</dt><dd className={`text-right text-xs ${window.open ? "text-pos" : "text-muted"}`}>{window.label}</dd></>)}
      </dl>
      <Advice player={player} />
      {!own && terms.refuses && <p className="mt-3 text-sm text-muted">{terms.refuses}</p>}
      {!own && terms.blocked && <p className="mt-3 text-sm text-muted">{terms.blocked}</p>}
      {canTalk && (
        <button className="btn btn-primary mt-4 w-full text-sm" disabled={busy} onClick={() => run({ type: "openTalks", playerId: player.id })}>
          {own ? "Negotiate a new contract" : free ? "Talk to his agent" : "Open talks"}
        </button>
      )}
    </>
  );
}

const VERDICT_TONE: Record<string, string> = {
  good: "border-pos", renew: "border-pos", fair: "border-accent", short: "border-accent", cover: "border-accent", "your-call": "border-line-strong",
  dear: "border-warn", sell: "border-warn", budget: "border-neg", "let-go": "border-neg", "wont-sign": "border-neg",
};

/** The scout's advice before talks: the fee range to pay for another club's player, or the wage to offer one of yours. */
export function Advice({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const fee = useMemo(() => (player.clubId && player.clubId !== me ? feeAdvice(world, player) : null), [world, player, me]);
  const pay = useMemo(() => (player.clubId === me ? wageAdvice(world, player) : null), [world, player, me]);
  if (fee) {
    return (
      <div className={`mt-4 rounded-md border-l-4 ${VERDICT_TONE[fee.verdict]} bg-raised px-3 py-2 text-sm`}>
        <p className="label">Scout's advice</p>
        <dl className="mt-1 grid grid-cols-2 gap-y-1">
          <dt className="text-muted">Pay</dt><dd className="num text-right font-semibold">{money(fee.low)} – {money(fee.high)}</dd>
          <dt className="text-muted">Open at</dt><dd className="num text-right">{money(fee.open)}</dd>
          <dt className="text-muted">Similar players cost</dt><dd className="num text-right">{money(fee.usualLow)} – {money(fee.usualHigh)}</dd>
          <dt className="text-muted">Poor value above</dt><dd className="num text-right">{money(fee.limit)}</dd>
        </dl>
        <p className="mt-2 text-xs">{fee.text}</p>
      </div>
    );
  }
  if (pay) {
    return (
      <div className={`mt-4 rounded-md border-l-4 ${VERDICT_TONE[pay.verdict]} bg-raised px-3 py-2 text-sm`}>
        <p className="label">Scout's advice</p>
        <p className="mt-1 font-semibold">{pay.text}</p>
        {pay.verdict !== "wont-sign" && (
          <dl className="mt-2 grid grid-cols-2 gap-y-1">
            <dt className="text-muted">Offer</dt><dd className="num text-right font-semibold">{wage(pay.low)} – {wage(pay.high)}</dd>
            <dt className="text-muted">Length</dt><dd className="num text-right">{pay.years} year{pay.years > 1 ? "s" : ""}</dd>
            <dt className="text-muted">Market rate</dt><dd className="num text-right">{wage(pay.market)}</dd>
            {pay.squadMedian != null && (<><dt className="text-muted">Similar in your squad</dt><dd className="num text-right">{wage(pay.squadMedian)}</dd></>)}
          </dl>
        )}
        <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted">{pay.notes.map((n) => <li key={n}>{n}</li>)}</ul>
      </div>
    );
  }
  if (!player.clubId) {
    const expect = expectedWage(world, { playerId: player.id, buyerId: me });
    return (
      <p className="mt-3 text-xs text-muted">
        Scout: he should sign for {wage(expect * ADVICE_TUNING.wageRange[0])} – {wage(expect * ADVICE_TUNING.wageRange[1])}. No fee: he is a free agent.
      </p>
    );
  }
  return null;
}

export function FeeStage({ player, neg }: { player: Player; neg: Negotiation }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const seller = world.clubs[neg.sellerId!];
  const est = scoutEstimate(world, neg);
  const [fee, setFee] = useState("");
  const [instalments, setInstalments] = useState("1");
  const [addOn, setAddOn] = useState("0");
  const [condition, setCondition] = useState<"apps" | "title">("apps");
  const [sellOn, setSellOn] = useState("0");
  const [exchangeId, setExchangeId] = useState("");
  useEffect(() => setFee((neg.ask / 1e6).toFixed(1)), [neg.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const mine = useMemo(
    () => Object.values(world.players).filter((p) => p.clubId === me.id && !p.loanFrom && !p.retired).sort((a, b) => overall(b) - overall(a)),
    [world.players, me.id],
  );
  const pkg: DealPackage = {
    fee: millions(fee), instalments: Number(instalments),
    addOn: millions(addOn) > 0 ? { amount: millions(addOn), condition } : null,
    sellOn: Number(sellOn) / 100, exchangeId: exchangeId || null,
  };
  const grade = gradeDeal(world, player, pkg.fee, negotiationTerms(world, player.id, me.id).wage, me, { addOn: pkg.addOn?.amount });
  const ex = exchangeId ? exchangeValue(world, world.players[exchangeId], seller) : null;

  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted">{seller.shortName} want</dt><dd className="num text-right font-semibold">{money(neg.ask)}</dd>
        <dt className="text-muted">Scout's estimate</dt><dd className="num text-right">{money(est.low)} – {money(est.high)}</dd>
        <dt className="text-muted">Your budget</dt><dd className="num text-right">{money(me.finances.transferBudget)}</dd>
      </dl>
      <form
        className="mt-4 grid grid-cols-2 gap-2 items-end text-sm"
        onSubmit={(e) => { e.preventDefault(); run({ type: "bidFee", negId: neg.id, pkg }); }}
      >
        <label className="block"><span className="label">Fee (€M)</span><input className={field} value={fee} onChange={(e) => setFee(onlyNumber(e.target.value))} /></label>
        <label className="block">
          <span className="label">Paid over</span>
          <select className={field} value={instalments} onChange={(e) => setInstalments(e.target.value)}>
            {Array.from({ length: NEGOTIATION_TUNING.maxInstalments }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "All now" : `${n} years`}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Add-on (€M)</span><input className={field} value={addOn} onChange={(e) => setAddOn(onlyNumber(e.target.value))} /></label>
        <label className="block">
          <span className="label">Paid when</span>
          <select className={field} value={condition} onChange={(e) => setCondition(e.target.value as "apps" | "title")}>
            <option value="apps">{NEGOTIATION_TUNING.addOnApps} appearances</option>
            <option value="title">You win the league</option>
          </select>
        </label>
        <label className="block">
          <span className="label">Sell-on</span>
          <select className={field} value={sellOn} onChange={(e) => setSellOn(e.target.value)}>
            {[0, 5, 10, 15, 20, 25, 30].map((n) => <option key={n} value={n}>{n ? `${n}% of next fee` : "None"}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="label">Player in exchange</span>
          <select className={field} value={exchangeId} onChange={(e) => setExchangeId(e.target.value)}>
            <option value="">None</option>
            {mine.map((p) => <option key={p.id} value={p.id}>{p.name} ({overall(p)})</option>)}
          </select>
        </label>
        {ex && <p className={`col-span-2 text-xs ${ex.reason ? "text-neg" : "text-muted"}`}>{ex.reason ?? `${seller.shortName} would count him as about ${money(ex.value)}.`}</p>}
        <p className="col-span-2 flex items-center gap-2 text-xs text-muted">
          <GradeChip grade={grade.grade} />
          <span>Deal grade at this fee. Similar players cost {money(grade.low)} – {money(grade.high)}{grade.comparables ? ` (${grade.comparables} deals)` : ""}.</span>
        </p>
        <button type="submit" className="btn btn-primary col-span-2 mt-1" disabled={busy}>Submit offer</button>
      </form>
    </>
  );
}

export function TermsStage({ neg }: { neg: Negotiation }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const start = suggestedTerms(world, neg);
  const settle = expectedWage(world, neg);
  const needsClause = clauseRequired(me);
  const [pay, setPay] = useState("");
  const [years, setYears] = useState("3");
  const [signing, setSigning] = useState("0");
  const [clause, setClause] = useState("");
  const [promise, setPromise] = useState<Promise>("none");
  useEffect(() => {
    setPay(String(Math.round(start.wage / 1000)));
    setYears(String(start.years));
    setClause(start.releaseClause ? (start.releaseClause / 1e6).toFixed(0) : "");
    // Reset when new talks start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neg.id]);
  const agreed = neg.agreed;
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        {agreed && (<><dt className="text-muted">Fee agreed</dt><dd className="num text-right font-semibold">{money(agreed.fee)}{agreed.instalments > 1 ? ` over ${agreed.instalments} years` : ""}</dd></>)}
        <dt className="text-muted">His agent asks</dt><dd className="num text-right font-semibold">{wage(neg.wageAsk ?? start.wage)}</dd>
        <dt className="text-muted" title="Agents usually settle a little under what they ask">Scout: he'll settle for</dt>
        <dd className="num text-right">{wage(settle * ADVICE_TUNING.wageRange[0])} – {wage(settle * ADVICE_TUNING.wageRange[1])}</dd>
      </dl>
      <form
        className="mt-4 grid grid-cols-2 gap-2 items-end text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          run({ type: "offerTerms", negId: neg.id, terms: { wage: thousands(pay), years: Number(years), signingFee: millions(signing), releaseClause: clause ? millions(clause) : null, promise } });
        }}
      >
        <label className="block"><span className="label">Wage (€K/wk)</span><input className={field} value={pay} onChange={(e) => setPay(onlyNumber(e.target.value))} /></label>
        <label className="block">
          <span className="label">Years</span>
          <select className={field} value={years} onChange={(e) => setYears(e.target.value)}>
            {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Signing-on fee (€M)</span><input className={field} value={signing} onChange={(e) => setSigning(onlyNumber(e.target.value))} /></label>
        <label className="block">
          <span className="label">Release clause (€M){needsClause ? "" : ", optional"}</span>
          <input className={field} value={clause} placeholder={needsClause ? "" : "None"} onChange={(e) => setClause(onlyNumber(e.target.value))} />
        </label>
        <label className="col-span-2 block">
          <span className="label">Promise</span>
          <select className={field} value={promise} onChange={(e) => setPromise(e.target.value as Promise)}>
            <option value="none">No promise</option>
            <option value="rotation">Regular football (a third of league games)</option>
            <option value="starter">A starting place (half of league games)</option>
          </select>
        </label>
        <p className="col-span-2 text-xs text-muted">
          A promise or a signing-on fee lets him take a lower wage. Break a promise and his morale falls. A low release clause appeals to him, but any club can pay it.
        </p>
        <button type="submit" className="btn btn-primary col-span-2 mt-1" disabled={busy}>Offer contract</button>
      </form>
    </>
  );
}

/** A computer club's bid for one of your players: the scout's read of its most, the tension, and a counter. */
/** A bid for one of your players as a conversation, like your own talks: their bids on the left, your asks on the right. */
export function BidTimeline({ offer }: { offer: TransferOffer }) {
  const world = useWorld();
  const buyer = world.clubs[offer.buyerId];
  const lines = offer.history?.length ? offer.history : [{ date: offer.date, by: "them" as const, fee: offer.fee, text: "Opening bid" }];
  return (
    <ol className="space-y-2 text-sm">
      {lines.map((l, i) => (
        <li key={i} className={`flex ${l.by === "you" ? "justify-end" : "justify-start"}`}>
          <span className={`max-w-[85%] rounded-lg px-3 py-2 ${l.by === "you" ? "rounded-br-sm bg-accent-soft" : "rounded-bl-sm bg-raised"}`}>
            <span className="label block">{l.by === "you" ? "You" : buyer.shortName}</span>
            {l.text}{/turn it down|walk away/i.test(l.text) ? "" : <> <span className="num font-semibold">{money(l.fee)}</span></>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Selling, laid out like buying: what they offer, the scout's read of their most (and whether
 * their budget is what holds them back), the grade at this fee from your side, other clubs
 * bidding, and the answer: accept, turn it down, or ask for a fee.
 */
export function SaleStage({ offer }: { offer: TransferOffer }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const p = world.players[offer.playerId];
  const buyer = world.clubs[offer.buyerId];
  const est = bidEstimate(world, offer);
  const [fee, setFee] = useState("");
  useEffect(() => setFee((est.high / 1e6).toFixed(1)), [offer.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const ask = millions(fee);
  const at = gradeDeal(world, p, offer.fee, offer.wage, buyer);
  const askGrade = ask > 0 ? gradeDeal(world, p, ask, offer.wage, buyer) : null;
  const rivals = (world.offers ?? []).filter((o) => o.playerId === offer.playerId && o.status === "pending" && o.id !== offer.id && !o.loan);
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted">{buyer.shortName} offer</dt><dd className="num text-right font-semibold">{money(offer.fee)}</dd>
        <dt className="text-muted" title="The most they would pay, by the scout's read. Narrower for clubs in leagues he knows">Scout: they'd go to</dt><dd className="num text-right">{money(est.low)} – {money(est.high)}</dd>
        <dt className="text-muted">His value</dt><dd className="num text-right">{money(p.value)}</dd>
        <dt className="text-muted">Your grade at their offer</dt><dd className="text-right"><GradeChip grade={sellerGrade(at)} /></dd>
      </dl>
      {est.budget && (
        <p className="mt-3 border-l-4 border-warn bg-warn/10 px-3 py-2 text-sm">
          Their budget is what holds them back: {buyer.shortName} have {money(buyer.finances.transferBudget)} to spend, so don't expect more than that.
        </p>
      )}
      {rivals.length > 0 && (
        <p className="mt-3 border-l-4 border-pos bg-pos/10 px-3 py-2 text-sm">
          Also bidding: {rivals.map((o) => `${world.clubs[o.buyerId].shortName} (${money(o.fee)})`).join(", ")}. Clubs that want him can outbid each other.
        </p>
      )}
      <form
        className="mt-4 grid grid-cols-2 gap-2 items-end text-sm"
        onSubmit={(e) => { e.preventDefault(); if (ask > 0) run({ type: "counterOffer", offerId: offer.id, fee: ask }); }}
      >
        <label className="block"><span className="label">Ask for (€M)</span><input className={field} value={fee} onChange={(e) => setFee(onlyNumber(e.target.value))} /></label>
        <button type="submit" className="btn" disabled={busy || ask <= offer.fee}>Ask for this fee</button>
        {askGrade && ask > offer.fee && (
          <p className="col-span-2 flex items-center gap-2 text-xs text-muted">
            <GradeChip grade={sellerGrade(askGrade)} />
            <span>Your grade if they pay it. Similar players cost {money(askGrade.low)} – {money(askGrade.high)}{askGrade.comparables ? ` (${askGrade.comparables} deals)` : ""}.</span>
          </p>
        )}
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary text-sm" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: offer.id, accept: true })}>Accept {money(offer.fee)}</button>
        <button className="btn text-sm" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: offer.id, accept: false })}>Turn it down</button>
      </div>
    </>
  );
}

/** Name a price for a computer club's bid for one of your players. */
export function CounterForm({ offerId }: { offerId: string }) {
  const { run, busy } = useGame();
  const [fee, setFee] = useState("");
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        run({ type: "counterOffer", offerId, fee: millions(fee) });
      }}
    >
      <input className="w-20 rounded-md bg-raised border border-line-strong px-2 py-1 text-xs num" placeholder="€M" value={fee} onChange={(e) => setFee(onlyNumber(e.target.value))} />
      <button type="submit" className="btn text-xs" disabled={busy || !fee}>Counter</button>
    </form>
  );
}

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** Before loan talks: his wage, whether he is on the loan list, and a button to start. */
export function LoanOpening({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const terms = loanTerms(world, player.id, world.meta.userClubId);
  const window = windowStatus(world.meta.date, world.clubs[world.meta.userClubId]?.country);
  const listed = player.transferStatus === "loanListed";
  if (terms.blocked) return <p className="text-sm text-muted">{terms.blocked}</p>;
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted">His wage</dt><dd className="num text-right">{wage(player.contract.wage)}</dd>
        <dt className="text-muted">On the loan list</dt><dd className="text-right">{listed ? "Yes" : "No"}</dd>
        <dt className="text-muted">Buy at the end</dt><dd className="text-right text-xs">{listed ? "Option or obligation possible" : "Only for loan-listed players"}</dd>
        <dt className="text-muted">Window</dt><dd className={`text-right text-xs ${window.open ? "text-pos" : "text-muted"}`}>{window.label}</dd>
      </dl>
      {terms.refuses && <p className="mt-3 text-sm text-muted">{terms.refuses}</p>}
      {window.open && !terms.refuses && (
        <button className="btn btn-primary mt-4 w-full text-sm" disabled={busy} onClick={() => run({ type: "openLoanTalks", playerId: player.id })}>Open loan talks</button>
      )}
    </>
  );
}

export function LoanStage({ player, neg }: { player: Player; neg: Negotiation }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const owner = world.clubs[neg.sellerId!];
  const l = neg.loan!;
  const canBuy = !l.buyBlocked;
  const option = NEGOTIATION_TUNING.loan.optionPremium;
  const share = loanShareEstimate(world, neg);
  const fee = canBuy ? scoutEstimate(world, neg) : null;
  const [offer, setOffer] = useState("0.75");
  const [buy, setBuy] = useState<"none" | "option" | "obligation">("none");
  const [buyFee, setBuyFee] = useState("");
  useEffect(() => setOffer(String(l.shareAsk)), [neg.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const premium = buy === "option" ? option : 1;
  // The fee starts at their price for the clause chosen.
  useEffect(() => setBuyFee(((neg.ask * premium) / 1e6).toFixed(1)), [neg.id, premium]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted">{owner.shortName} want</dt>
        <dd className="num text-right font-semibold">{pct(l.shareAsk)} of wages ({wage(player.contract.wage * l.shareAsk)})</dd>
        <dt className="text-muted" title="The lowest share of his wages they would let you pay, by the scout's read">Scout's estimate</dt>
        <dd className="num text-right">{pct(share.low)} – {pct(share.high)}</dd>
        {canBuy && (
          <>
            <dt className="text-muted">To buy him</dt>
            <dd className="num text-right">{money(neg.ask)} obligation · {money(neg.ask * option)} option</dd>
            <dt className="text-muted">Scout: they'd sell for</dt>
            <dd className="num text-right">{money(fee!.low)} – {money(fee!.high)}</dd>
          </>
        )}
        <dt className="text-muted">Room in your wage budget</dt><dd className="num text-right">{wage(Math.max(0, me.finances.wageBudget - weeklyWageBill(world, me.id)))}</dd>
      </dl>
      <form
        className="mt-4 grid grid-cols-2 gap-2 items-end text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          run({ type: "loanOffer", negId: neg.id, offer: { share: Number(offer), buy: buy === "none" ? null : { fee: millions(buyFee), obligation: buy === "obligation" } } });
        }}
      >
        <label className={`block ${canBuy ? "" : "col-span-2"}`}>
          <span className="label">You pay</span>
          <select className={field} value={offer} onChange={(e) => setOffer(e.target.value)}>
            {Array.from({ length: 21 }, (_, i) => i / 20).map((s) => <option key={s} value={String(s)}>{pct(s)} ({wage(player.contract.wage * s)})</option>)}
          </select>
        </label>
        {canBuy && (
          <label className="block">
            <span className="label">Then</span>
            <select className={field} value={buy} onChange={(e) => setBuy(e.target.value as typeof buy)}>
              <option value="none">He goes back</option>
              <option value="option">Option to buy</option>
              <option value="obligation">Obligation to buy</option>
            </select>
          </label>
        )}
        {canBuy && buy !== "none" && (
          <label className="col-span-2 block">
            <span className="label">Buy fee (€M){buy === "option" ? ", an option costs more" : ""}</span>
            <input className={field} value={buyFee} placeholder={((neg.ask * premium) / 1e6).toFixed(1)} onChange={(e) => setBuyFee(onlyNumber(e.target.value))} />
          </label>
        )}
        {!canBuy && <p className="col-span-2 text-xs text-muted">{l.buyBlocked}</p>}
        <button type="submit" className="btn btn-primary col-span-2 mt-1" disabled={busy}>Submit offer</button>
      </form>
    </>
  );
}
