/**
 * A player's shirt seen from the back, in his club's colours, with his surname and number:
 * how the game shows a player instead of a photo.
 */
import type { Club, Player } from "../../engine/types";
import { colourDistance, inkOn, luminance } from "../lib/theme";

const FREE = { primary: "#3A4148", secondary: "#8A949E" };
const BODY = "M30 9 L42 5 Q50 9 58 5 L70 9 L95 23 L86 43 L76 38 L76 96 L24 96 L24 38 L14 43 L5 23 Z";

/** The name on the back: surname only, as on a real shirt. */
function backName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts.slice(1).join(" ") : parts[0]).toUpperCase();
}

export function KitShirt({ player, club, size = 72, className = "" }: {
  player: Pick<Player, "name" | "shirtNumber" | "id">;
  club: Pick<Club, "colors"> | null;
  size?: number;
  className?: string;
}) {
  const { primary, secondary } = club?.colors ?? FREE;
  const ink = inkOn(primary);
  // Trim in the second colour unless it is too close to the first to show.
  const trim = colourDistance(primary, secondary) > 60 ? secondary : ink;
  // A very dark shirt would vanish on the game's dark rows, so it gets a light edge.
  const dark = luminance(primary) < 0.03;
  const name = backName(player.name);
  const id = `shirt-${player.id}`;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`shrink-0 ${className}`} role="img" aria-label={`${player.name}'s shirt${player.shirtNumber ? `, number ${player.shirtNumber}` : ""}`}>
      <defs>
        <linearGradient id={`${id}-shade`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </linearGradient>
        <clipPath id={`${id}-clip`}><path d={BODY} /></clipPath>
      </defs>
      <path d={BODY} fill={primary} />
      <g clipPath={`url(#${id}-clip)`}>
        <path d="M5 23 L10 20 L19 41 L14 43 Z M95 23 L90 20 L81 41 L86 43 Z" fill={trim} />
        <rect x="24" y="38" width="3" height="58" fill={trim} opacity="0.85" />
        <rect x="73" y="38" width="3" height="58" fill={trim} opacity="0.85" />
        <rect x="0" y="0" width="100" height="100" fill={`url(#${id}-shade)`} />
      </g>
      <path d="M42 5 Q50 11 58 5" fill="none" stroke={trim} strokeWidth="3" strokeLinecap="round" />
      <path d={BODY} fill="none" stroke={dark ? "#fff" : "#000"} strokeOpacity={dark ? 0.55 : 0.35} strokeWidth={dark ? 2 : 1} />
      <text x="50" y="30" textAnchor="middle" fill={ink} fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="9"
        {...(name.length > 9 ? { textLength: 44, lengthAdjust: "spacingAndGlyphs" } : {})}>{name}</text>
      {player.shirtNumber != null && (
        <text x="50" y="75" textAnchor="middle" fill={ink} fontFamily="Barlow Condensed, sans-serif" fontWeight="800" fontSize="36">{player.shirtNumber}</text>
      )}
    </svg>
  );
}
