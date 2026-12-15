/**
 * The screen kit: the pieces every screen is built from. A slab in the club's colours for the
 * one thing that matters most on the screen, tabs across the top, flat sections with a short
 * slanted marker, big condensed figures and thin bars.
 */
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Club } from "../../engine/types";
import { inkOn, rgba } from "../lib/theme";
import { ClubBadge } from "./bits";

/** The screen's headline block in the club's colours, the crest as a watermark. */
export function Slab({ club, children, className = "" }: { club: Pick<Club, "colors" | "badgeUrl" | "abbrev" | "name">; children: ReactNode; className?: string }) {
  const { primary, secondary } = club.colors;
  const ink = inkOn(primary);
  const style = {
    color: ink,
    "--slab-rule": rgba(ink, 0.18),
    "--slab-soft": rgba(ink, 0.7),
    background: `repeating-linear-gradient(135deg, ${rgba(secondary, 0.08)} 0 18px, transparent 18px 36px), linear-gradient(115deg, ${primary} 0%, ${rgba(primary, 0.88)} 60%, #050608 150%)`,
  } as CSSProperties;
  return (
    <section className={`slab ${className}`} style={style}>
      <span className="slab-crest" aria-hidden><ClubBadge club={club} size={260} /></span>
      <div className="relative">{children}</div>
    </section>
  );
}

/** A number with what it is underneath; `size` from the hero figure down to a small one. */
export function Figure({ label, value, sub, tone, size = "md" }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: string; size?: "xl" | "lg" | "md" | "sm" }) {
  const cls = size === "xl" ? "text-6xl sm:text-7xl" : size === "lg" ? "text-3xl sm:text-4xl" : size === "md" ? "text-3xl" : "text-2xl";
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium" style={{ color: "var(--slab-soft, var(--color-muted))" }}>{label}</p>
      <p className={`num font-extrabold leading-none mt-1 tracking-tight ${cls} ${tone ?? ""}`}>{value}</p>
      {sub && <div className="text-sm mt-2" style={{ color: "var(--slab-soft, var(--color-muted))" }}>{sub}</div>}
    </div>
  );
}

/** A flat section: a heading with the slanted marker, something on the right, the content. */
export function Section({ title, aside, children, className = "" }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <header className="sec-title">
        <h2>{title}</h2>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </header>
      {children}
    </section>
  );
}

/** A thin bar, `value` out of `max`; with `mark`, a notch at that point (a limit). */
export function Meter({ value, max = 100, color = "var(--color-accent)", mark, className = "" }: { value: number; max?: number; color?: string; mark?: number; className?: string }) {
  const w = Math.max(0, Math.min(100, (value / Math.max(1e-9, max)) * 100));
  return (
    <span className={`inline-bar ${className}`}>
      <span style={{ width: `${w}%`, background: color }} />
      {mark !== undefined && <span style={{ left: `${Math.min(100, (mark / max) * 100)}%`, width: 2, background: "var(--color-text)", top: -3, bottom: -3 }} />}
    </span>
  );
}

/** The screen's tab, kept in the address (?tab=) so the back button and links work. */
export function useTab<T extends string>(ids: readonly T[]): [T, (t: T) => void] {
  const [params, setParams] = useSearchParams();
  const t = params.get("tab") as T | null;
  const tab = t && ids.includes(t) ? t : ids[0];
  return [tab, (next: T) => setParams(next === ids[0] ? {} : { tab: next }, { replace: true })];
}

/** Tabs across the top of a screen; arrow keys move between them. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: readonly { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value);
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(i + step + tabs.length) % tabs.length].id;
    onChange(next);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus());
  };
  return (
    <div ref={ref} role="tablist" aria-label={label} className="tabstrip" onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} className="tab" onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** A flat tile: the surface, the club's colour, or a tint of good or bad news. */
