/**
 * Stepping through a list with arrows, like the club picker: the arrows (or the keyboard's left
 * and right) move to the previous or next choice, and typing jumps straight to a match: no list
 * opens. While typing, up and down move between the matches, Enter or leaving the box picks the
 * one shown, Escape goes back.
 */
import { useMemo, useState, type ReactNode } from "react";
import { normalise } from "../../engine/scouting/query";

export function StepArrow({ label, onClick, dir, onColour, disabled }: { label: string; onClick: () => void; dir: 1 | -1; onColour?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} disabled={disabled}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors hover:bg-black/20 disabled:opacity-25 disabled:hover:bg-transparent"
      style={onColour ? { color: onColour } : undefined}>
      <svg viewBox="0 0 20 20" className="h-5 w-5" aria-hidden="true">
        <path d={dir < 0 ? "M13 4 L7 10 L13 16" : "M7 4 L13 10 L7 16"} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export interface StepOption { value: string; label: string; keys?: string; icon?: ReactNode }

/** Options whose words start with the typed text first, then those that only contain it. */
export function stepMatches(options: StepOption[], typed: string): StepOption[] {
  const q = normalise(typed.trim());
  if (!q) return [];
  const first: StepOption[] = [];
  const rest: StepOption[] = [];
  for (const o of options) {
    const words = normalise(`${o.label} ${o.keys ?? ""}`).split(/[\s-]+/);
    if (words.some((w) => w.startsWith(q)) || normalise(o.label).startsWith(q)) first.push(o);
    else if (normalise(`${o.label} ${o.keys ?? ""}`).includes(q)) rest.push(o);
  }
  return [...first, ...rest];
}

export function Stepper({ label, options, value, onPick, disabled, disabledText, anyLabel = "Any" }: {
  label: string; options: StepOption[]; value: string; onPick: (v: string) => void;
  disabled?: boolean; disabledText?: string; anyLabel?: string;
}) {
  const all = useMemo<StepOption[]>(() => [{ value: "", label: anyLabel }, ...options], [options, anyLabel]);
  const i = Math.max(0, all.findIndex((o) => o.value === value));
  const [text, setText] = useState<string | null>(null); // null while not typing
  const [m, setM] = useState(0);
  const found = useMemo(() => (text === null ? [] : stepMatches(options, text)), [text, options]);
  const step = (d: number) => { setText(null); onPick(all[(i + d + all.length) % all.length].value); };
  const finish = (pick: boolean) => {
    if (pick && text !== null) {
      if (!text.trim()) onPick("");
      else if (found[m]) onPick(found[m].value);
    }
    setText(null);
    setM(0);
  };

  return (
    <div>
      <div className="flex items-center gap-1">
        <StepArrow label={`Previous ${label.toLowerCase()}`} onClick={() => step(-1)} dir={-1} disabled={disabled} />
        <input
          className="search-field min-w-0 flex-1"
          aria-label={label}
          autoComplete="off"
          disabled={disabled}
          value={disabled ? "" : text ?? all[i].label}
          placeholder={disabled ? disabledText : anyLabel}
          onFocus={(e) => e.target.select()}
          onChange={(e) => { setText(e.target.value); setM(0); }}
          onKeyDown={(e) => {
            if (text === null && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
              e.preventDefault();
              step(e.key === "ArrowLeft" ? -1 : 1);
            } else if (text !== null && (e.key === "ArrowDown" || e.key === "ArrowUp") && found.length) {
              e.preventDefault();
              setM((x) => (x + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
            } else if (e.key === "Enter" && text !== null) {
              e.preventDefault();
              finish(true);
            } else if (e.key === "Escape" && text !== null) {
              e.preventDefault();
              finish(false);
            }
          }}
          onBlur={() => finish(true)}
        />
        <StepArrow label={`Next ${label.toLowerCase()}`} onClick={() => step(1)} dir={1} disabled={disabled} />
      </div>
      <p className="mt-1 h-4 truncate text-center text-xs opacity-70" aria-live="polite">
        {disabled ? "" : text !== null && text.trim()
          ? found.length ? `${found[m].label}${found.length > 1 ? ` · ${m + 1} of ${found.length}, ↑↓ for more` : ""} · Enter` : "No match"
          : i > 0 ? `${i} of ${options.length}` : `${options.length} to step through`}
      </p>
    </div>
  );
}
