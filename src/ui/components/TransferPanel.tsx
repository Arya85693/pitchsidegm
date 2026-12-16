/**
 * Transfer actions on a player page.
 *
 * Another club's player (or a free agent): the asking price, what he wants to earn, where any
 * talks stand, and Buy and Loan, which open their own screens (screens/Deal.tsx). One of your players: renew the
 * contract (also on its own screen), put them on the transfer or loan list, or release them. Loanees show where
 * they belong and when they go back.
 */
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { formatDay } from "../../engine/calendar";
import { severance } from "../../engine/transfers/market";
import { DealButtons } from "./QuickView";
import { negotiationTerms, windowStatus } from "../../engine/transfers/market";
import { activeTalks } from "../../engine/transfers/negotiation";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import type { ReactNode } from "react";
import { StatusTag } from "./bits";
import { Figure } from "./kit";

/** A plain section with a heading, for each part of the transfer business (the page draws rules between them). */
function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-5 first:pt-0">
      <h2 className="mb-3 text-xl">{title}</h2>
      {children}
    </section>
  );
}

export function TransferPanel({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  if (player.retired) return null;
  if (player.loanFrom) return <OnLoan player={player} />;
  return player.clubId === me ? (
    <>
      <OwnPlayer player={player} />
      <NewContract player={player} />
    </>
  ) : (
    <Market player={player} />
  );
}

/** Another club's player or a free agent: what he would cost and the way into the Buy and Loan screens. */
function Market({ player }: { player: Player }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const terms = negotiationTerms(world, player.id, me);
  const win = windowStatus(world.meta.date, world.clubs[me]?.country);
  const buying = activeTalks(world, player.id);
  const lending = activeTalks(world, player.id, true);
  const free = !player.clubId;
  return (
    <Box title={free ? "Free agent" : "Transfer"}>
      <div className="grid grid-cols-2 gap-4">
        {!free && <Figure size="lg" label="Asking price" value={terms.blocked ? "Not for sale" : money(terms.asking)} />}
        <Figure size="lg" label="Wants to earn" value={wage(terms.wage)} />
        {player.contract.releaseClause && <Figure size="sm" label="Release clause" value={money(player.contract.releaseClause)} />}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {!free && <span className={win.open ? "font-semibold text-pos" : "text-muted"}>{win.label}</span>}
        {(buying || lending) && <span className="font-semibold text-warn">{buying ? (buying.stage === "fee" ? "Agreeing a fee" : "Agreeing terms") : "Agreeing a loan"}</span>}
      </p>
      {terms.refuses && <p className="mt-3 text-sm text-muted">{terms.refuses}</p>}
      {terms.blocked && <p className="mt-3 text-sm text-muted">{terms.blocked}</p>}
      <div className="mt-4"><DealButtons player={player} /></div>
      <Notice playerId={player.id} />
    </Box>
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
    <Box title="On loan">
      <p className="text-sm">
        {player.clubId === me
          ? <>On loan from <span className="font-semibold">{parent.name}</span> until {until}. You pay {Math.round(share * 100)}% of his {wage(player.contract.wage)} wage.</>
          : player.loanFrom === me
            ? <>Out on loan at <span className="font-semibold">{at.name}</span> until {until}. They pay {Math.round(share * 100)}% of his wage; you pay the rest.</>
            : <>On loan at {at.name} from {parent.name} until {until}. He can't be signed until he goes back.</>}
      </p>
      {player.loan?.buy && (player.clubId === me || player.loanFrom === me) && <BuyClause player={player} />}
      <Notice playerId={player.id} />
    </Box>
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
    <Box title="Contract">
      {expiring && <p className="mb-3 text-sm text-warn font-semibold">Contract ends this summer. Renew or lose them for nothing.</p>}
      {player.transferStatus !== "none" && <p className="mb-3"><StatusTag player={player} withReason /></p>}
      {pending.map((o) => (
        <div key={o.id} className="mb-3 rounded-sm bg-accent-soft p-3 text-sm" style={{ boxShadow: "inset 4px 0 0 var(--color-accent)" }}>
          <p>
            <span className="font-semibold">{world.clubs[o.buyerId].name}</span>{" "}
            {o.loan ? `want him on loan, paying ${Math.round(o.loan.wageShare * 100)}% of his wages.` : `offer ${money(o.fee)}.`}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {o.loan ? (
              <>
                <button className="btn btn-primary text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: true })}>Accept</button>
                <button className="btn text-xs" disabled={busy} onClick={() => run({ type: "respondOffer", offerId: o.id, accept: false })}>Reject</button>
              </>
            ) : (
              <Link to={`/transfers?tab=talks&talk=bid-${o.id}`} className="btn btn-primary text-xs">Open talks</Link>
            )}
          </div>
          {o.reason && <p className="mt-1 text-xs text-muted">{o.reason}</p>}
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
    </Box>
  );
}

/** Contract talks have a page of their own, like buying and loans: the way in, and where they stand. */
function NewContract({ player }: { player: Player }) {
  const world = useWorld();
  const talks = activeTalks(world, player.id);
  return (
    <Box title="New contract">
      <p className="mb-3 text-sm text-muted">
        {talks ? `Talks with his agent are open: he asks ${wage(talks.wageAsk ?? player.contract.wage)}.` : `He earns ${wage(player.contract.wage)} until ${player.contract.expires}.`}
      </p>
      <Link to={`/transfers/renew/${player.id}`} className="btn btn-primary text-sm">{talks ? "Continue contract talks" : "Renew his contract"}</Link>
    </Box>
  );
}

/** A loan with an option or obligation to buy at the end. */
function BuyClause({ player }: { player: Player }) {
  const world = useWorld();
  const { run, busy } = useGame();
  const buy = player.loan!.buy!;
  const mine = player.clubId === world.meta.userClubId;
  return (
    <div className="mt-3 rounded-sm bg-raised p-3 text-sm">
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
