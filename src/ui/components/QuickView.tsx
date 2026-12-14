/**
 * A quick look at a player without leaving the list: a panel from the right with his card, what
 * he would cost, and the buttons: shortlist, buy, loan, full profile. Esc or a click outside
 * closes it. Opened from the search results, the shortlist and the scout's recommendations.
 */
import { useEffect, useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { systemFit } from "../../engine/managers";
import { feeAdvice } from "../../engine/transfers/advice";
import { loanTerms } from "../../engine/transfers/loans";
import { negotiationTerms, windowStatus } from "../../engine/transfers/market";
import { activeTalks } from "../../engine/transfers/negotiation";
import type { Player } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { money, wage } from "../lib/format";
import { FitChip, StatusTag } from "./bits";
import { PlayerCard } from "./PlayerCard";

/** Buy and Loan for a player: links to their screens, with what stands in the way. */
export function DealButtons({ player: p, size = "text-sm" }: { player: Player; size?: string }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  if (p.retired || p.clubId === me) return null;
  if (p.loanFrom) return <span className="text-xs text-muted">On loan: not for sale until he goes back</span>;
  const buying = activeTalks(world, p.id);
  const lending = activeTalks(world, p.id, true);
  const loan = p.clubId ? loanTerms(world, p.id, me) : null;
  return (
    <span className="inline-flex flex-wrap gap-2">
      <Link to={`/transfers/buy/${p.id}`} className={`btn btn-primary ${size}`}>{buying ? "Continue talks" : p.clubId ? "Buy" : "Sign"}</Link>
      {p.clubId && (
        loan?.blocked && !lending
          ? <span className={`btn ${size} cursor-not-allowed opacity-40`} title={loan.blocked}>Loan</span>
          : <Link to={`/transfers/loan/${p.id}`} className={`btn ${size}`}>{lending ? "Continue loan talks" : "Loan"}</Link>
      )}
    </span>
  );
}

/** A player's name that opens the quick view. */
export function PeekName({ player, onPeek }: { player: Player; onPeek: (id: string) => void }) {
  return (
    <button type="button" className="text-left font-semibold hover:text-accent hover:underline" onClick={() => onPeek(player.id)}>
      {player.name}
    </button>
  );
}

export function ShortlistButton({ player: p, className = "btn text-sm" }: { player: Player; className?: string }) {
  const world = useWorld();
  const { run } = useGame();
  const starred = world.shortlist?.includes(p.id);
  return (
    <button type="button" className={`${className} ${starred ? "btn-primary" : ""}`} aria-pressed={!!starred}
      onClick={() => run({ type: "toggleShortlist", playerId: p.id })}>
      {starred ? "★ Shortlisted" : "☆ Shortlist"}
    </button>
  );
}

export function QuickView({ playerId, onClose }: { playerId: string | null; onClose: () => void }) {
  const world = useWorld();
  const me = world.meta.userClubId;
  const p = playerId ? world.players[playerId] : undefined;
  useEffect(() => {
    if (!playerId) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [playerId, onClose]);
  const advice = useMemo(() => (p ? feeAdvice(world, p) : null), [world, p]);
  if (!p) return null;
  const club = p.clubId ? world.clubs[p.clubId] : null;
  const terms = p.clubId !== me && !p.retired ? negotiationTerms(world, p.id, me) : null;
  const win = windowStatus(world.meta.date, world.clubs[me]?.country);
  const facts: [string, ReactNode][] = [["Value", money(p.value)]];
  if (terms && club) facts.push(["Asking price", terms.blocked ? "Not for sale" : money(terms.asking)]);
  if (terms) facts.push(["Wants to earn", wage(terms.wage)]);
  facts.push(["Contract", club ? `to June ${p.contract.expires}` : "None"]);
  if (world.managers && p.clubId !== me) facts.push(["Fit with your tactics", <FitChip fit={systemFit(world, p, me, false)} />]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55" onClick={onClose} role="presentation">
      <aside
        role="dialog" aria-modal="true" aria-label={`${p.name}: quick view`}
        className="quickview h-full w-full max-w-md overflow-y-auto border-l border-line-strong bg-card p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <p className="label">Quick view</p>
          <button type="button" onClick={onClose} className="text-xl leading-none text-muted hover:text-text" aria-label="Close">×</button>
        </div>
        <PlayerCard player={p} />
        {(p.transferStatus !== "none" || p.loanFrom) && <p className="mt-3"><StatusTag player={p} withReason /></p>}
        {p.injury && p.injury.until > world.meta.date && <p className="mt-2 text-sm text-neg">Injured: {p.injury.description}</p>}

        <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
          {facts.map(([k, v]) => (<div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="num text-right font-semibold">{v}</dd></div>))}
        </dl>
        {advice && (
          <p className="mt-3 rounded-md bg-raised px-3 py-2 text-sm">
            <span className="label block">Scout</span>
            {advice.clause && advice.low === advice.high
              ? <>Not for sale: only his release clause of {money(advice.clause)} would get him.</>
              : <>Pay {money(advice.low)} – {money(advice.high)}; poor value above {money(advice.limit)}.</>}
          </p>
        )}
        {terms?.refuses && <p className="mt-3 text-sm text-muted">{terms.refuses}</p>}
        {club && !win.open && <p className="mt-3 text-xs text-muted">{win.label}. You can still plan: talks open when it does.</p>}

        <div className="mt-5 flex flex-wrap gap-2">
          <DealButtons player={p} />
          {p.clubId !== me && !p.retired && <ShortlistButton player={p} />}
          <Link to={`/player/${p.id}`} className="btn text-sm">Full profile</Link>
        </div>
      </aside>
    </div>
  );
}
