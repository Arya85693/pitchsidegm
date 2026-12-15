/**
 * A player's card in his club's colours, like the club card on the club select screen: rating and
 * potential, positions, name, nationality, age, his shirt, the club's crest, and six headline numbers drawn
 * from his attributes. Used by the quick view and the Buy and Loan screens.
 */
import type { Attributes, Player } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { age, ovr } from "../lib/select";
import { inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";
import { Flag } from "./Flag";
import { KitShirt } from "./KitShirt";

const FREE = { primary: "#2B3138", secondary: "#8A949E" };
const mean = (a: Attributes, keys: (keyof Attributes)[]) => Math.round(keys.reduce((n, k) => n + a[k], 0) / keys.length);

/** Six headline numbers: for a keeper his keeping and what else a keeper uses, for the rest the usual six. */
export function cardStats(p: Player): [string, number][] {
  const a = p.attrs;
  if (p.positions[0] === "GK") {
    return [["Keeping", a.goalkeeping], ["Aerial", a.aerial], ["Positioning", a.positioning], ["Passing", a.passing], ["Pace", a.pace], ["Strength", a.strength]];
  }
  return [
    ["Pace", a.pace],
    ["Shooting", mean(a, ["finishing", "longShots"])],
    ["Passing", mean(a, ["passing", "vision", "crossing"])],
    ["Dribbling", a.dribbling],
    ["Defending", mean(a, ["tackling", "positioning"])],
    ["Physical", mean(a, ["strength", "stamina", "aerial"])],
  ];
}

export function PlayerCard({ player: p, className = "" }: { player: Player; className?: string }) {
  const world = useWorld();
  const club = p.clubId ? world.clubs[p.clubId] : null;
  const colors = club?.colors ?? FREE;
  const ink = inkOn(colors.primary);
  const soft = rgba(ink === "#FFFFFF" ? "#FFFFFF" : "#000000", 0.1);
  return (
    <div
      className={`relative overflow-hidden rounded-xl p-4 shadow-lg ${className}`}
      style={{
        color: ink,
        background: `repeating-linear-gradient(135deg, ${rgba(colors.secondary, 0.07)} 0 16px, transparent 16px 32px), linear-gradient(160deg, ${colors.primary}, ${rgba(colors.primary, 0.82)} 55%, #050608 160%)`,
      }}
    >
      <div className="flex items-start gap-4">
        <div className="text-center leading-none">
          <p className="num text-5xl font-bold">{ovr(p)}</p>
          <p className="mt-1 text-[10px] font-bold uppercase tracking-widest opacity-70">Overall</p>
          <p className="num mt-2 text-xl font-bold opacity-80">{p.potential}</p>
          <p className="text-[10px] font-bold uppercase tracking-widest opacity-70">Potential</p>
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap gap-1">
            {p.positions.slice(0, 3).map((x) => (
              <span key={x} className="num rounded px-1.5 py-0.5 text-xs font-bold" style={{ background: soft }}>{x}</span>
            ))}
          </p>
          <p className="mt-2 font-display text-3xl font-bold uppercase leading-none">{p.name}</p>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm opacity-85">
            <Flag code={p.nationality} name={p.nationalityName} height={13} />
            <span>{p.nationalityName}</span>
            <span>{age(world, p)} yrs{p.height ? ` · ${p.height} cm` : ""}</span>
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-sm opacity-85">{club && <ClubBadge club={club} size={16} />}{club ? club.name : "Free agent"}</p>
        </div>
        <div className="grid h-24 w-24 shrink-0 place-items-center rounded-full" style={{ background: "rgba(0, 0, 0, 0.28)" }}>
          <KitShirt player={p} club={club} size={84} className="drop-shadow-lg" />
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-2">
        {cardStats(p).map(([label, v]) => (
          <div key={label} className="rounded-md px-2 py-1.5 text-center" style={{ background: soft }}>
            <dd className="num text-xl font-bold leading-none">{v}</dd>
            <dt className="mt-1 text-[10px] font-bold uppercase tracking-wider opacity-75">{label}</dt>
          </div>
        ))}
      </dl>
    </div>
  );
}