export function Tile({ tone = "surface", club, className = "", children, style }: {
  tone?: "surface" | "raised" | "club" | "pos" | "neg" | "warn";
  club?: Pick<Club, "colors">;
  className?: string;
  children: ReactNode;
  style?: CSSProperties;
}) {
  const bg =
    tone === "club" && club ? { background: `linear-gradient(150deg, ${club.colors.primary}, ${rgba(club.colors.primary, 0.78)} 70%, #050608 170%)`, color: inkOn(club.colors.primary), "--slab-soft": rgba(inkOn(club.colors.primary), 0.72), "--slab-rule": rgba(inkOn(club.colors.primary), 0.18) } :
    tone === "pos" ? { background: "color-mix(in oklab, var(--color-pos) 30%, #121212)" } :
    tone === "neg" ? { background: "color-mix(in oklab, var(--color-neg) 30%, #121212)" } :
    tone === "warn" ? { background: "color-mix(in oklab, var(--color-warn) 30%, #121212)" } :
    tone === "raised" ? { background: "var(--color-raised)" } :
    { background: "var(--color-card)" };
  return <div className={`tile ${className}`} style={{ ...bg, ...style } as CSSProperties}>{children}</div>;
}

export interface MosaicItem {
  key: string;
  value: number;
  /** Background of the tile; text is white unless `ink` says otherwise. */
  color: string;
  ink?: string;
  /** What the tile shows: given the tile's share of the whole box (0 to 1) to fit itself. */
  render: (share: number) => ReactNode;
  title?: string;
  to?: string;
  outline?: boolean;
}

type Rect = { x: number; y: number; w: number; h: number };

/** Squarified treemap: tiles as close to square as they can be, each sized by its value. */
function squarify(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const areas = values.map((v) => (v / total) * box.w * box.h);
  const out: Rect[] = [];
  let { x, y, w, h } = box;
  let row: number[] = [];
  const worst = (r: number[], side: number) => {
    const s = r.reduce((a, b) => a + b, 0);
    return Math.max(...r.map((a) => Math.max((side * side * a) / (s * s), (s * s) / (side * side * a))));
  };
  const place = (r: number[]) => {
    const s = r.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const cw = s / h;
      let yy = y;
      for (const a of r) { out.push({ x, y: yy, w: cw, h: a / cw }); yy += a / cw; }
      x += cw; w -= cw;
    } else {
      const rh = s / w;
      let xx = x;
      for (const a of r) { out.push({ x: xx, y, w: a / rh, h: rh }); xx += a / rh; }
      y += rh; h -= rh;
    }
  };
  for (let i = 0; i < areas.length; ) {
    const side = Math.min(w, h);
    if (!row.length || worst([...row, areas[i]], side) <= worst(row, side)) { row.push(areas[i]); i++; }
    else { place(row); row = []; }
  }
  if (row.length) place(row);
  return out;
}

/**
 * Tiles packed into one box, each as big as its share: where the money comes from, who takes
 * the wage bill. `ratio` is width over height.
 */
export function Mosaic({ items, ratio = 1.6, className = "", label }: { items: MosaicItem[]; ratio?: number; className?: string; label: string }) {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const rects = squarify(list.map((i) => i.value), { x: 0, y: 0, w: ratio, h: 1 });
  const total = list.reduce((n, i) => n + i.value, 0) || 1;
  return (
    <div role="list" aria-label={label} className={`relative w-full ${className}`} style={{ aspectRatio: String(ratio) }}>
      {list.map((it, i) => {
        const r = rects[i];
        const share = it.value / total;
        const style: CSSProperties = {
          left: `${(r.x / ratio) * 100}%`, top: `${r.y * 100}%`, width: `${(r.w / ratio) * 100}%`, height: `${r.h * 100}%`,
        };
        const inner = (
          <div className={`mosaic-cell ${it.outline ? "is-you" : ""}`} style={{ background: it.color, color: it.ink ?? "#FFFFFF" }}>
            {it.render(share)}
          </div>
        );
        return (
          <div key={it.key} role="listitem" title={it.title} className="absolute p-[2px]" style={style}>
            {it.to ? <Link to={it.to} className="block h-full">{inner}</Link> : inner}
          </div>
        );
      })}
    </div>
  );
}

/** A key for colours: a square and a word for each. */
export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
      {items.map((i) => (
        <li key={i.label} className="inline-flex items-center gap-1.5"><span className="h-3 w-3" style={{ background: i.color }} />{i.label}</li>
      ))}
    </ul>
  );
}
