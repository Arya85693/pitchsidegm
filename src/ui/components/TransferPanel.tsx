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
import { negotiationTerms, severance, windowStatus } from "../../engine/transfers/market";
import { wageDemand } from "../../engine/transfers/pricing";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import { Panel, StatusTag } from "./bits";

const field = "w-full rounded-md bg-raised border border-line-strong px-2 py-1.5 num";

/** Parse "12.5" (millions) or "45" (thousands per week) style inputs. */
function millions(v: string): number {
  return Math.round(parseFloat(v || "0") * 1_000_000);
}
function thousands(v: string): number {
  return Math.round(parseFloat(v || "0") * 1_000);
}

export function TransferPanel({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  if (player.retired) return null;
  if (player.loanFrom) return <OnLoan player={player} />;
  return player.clubId === me ? <OwnPlayer player={player} /> : (
    <>
      <BuyPlayer player={player} />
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
              className="mt-3 flex items-end gap-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                run({ type: "loanBid", playerId: player.id, wageShare: Number(share) });
              }}
            >
              <label className="block flex-1">
                <span className="label">You pay</span>
                <select className={field} value={share} onChange={(e) => setShare(e.target.value)}>
                  {[0.5, 0.75, 1].map((s) => <option key={s} value={s}>{Math.round(s * 100)}% of wages ({wage(player.contract.wage * s)})</option>)}
                </select>
              </label>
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

function BuyPlayer({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const terms = negotiationTerms(world, player.id, me.id);
  const window = windowStatus(world.meta.date);
  const free = !player.clubId;
  const [fee, setFee] = useState("");
  const [pay, setPay] = useState("");
  const [years, setYears] = useState(String(terms.years));
  useEffect(() => {
    setFee(free ? "0" : (terms.asking / 1e6).toFixed(1));
    setPay(String(Math.round(terms.wage / 1000)));
    setYears(String(terms.years));
    // Reset the form when moving to another player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.id]);
  const lastBid = [...(world.offers ?? [])].reverse().find((o) => o.playerId === player.id && o.buyerId === me.id);
  const canDeal = free || window.open;

  return (
    <Panel title={free ? "Sign free agent" : "Make an offer"}>
      <dl className="grid grid-cols-2 gap-y-2 text-sm">
        {!free && (<><dt className="text-muted">Asking price</dt><dd className="num text-right font-semibold">{terms.blocked ? "Not for sale" : money(terms.asking)}</dd></>)}
        <dt className="text-muted">Wants to earn</dt><dd className="num text-right">{wage(terms.wage)}</dd>
        <dt className="text-muted">Your transfer budget</dt><dd className="num text-right">{money(me.finances.transferBudget)}</dd>
        <dt className="text-muted">Window</dt><dd className={`text-right text-xs ${window.open ? "text-pos" : "text-muted"}`}>{window.label}</dd>
      </dl>
      {terms.blocked && <p className="mt-3 text-sm text-muted">{terms.blocked}</p>}
      {terms.refuses && <p className="mt-3 text-sm text-muted">{terms.refuses}</p>}
      {canDeal && !terms.blocked && (
        <form
          className="mt-4 grid grid-cols-3 gap-2 items-end text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run({ type: "bid", bid: { playerId: player.id, fee: millions(fee), wage: thousands(pay), years: Number(years) } });
          }}
        >
          {!free && (
            <label className="block">
              <span className="label">Fee (€M)</span>
              <input className={field} value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ""))} />
            </label>
          )}
          <label className="block">
            <span className="label">Wage (€K/wk)</span>
            <input className={field} value={pay} onChange={(e) => setPay(e.target.value.replace(/[^\d.]/g, ""))} />
          </label>
          <label className="block">
            <span className="label">Years</span>
            <select className={field} value={years} onChange={(e) => setYears(e.target.value)}>
              {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <button type="submit" className="btn btn-primary col-span-3 mt-1" disabled={busy}>
            {free ? "Offer contract" : "Submit offer"}
          </button>
        </form>
      )}
      {lastBid?.status === "countered" && lastBid.counterFee && (
        <button
          className="btn mt-3 w-full text-sm"
          disabled={busy}
          onClick={() => run({ type: "bid", bid: { playerId: player.id, fee: lastBid.counterFee!, wage: thousands(pay), years: Number(years) } })}
        >
          Meet their price: {money(lastBid.counterFee)}
        </button>
      )}
      {lastBid?.status === "refused" && lastBid.wageAsked && (
        <button
          className="btn mt-3 w-full text-sm"
          disabled={busy}
          onClick={() => run({ type: "bid", bid: { playerId: player.id, fee: lastBid.fee, wage: lastBid.wageAsked!, years: Number(years) } })}
        >
          Agree to {wage(lastBid.wageAsked)}
        </button>
      )}
      {!lastBid?.loan && <Notice playerId={player.id} />}
    </Panel>
  );
}

function OwnPlayer({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const me = world.clubs[world.meta.userClubId];
  const demand = wageDemand(player, me, world.meta.date, me);
  const [pay, setPay] = useState(String(Math.round(demand / 1000)));
  const [years, setYears] = useState("3");
  const [confirmRelease, setConfirmRelease] = useState(false);
  useEffect(() => {
    setPay(String(Math.round(demand / 1000)));
    setConfirmRelease(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.id]);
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
          <div className="mt-2 flex gap-2">
            <button className="btn btn-primary text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: true })}>Accept</button>
            <button className="btn text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: false })}>Reject</button>
          </div>
        </div>
      ))}
      <form
        className="grid grid-cols-2 gap-2 items-end text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          run({ type: "renew", playerId: player.id, wage: thousands(pay), years: Number(years) });
        }}
      >
        <label className="block">
          <span className="label">New wage (€K/wk)</span>
          <input className={field} value={pay} onChange={(e) => setPay(e.target.value.replace(/[^\d.]/g, ""))} />
        </label>
        <label className="block">
          <span className="label">Extra years</span>
          <select className={field} value={years} onChange={(e) => setYears(e.target.value)}>
            {[1, 2, 3, 4, 5].map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <button type="submit" className="btn col-span-2" disabled={busy}>Offer new contract (asks about {wage(demand)})</button>
      </form>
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
