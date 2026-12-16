/**
 * Pieces for the club, manager, jobs, scouting, international and save screens: a card headed
 * by a club's colours, a rating on a coloured block, chips, and a nation's colours read off its flag.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { Club, ClubColors } from "../../engine/types";
import { flagUrl } from "../lib/flags";
import { inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

export const ordinal = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** A 1-99 number on a block coloured by how good it is: green at the top, red at the bottom. */
export function ratingBlock(n: number): CSSProperties {
  if (n >= 85) return { background: "var(--color-pos)", color: "#0B1A12" };
  if (n >= 78) return { background: "color-mix(in oklab, var(--color-pos) 55%, #121212)", color: "#FFFFFF" };
  if (n >= 70) return { background: "color-mix(in oklab, var(--color-warn) 60%, #121212)", color: "#FFFFFF" };
  if (n >= 62) return { background: "var(--color-raised)", color: "var(--color-text)" };
  return { background: "color-mix(in oklab, var(--color-neg) 45%, #121212)", color: "#FFFFFF" };
}

/** A number on its coloured block, big. */
export function RatingBlock({ value, label, size = "md", title }: { value: number | string; label?: string; size?: "sm" | "md" | "lg"; title?: string }) {
  const n = typeof value === "number" ? value : Number(value);
  const box = size === "lg" ? "min-w-[4.5rem] px-2 py-1.5" : size === "md" ? "min-w-[3.25rem] px-1.5 py-1" : "min-w-[2.5rem] px-1 py-0.5";
  const text = size === "lg" ? "text-4xl" : size === "md" ? "text-2xl" : "text-lg";
  return (
    <span title={title} className={`inline-flex flex-col items-center justify-center rounded-[3px] leading-none ${box}`} style={Number.isFinite(n) ? ratingBlock(n) : { background: "var(--color-raised)" }}>
      <span className={`num font-extrabold ${text}`}>{value}</span>
      {label && <span className="mt-0.5 text-[11px] font-semibold opacity-80">{label}</span>}
    </span>
  );
}

/** A short tag in sentence case. */
export function Chip({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "accent" | "pos" | "neg" | "warn" | "dark" }) {
  const cls =
    tone === "accent" ? "bg-accent text-on-accent" :
    tone === "pos" ? "bg-pos/20 text-pos" :
    tone === "neg" ? "bg-neg/20 text-neg" :
    tone === "warn" ? "bg-warn/20 text-warn" :
    tone === "dark" ? "bg-black/45 text-white" :
    "bg-white/8 text-text";
  return <span className={`inline-flex items-center whitespace-nowrap rounded-[3px] px-2 py-0.5 text-xs font-semibold ${cls}`}>{children}</span>;
}

/** A card headed by a club's colours, its crest and name; the body below on the dark surface. */
export function ClubCard({ club, title, right, children, highlight = false, className = "" }: {
  club: Pick<Club, "colors" | "badgeUrl" | "abbrev" | "name">;
  title?: ReactNode;
  right?: ReactNode;
  children?: ReactNode;
  highlight?: boolean;
  className?: string;
}) {
  const ink = inkOn(club.colors.primary);
  return (
    <div className={`overflow-hidden rounded-[3px] bg-card ${highlight ? "ring-2 ring-accent" : ""} ${className}`}>
      <div
        className="relative flex items-center gap-3 px-3 py-2.5"
        style={{ color: ink, background: `repeating-linear-gradient(135deg, ${rgba(club.colors.secondary, 0.1)} 0 12px, transparent 12px 24px), linear-gradient(115deg, ${club.colors.primary}, ${rgba(club.colors.primary, 0.85)} 70%, #050608 160%)` }}
      >
        <ClubBadge club={club} size={34} />
        <div className="min-w-0 flex-1 font-display text-lg font-bold uppercase leading-tight">{title ?? club.name}</div>
        {right}
      </div>
      {children && <div className="p-3">{children}</div>}
    </div>
  );
}

/** A thick left edge in a club's colour, for strips in a list. */
export const clubEdge = (colors: ClubColors): CSSProperties => ({ boxShadow: `inset 5px 0 0 ${colors.primary === "#FFFFFF" ? colors.secondary : colors.primary}` });

type RGB = [number, number, number];
const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hex = (c: RGB) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
const cache = new Map<string, ClubColors | null>();

/** A nation's two colours, read off its flag: the most common colour, then the next one that differs. */
export function useFlagColours(code: string | null | undefined): ClubColors | null {
  const [colours, setColours] = useState<ClubColors | null>(code ? cache.get(code) ?? null : null);
  useEffect(() => {
    if (!code) { setColours(null); return; }
    if (cache.has(code)) { setColours(cache.get(code)!); return; }
    let live = true;
    flagUrl(code).then((url) => {
      if (!url) { cache.set(code, null); return; }
      const img = new Image();
      img.onload = () => {
        const w = 48, h = 36;
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const counts = new Map<string, { c: RGB; n: number }>();
        for (let i = 0; i < data.length; i += 4) {
          const c: RGB = [data[i] & 0xf0, data[i + 1] & 0xf0, data[i + 2] & 0xf0];
          const k = c.join(",");
          const e = counts.get(k);
          if (e) e.n++; else counts.set(k, { c, n: 1 });
        }
        const ranked = [...counts.values()].sort((a, b) => b.n - a.n).map((e) => e.c);
        const first = ranked[0];
        const second = ranked.find((c) => dist(c, first) > 90) ?? [255, 255, 255];
        // The darker one leads the banner, as a club's main colour does.
        const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        const [primary, secondary] = lum(first) <= lum(second as RGB) || lum(first) < 200 ? [first, second as RGB] : [second as RGB, first];
        const result = { primary: hex(primary), secondary: hex(secondary) };
        cache.set(code, result);
        if (live) setColours(result);
      };
      img.src = url;
    }).catch(() => cache.set(code, null));
    return () => { live = false; };
  }, [code]);
  return colours;
}

/** A screen's plain heading with a few figures in a row beside it: no banner. */
export function PlainHeader({ kicker, title, stats, right }: { kicker?: ReactNode; title: ReactNode; stats?: [ReactNode, ReactNode][]; right?: ReactNode }) {
  return (
    <header data-tour="page" className="mb-6 border-b border-line pb-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {kicker && <p className="text-sm text-muted">{kicker}</p>}
          <h1 className="text-4xl leading-tight">{title}</h1>
        </div>
        {right}
      </div>
      {stats && stats.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
          {stats.map(([label, value], i) => (
            <div key={i} className="min-w-0">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="num font-display text-xl font-bold leading-tight">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </header>
  );
}
