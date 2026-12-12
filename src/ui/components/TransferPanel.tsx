/**
 * Transfer actions on a player page.
 *
 * Another club's player (or a free agent): the asking price, what the player wants to
 * earn, a form to make an offer, and a loan request. One of your players: renew the
 * contract, put them on the transfer or loan list, or release them. Loanees show where
 * they belong and when they go back.
 */
import { useEffect, useState } from "react";
import { formatDay } from "../../engine/calendar";
import { loanTerms } from "../../engine/transfers/loans";
import { severance, windowStatus } from "../../engine/transfers/market";
import { BidTalks, CounterForm, Talks } from "./Talks";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import { Panel, StatusTag } from "./bits";

const field = "w-full rounded-md bg-raised border border-line-strong px-2 py-1.5 num";

/** Parse "12.5" (millions) or "45" (thousands per week) style inputs. */
function millions(v: string): number {
  return Math.round(parseFloat(v || "0") * 1_000_000);
}

export function TransferPanel({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  if (player.retired) return null;
  if (player.loanFrom) return <OnLoan player={player} />;
  return player.clubId === me ? (
    <>
      <OwnPlayer player={player} />
      <Talks player={player} title="New contract" className="mt-5" notice={false} />
    </>
  ) : (
    <>
      <Talks player={player} title={player.clubId ? "Transfer talks" : "Sign free agent"} />
      {player.clubId && <AskLoan player={player} />}
    </>
  );
}

/** A loanee: his contract stays with his parent club, so there is nothing to negotiate. */
function OnLoan({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const parent = world.clubs[player.loanFrom!];
  const at = world.clubs[player.clubId!];
  const share = player.loan?.wageShare ?? 1;
  const until = player.loan ? formatDay(player.loan.until) : "the end of the season";
  return (
    <Panel title="On loan">
      <p className="text-sm">
        {player.clubId === me
          ? <>On loan from <span className="font-semibold">{parent.name}</span> until {until}. You pay {Math.round(share * 100)}% of his {wage(player.contract.wage)} wage.</>
          : player.loanFrom === me
            ? <>Out on loan at <span className="font-semibold">{at.name}</span> until {until}. They pay {Math.round(share * 100)}% of his wage; you pay the rest.</>
            : <>On loan at {at.name} from {parent.name} until {until}. He can't be signed until he goes back.</>}
      </p>
      {player.loan?.buy && (player.clubId === me || player.loanFrom === me) && <BuyClause player={player} />}
      <Notice playerId={player.id} />
    </Panel>
  );
}

/** Ask to borrow a player for the rest of the season. */
function AskLoan({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.meta.userClubId;
  const terms = loanTerms(world, player.id, me);
  const window = windowStatus(world.meta.date);
  const [share, setShare] = useState("0.75");
  const [buy, setBuy] = useState<"none" | "option" | "obligation">("none");
  const [buyFee, setBuyFee] = useState("");
  const lastAsk = [...(world.offers ?? [])].reverse().find((o) => o.playerId === player.id && o.buyerId === me);
  useEffect(() => setShare(terms.minShare >= 1 ? "1" : terms.minShare > 0.5 ? "0.75" : "0.5"), [player.id, terms.minShare]);
  return (
    <Panel title="Loan" className="mt-5">
      {terms.blocked ? (
        <p className="text-sm text-muted">{terms.blocked}</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            Borrow him until the end of the season. His club wants at least {Math.round(terms.minShare * 100)}% of his {wage(player.contract.wage)} wage paid.
          </p>
          {terms.refuses && <p className="mt-2 text-sm text-muted">{terms.refuses}</p>}
          {window.open ? (
            <form
              className="mt-3 flex flex-wrap items-end gap-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                run({ type: "loanBid", playerId: player.id, wageShare: Number(share), buy: buy === "none" ? null : { fee: millions(buyFee), obligation: buy === "obligation" } });
              }}
            >
              <label className="block flex-1">
                <span className="label">You pay</span>
                <select className={field} value={share} onChange={(e) => setShare(e.target.value)}>
                  {[0.5, 0.75, 1].map((s) => <option key={s} value={s}>{Math.round(s * 100)}% of wages ({wage(player.contract.wage * s)})</option>)}
                </select>
              </label>
              <label className="block flex-1">
                <span className="label">Then</span>
                <select className={field} value={buy} onChange={(e) => setBuy(e.target.value as typeof buy)}>
                  <option value="none">He goes back</option>
                  <option value="option">Option to buy</option>
                  <option value="obligation">Obligation to buy</option>
                </select>
              </label>
              {buy !== "none" && (
                <label className="block w-24">
                  <span className="label">For (€M)</span>
                  <input className={field} value={buyFee} onChange={(e) => setBuyFee(e.target.value.replace(/[^\d.]/g, ""))} />
                </label>
              )}
              <button type="submit" className="btn" disabled={busy}>Ask about a loan</button>
            </form>
          ) : (
            <p className="mt-2 text-xs text-muted">Loans are agreed while a transfer window is open.</p>
          )}
        </>
      )}
      {lastAsk?.loan && <Notice playerId={player.id} />}
    </Panel>
  );
}

function Notice({ playerId }: { playerId: string }) {
  const world = useWorld();
  const n = world.notice;
  if (!n || n.playerId !== playerId) return null;
  return <p className={`mt-3 text-sm font-semibold ${n.ok ? "text-pos" : "text-neg"}`}>{n.text}</p>;
}

function OwnPlayer({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const [confirmRelease, setConfirmRelease] = useState(false);
  useEffect(() => setConfirmRelease(false), [player.id]);
  const endYear = Number(world.meta.season.slice(5, 9));
  const expiring = player.contract.expires <= endYear;
  const listed = player.transferStatus === "listed";
  const loanListed = player.transferStatus === "loanListed";
  const cost = severance(world, player);
  const pending = (world.offers ?? []).filter((o) => o.playerId === player.id && o.status === "pending");

  return (
    <Panel title="Contract">
      {expiring && <p className="mb-3 text-sm text-warn font-semibold">Contract ends this summer. Renew or lose them for nothing.</p>}
      {player.transferStatus !== "none" && <p className="mb-3"><StatusTag player={player} withReason /></p>}
      {pending.map((o) => (
        <div key={o.id} className="mb-3 rounded-md border border-accent p-3 text-sm">
          <p>
            <span className="font-semibold">{world.clubs[o.buyerId].name}</span>{" "}
            {o.loan ? `want him on loan, paying ${Math.round(o.loan.wageShare * 100)}% of his wages.` : `offer ${money(o.fee)}.`}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button className="btn btn-primary text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: true })}>Accept</button>
            <button className="btn text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: false })}>Reject</button>
            {!o.loan && <CounterForm offerId={o.id} />}
          </div>
          {o.reason && <p className="mt-1 text-xs text-muted">{o.reason}</p>}
          {!o.loan && <BidTalks offer={o} />}
        </div>
      ))}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className={`btn text-sm ${listed ? "btn-primary" : ""}`} disabled={busy} onClick={() => run({ type: "setListed", playerId: player.id, listed: !listed, kind: "listed" })}>
          {listed ? "Take off transfer list" : "Transfer list"}
        </button>
        <button className={`btn text-sm ${loanListed ? "btn-primary" : ""}`} disabled={busy} onClick={() => run({ type: "setListed", playerId: player.id, listed: !loanListed, kind: "loanListed" })}>
          {loanListed ? "Take off loan list" : "Loan list"}
        </button>
        {confirmRelease ? (
          <button className="btn col-span-2 text-sm border-neg text-neg" disabled={busy} onClick={() => run({ type: "release", playerId: player.id })}>
            Confirm: pay {money(cost)}
          </button>
        ) : (
          <button className="btn col-span-2 text-sm" disabled={busy} onClick={() => setConfirmRelease(true)}>Release…</button>
        )}
      </div>
      <Notice playerId={player.id} />
    </Panel>
  );
}

/** A loan with an option or obligation to buy at the end. */
function BuyClause({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const buy = player.loan!.buy!;
  const mine = player.clubId === world.meta.userClubId;
  return (
    <div className="mt-3 rounded-md border border-line-strong p-3 text-sm">
      {buy.obligation
        ? <p>{mine ? "You must" : `${world.clubs[player.clubId!].shortName} must`} buy him for {money(buy.fee)} when the loan ends.</p>
        : buy.exercised
          ? <p>The option is taken up: he joins {mine ? "you" : world.clubs[player.clubId!].shortName} for {money(buy.fee)} when the loan ends.</p>
          : <p>Option to buy for {money(buy.fee)} when the loan ends.</p>}
      {mine && !buy.obligation && !buy.exercised && (
        <button className="btn btn-primary mt-2 text-xs" disabled={busy} onClick={() => run({ type: "exerciseOption", playerId: player.id })}>Take up the option</button>
      )}
    </div>
  );
}
