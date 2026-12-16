/**
 * Pieces for the squad screens (Squad, Player, Training, Academy, Injuries): ratings in coloured
 * blocks, attribute numbers coloured by how good they are (green at the top, red at the bottom,
 * as Football Manager does), position groups, and a player tile to list a squad with.
 */
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Player, PositionGroup } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { group } from "../lib/select";
import { KitShirt } from "./KitShirt";
import "../styles/squad.css";

/** The colour for a 1-99 number: an attribute, a rating, condition. */
export function attrColour(v: number): string {
  return v >= 85 ? "#46E08F" : v >= 77 ? "#7FD45A" : v >= 69 ? "#C9D44A" : v >= 60 ? "#F2B84B" : v >= 50 ? "#F08A4B" : "#F0605D";
}

/** A rating in a solid block of its colour, like the number on a card. */
export function RatingBlock({ value, size = "md", title }: { value: number; size?: "sm" | "md" | "lg"; title?: string }) {
  const cls = size === "lg" ? "h-16 w-16 text-4xl" : size === "sm" ? "h-8 w-8 text-lg" : "h-11 w-11 text-2xl";
  return (
    <span title={title} className={`num inline-grid shrink-0 place-items-center font-extrabold leading-none text-[#0B0F0C] rating-block ${cls}`} style={{ background: attrColour(value) }}>
      {value}
    </span>
  );
}

/** A number coloured by how good it is. */
export function AttrNum({ value, className = "" }: { value: number; className?: string }) {
  return <span className={`num font-extrabold ${className}`} style={{ color: attrColour(value) }}>{value}</span>;
}

export const GROUPS: { id: PositionGroup; label: string; colour: string }[] = [
  { id: "GK", label: "Goalkeepers", colour: "#C9962E" },
  { id: "DEF", label: "Defenders", colour: "#3D6FC4" },
  { id: "MID", label: "Midfielders", colour: "#2E9A68" },
  { id: "ATT", label: "Forwards", colour: "#C44A47" },
];
export const groupColour = (p: Player) => GROUPS.find((g) => g.id === group(p))!.colour;

/** Players split into goalkeepers, defenders, midfielders and forwards, keeping their order. */
export function byGroup(players: Player[]): { id: PositionGroup; label: string; colour: string; players: Player[] }[] {
  return GROUPS.map((g) => ({ ...g, players: players.filter((p) => group(p) === g.id) })).filter((g) => g.players.length > 0);
}

/** A heading for a group of players: the group's colour as a block, its name and a count. */
export function GroupHeading({ label, colour, count, right }: { label: string; colour: string; count: number; right?: ReactNode }) {
  return (
    <div className="mb-3 mt-2 flex items-center gap-3">
      <span className="h-7 w-2" style={{ background: colour }} aria-hidden />
      <h3 className="text-2xl leading-none">{label}</h3>
      <span className="num text-2xl font-bold text-dim">{count}</span>
      {right && <span className="ml-auto text-sm text-muted">{right}</span>}
    </div>
  );
}

/**
 * A player as a tile: rating block, his shirt, position, name in display type, and the facts under it.
 * The left edge carries the position group's colour.
 */
export function PlayerTile({ player: p, rating, top, facts, children, dim = false, className = "", style, id, shirt = true }: {
  player: Player;
  rating: number;
  /** Small things beside the position: flags, tags. */
  top?: ReactNode;
  /** The row of facts under the name. */
  facts?: ReactNode;
  children?: ReactNode;
  dim?: boolean;
  className?: string;
  style?: CSSProperties;
  id?: string;
  /** His shirt from the back beside the name. */
  shirt?: boolean;
}) {
  const world = useWorld();
  const club = p.clubId ? world.clubs[p.clubId] ?? null : null;
  return (
    <div id={id} className={`player-tile ${dim ? "is-dim" : ""} ${className}`} style={{ "--group": groupColour(p), ...style } as CSSProperties}>
      <div className="flex items-start gap-3">
        <RatingBlock value={rating} />
        {shirt && <KitShirt player={p} club={club} size={44} className="-my-1" />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="num font-bold" style={{ color: "var(--group)" }}>{p.positions.slice(0, 3).join(" ")}</span>
            {top}
          </div>
          <Link to={`/player/${p.id}`} className="player-tile-name block truncate font-display text-xl font-bold uppercase leading-tight hover:text-accent">{p.name}</Link>
        </div>
      </div>
      {facts && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">{facts}</div>}
      {children}
    </div>
  );
}

/** One fact on a tile: a number or word with what it is beside it. */
export function Fact({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1" title={title}>
      <span className="text-dim">{label}</span>
      <span className="num font-semibold">{children}</span>
    </span>
  );
}

/** Choices as a row of blocks, the chosen one filled: sorting, filters. */
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string, string?])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {options.map(([id, text, title]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} title={title} onClick={() => onChange(id)}
          className={`segment ${value === id ? "is-on" : ""}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A page's heading without a banner: the title, and its few headline numbers on the right. */
export function PageHead({ title, facts, children }: { title: ReactNode; facts?: [string, ReactNode, string?][]; children?: ReactNode }) {
  return (
    <header data-tour="page" className="mb-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-3">
      <h1 className="text-4xl leading-none">{title}</h1>
      {facts && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {facts.map(([label, v, title]) => (
            <div key={label} title={title}>
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="num text-2xl font-bold leading-tight">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </header>
  );
}

/** A player as one row of a list: rating, shirt, positions, name; what else the row needs on the right. */
export function PlayerLine({ player: p, rating, sub, tags, children, dim = false, id, shirt = true, className = "" }: {
  player: Player;
  rating: number;
  sub?: ReactNode;
  /** Small things after the name: a tag, a flag. */
  tags?: ReactNode;
  children?: ReactNode;
  dim?: boolean;
  id?: string;
  shirt?: boolean;
  className?: string;
}) {
  const world = useWorld();
  const club = p.clubId ? world.clubs[p.clubId] ?? null : null;
  return (
    <li id={id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 ${dim ? "opacity-55" : ""} ${className}`}>
      <RatingBlock value={rating} size="sm" />
      {shirt && <KitShirt player={p} club={club} size={32} />}
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex items-baseline gap-2">
          <span className="num text-xs font-bold" style={{ color: groupColour(p) }}>{p.positions.slice(0, 3).join(" ")}</span>
          <Link to={`/player/${p.id}`} className="line-name truncate font-semibold hover:text-accent">{p.name}</Link>
          {tags}
        </p>
        {sub && <div className="text-xs text-muted">{sub}</div>}
      </div>
      {children}
    </li>
  );
}
