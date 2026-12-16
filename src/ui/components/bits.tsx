/**
 * Small shared building blocks: badges, rating pills, form dots, bars, panels.
 */
import { fitLabel } from "../../engine/managers";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Club, Player } from "../../engine/types";
import { matchRatingTone, ratingTone } from "../lib/format";
import { inkOn } from "../lib/theme";

/** Club badge: the real crest image, or a monogram in club colours if it can't load. */
export function ClubBadge({ club, size = 28 }: { club: Pick<Club, "badgeUrl" | "abbrev" | "colors" | "name">; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (club.badgeUrl && !failed) {
    return (
      <img
        src={club.badgeUrl}
        alt={`${club.name} badge`}
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        className="shrink-0 object-contain"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-label={`${club.name} badge`}
      className="shrink-0 inline-flex items-center justify-center rounded-full font-display font-bold"
      style={{
        width: size,
        height: size,
        background: club.colors.primary,
        color: inkOn(club.colors.primary),
        fontSize: Math.max(8, size * 0.34),
        border: `2px solid ${club.colors.secondary}`,
      }}
    >
      {club.abbrev.slice(0, 3)}
    </span>
  );
}

export function ClubLink({ club, badge = true, short = false }: { club: Club; badge?: boolean; short?: boolean }) {
  return (
    <Link to={`/club/${club.id}`} className="inline-flex items-center gap-2 hover:text-accent min-w-0">
      {badge && <ClubBadge club={club} size={20} />}
      <span className="truncate">{short ? club.shortName : club.name}</span>
    </Link>
  );
}

export function PlayerLink({ player }: { player: Player }) {
  return (
    <Link to={`/player/${player.id}`} className="hover:text-accent">
      {player.name}
    </Link>
  );
}

/** Overall / potential rating in scoreboard numerals. */
export function Rating({ value, size = "md" }: { value: number; size?: "sm" | "md" | "lg" }) {
  const cls = size === "lg" ? "text-4xl" : size === "sm" ? "text-base" : "text-xl";
  return <span className={`num font-bold ${cls} ${ratingTone(value)}`}>{value}</span>;
}

export function MatchRating({ value }: { value: number }) {
  return (
    <span className={`num inline-block min-w-9 text-center rounded px-1.5 py-0.5 text-sm font-semibold ${matchRatingTone(value)}`}>
      {value.toFixed(1)}
    </span>
  );
}

export function FormDots({ results }: { results: ("W" | "D" | "L")[] }) {
  return (
    <span className="inline-flex gap-1">
      {results.map((r, i) => (
        <span
          key={i}
          title={r === "W" ? "Win" : r === "D" ? "Draw" : "Loss"}
          className={`num inline-flex h-5 w-5 items-center justify-center rounded-sm text-[11px] font-bold ${
            r === "W" ? "bg-pos text-bg" : r === "D" ? "bg-line-strong text-text" : "bg-neg text-bg"
          }`}
        >
          {r}
        </span>
      ))}
    </span>
  );
}

export function PosTag({ pos }: { pos: string }) {
  const tone =
    pos === "GK" ? "bg-warn/20 text-warn" :
    ["RB", "CB", "LB", "RWB", "LWB"].includes(pos) ? "bg-[#4c8bf0]/20 text-[#8fb4f5]" :
    ["DM", "CM", "AM", "RM", "LM"].includes(pos) ? "bg-pos/15 text-pos" :
    "bg-accent-soft text-accent";
  return <span className={`num inline-block min-w-9 text-center rounded px-1 py-0.5 text-xs font-bold ${tone}`}>{pos}</span>;
}

/** Horizontal bar for an attribute or condition (0–100). */
export function Bar({ value, tone = "auto" }: { value: number; tone?: "auto" | "accent" | "pos" | "neg" }) {
  const color =
    tone === "accent" ? "bg-accent" :
    tone === "pos" ? "bg-pos" :
    tone === "neg" ? "bg-neg" :
    value >= 80 ? "bg-pos" : value >= 65 ? "bg-[#9fd27a]" : value >= 50 ? "bg-warn" : "bg-neg";
  return (
    <span className="block h-1.5 w-full rounded-full bg-line">
      <span className={`block h-full rounded-full ${color}`} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />
    </span>
  );
}

export function Panel({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 border-b border-line">
          <h2 className="text-lg uppercase tracking-wide">{title}</h2>
          {action}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function PageTitle({ kicker, title, right }: { kicker?: string; title: ReactNode; right?: ReactNode }) {
  return (
    <div data-tour="page" className="flex flex-wrap items-end justify-between gap-4 mb-5">
      <div className="min-w-0">
        {kicker && <p className="label">{kicker}</p>}
        <h1 className="text-4xl leading-tight">{title}</h1>
      </div>
      {right}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-muted text-sm py-6 text-center">{children}</p>;
}

/** What a status means, in the words shown on screen. */
export const STATUS_LABEL: Record<Player["transferStatus"], string> = {
  none: "",
  listed: "Transfer listed",
  loanListed: "Loan listed",
  requested: "Wants out",
  unsettled: "Unsettled",
};

/** Small chip for a player's market status; "On loan" wins over everything else. */
export function StatusTag({ player, withReason = false }: { player: Player; withReason?: boolean }) {
  const onLoan = !!player.loanFrom;
  // An announced retirement shows when nothing else does (it is for this season: it ends with him).
  const retiring = !player.retired && !!player.retirePlan?.retire && !!player.clubId;
  const text = onLoan ? "On loan" : STATUS_LABEL[player.transferStatus] || (retiring ? "Retiring" : "");
  if (!text) return null;
  const tone =
    onLoan ? "border-[#4c8bf0] text-[#8fb4f5]" :
    player.transferStatus === "requested" ? "border-neg text-neg" :
    player.transferStatus === "unsettled" ? "border-warn text-warn" :
    "border-line-strong text-muted";
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`whitespace-nowrap rounded border px-1 text-[10px] font-bold uppercase tracking-wide ${tone}`} title={player.statusReason}>{text}</span>
      {withReason && !onLoan && player.statusReason && <span className="text-xs text-muted">{player.statusReason}</span>}
    </span>
  );
}

/** System fit as a word, coloured: Ideal, Good, OK, Poor, Bad (managers.ts). */
export function FitChip({ fit }: { fit: number }) {
  const tone = fit >= 0.15 ? "text-pos" : fit <= -0.15 ? "text-neg" : "text-muted";
  return <span className={`text-xs font-semibold ${tone}`}>{fitLabel(fit)}</span>;
}
