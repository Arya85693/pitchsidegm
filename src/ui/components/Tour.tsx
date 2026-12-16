/**
 * The guided tour on a new save: a few stops around the top bar, each pointing at the thing it
 * explains (anything marked data-tour="..."), with Next, Back and Skip. A stop whose target is not
 * on screen (the budget is hidden on a phone) is passed over. Shown once per save; How to play can
 * start it again.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

type Stop = { target: string; title: string; text: string };

export const TOUR: Stop[] = [
  { target: "club", title: "Your club", text: "Your club, the season and today's date. Click the badge for the club's page: its history, ground and records." },
  { target: "status", title: "Money and your job", text: "What's left of your transfer budget, and how the board rates you. Both are on every page." },
  { target: "continue", title: "Moving time on", text: "Continue plays the days up to your next match. The arrow beside it moves a day, a week, or on to the transfer window. On match day this becomes Watch match and Quick sim." },
  { target: "sections", title: "Finding your way", text: "Everything sits under six sections. Each one opens a row of pages underneath." },
  { target: "nav-squad", title: "Picking the team", text: "Squad holds your team sheet and tactics. The best side is picked for you until you change it." },
  { target: "nav-transfers", title: "Buying and selling", text: "Make offers, answer bids for your players and track every deal here. Scout finds players by position, fit and price." },
  { target: "nav-home", title: "Your inbox", text: "The board, your staff and other clubs write to you here. Bids and contract talks that need an answer show up first." },
  { target: "help", title: "Help is always here", text: "How to play explains each part of the game, and can run this tour again." },
];

const TOUR_KEY = (saveId: string) => `pgm.tour.${saveId}`;
/** Marks a brand-new save so its first visit gets the tour. */
export function queueTour(saveId: string) {
  try { localStorage.setItem(TOUR_KEY(saveId), "todo"); } catch { /* storage off: no tour */ }
}
export function tourWaiting(saveId: string): boolean {
  try { return localStorage.getItem(TOUR_KEY(saveId)) === "todo"; } catch { return false; }
}
export function finishTour(saveId: string) {
  try { localStorage.setItem(TOUR_KEY(saveId), "done"); } catch { /* ignore */ }
}

/** The element a stop points at, if it is on screen. */
function find(target: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export function Tour({ onDone }: { onDone: () => void }) {
  const stops = TOUR.filter((s) => find(s.target));
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const stop = stops[i];

  const measure = useCallback(() => {
    const el = stop && find(stop.target);
    setRect(el ? el.getBoundingClientRect() : null);
  }, [stop]);
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [measure]);
  useEffect(() => { card.current?.focus(); }, [i]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
      else if (e.key === "ArrowRight") setI((n) => Math.min(n + 1, stops.length - 1));
      else if (e.key === "ArrowLeft") setI((n) => Math.max(n - 1, 0));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onDone, stops.length]);

  if (!stop || !rect) return null;
  const last = i === stops.length - 1;
  // The card sits under the target, kept inside the window.
  const W = Math.min(340, window.innerWidth - 24);
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - W / 2, window.innerWidth - W - 12));
  const below = rect.bottom + 14 + 200 < window.innerHeight;
  const top = below ? rect.bottom + 14 : Math.max(12, rect.top - 14 - 200);
  const pad = 6;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Guided tour">
      {/* The page dimmed around the thing being explained. */}
      <div
        className="tour-hole"
        style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
        aria-hidden
      />
      <div ref={card} tabIndex={-1} className="tour-card" style={{ left, top, width: W }}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-bold leading-tight">{stop.title}</h2>
          <span className="num text-xs text-muted shrink-0">{i + 1} of {stops.length}</span>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed">{stop.text}</p>
        <div className="mt-4 flex items-center gap-2">
          <button className="text-sm text-muted hover:text-text underline-offset-2 hover:underline" onClick={onDone}>Skip the tour</button>
          <span className="ml-auto" />
          {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>Back</button>}
          <button className="btn btn-primary" onClick={() => (last ? onDone() : setI(i + 1))}>{last ? "Start playing" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
