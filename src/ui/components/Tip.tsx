/**
 * First-visit tips: a short note at the top of a screen the first time you open it, gone once you
 * click Got it. Remembered on this device for every save; How to play can turn them all back on, and
 * Save settings can turn them off.
 */
import { useState } from "react";

const SEEN = "pgm.tips.seen";
const OFF = "pgm.tips.off";

function seen(): string[] {
  try { return JSON.parse(localStorage.getItem(SEEN) ?? "[]"); } catch { return []; }
}
export function tipsOn(): boolean {
  try { return localStorage.getItem(OFF) !== "1"; } catch { return true; }
}
export function setTipsOn(on: boolean) {
  try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, "1"); } catch { /* ignore */ }
}
/** Marks a tip as seen without showing it (the guided tour has just explained that page). */
export function markTipSeen(id: string) {
  try { localStorage.setItem(SEEN, JSON.stringify([...new Set([...seen(), id])])); } catch { /* ignore */ }
}
/** Shows every tip again. */
export function resetTips() {
  try { localStorage.removeItem(SEEN); localStorage.removeItem(OFF); } catch { /* ignore */ }
}

export function Tip({ id, children }: { id: string; children: React.ReactNode }) {
  const [show, setShow] = useState(() => tipsOn() && !seen().includes(id));
  if (!show) return null;
  const close = () => {
    markTipSeen(id);
    setShow(false);
  };
  return (
    <aside className="tip" aria-label="Tip">
      <p className="text-sm leading-relaxed">{children}</p>
      <button className="btn text-xs py-1 shrink-0" onClick={close}>Got it</button>
    </aside>
  );
}
