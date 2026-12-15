/**
 * Press conferences: the one waiting for you (Home) and what the papers have kept (the Board page).
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { pressOpen } from "../../engine/press";
import { useGame, useWorld } from "../../game/GameContext";
import { Tile } from "./kit";

/** Home: today's press conference, question by question. */
export function PressPanel() {
  const world = useWorld();
  const { run, busy } = useGame();
  const hash = useLocation().hash;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (hash === "#press") ref.current?.scrollIntoView({ block: "start" }); }, [hash]);
  const c = world.press?.pending;
  if (!c) return null;
  const open = !!pressOpen(world);
  return (
    <section id="press" ref={ref} className="scroll-mt-28">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-2xl">{c.kind === "pre" ? "Press conference" : "After the game"}</h2>
        <span className={`text-sm font-semibold ${open ? "text-accent" : "text-muted"}`}>{open ? "The press are waiting" : "Done"}</span>
      </div>
      <Tile tone="raised" className="tile-cut">
        <p className="font-display text-xl font-bold">{c.title.replace(/^Press conference: |^After the game: /, c.kind === "pre" ? "Before " : "After ")}</p>
        <p className="mt-1 text-sm text-muted">
          What you say reaches the players and the fans{c.kind === "pre" ? "; a bold claim is judged by the result. Skip it and it lapses at kick-off." : "."}
        </p>
        <ol className="mt-5 grid gap-6">
          {c.questions.map((q, qi) => (
            <li key={qi}>
              <p className="font-display text-xl font-bold leading-snug">{q.text}</p>
              {q.chosen === undefined ? (
                <ul className="mt-3 grid gap-[3px] sm:grid-cols-2">
                  {q.answers.map((a, ai) => (
                    <li key={ai} className="flex flex-col justify-between gap-3 bg-card px-3 py-3">
                      <div className="min-w-0">
                        <div className="font-semibold">{a.label}</div>
                        <div className="mt-0.5 text-xs text-muted">{a.hint}</div>
                      </div>
                      <button className="btn btn-primary self-start text-xs" disabled={busy} onClick={() => run({ type: "answerPress", question: qi, answer: ai })}>Say it</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-2 border-l-4 border-accent pl-3">
                  <p className="font-semibold">{q.answers[q.chosen].label}</p>
                  <p className="text-sm text-muted">{q.answers[q.chosen].reaction}</p>
                </div>
              )}
            </li>
          ))}
        </ol>
      </Tile>
    </section>
  );
}

/** The Board page: what the papers have kept, and the claims they'll hold you to. */
export function PressLog() {
  const world = useWorld();
  const s = world.press;
  const claims = s?.claims ?? [];
  const log = (s?.log ?? []).slice(0, 6);
  return (
    <section>
      <h2 className="mb-2 text-2xl">In the papers</h2>
      {!log.length && !claims.length ? (
        <p className="text-muted">Nothing yet: the press come for derbies, the top sides and knockout ties.</p>
      ) : (
        <div className="grid gap-[3px]">
          {claims.length > 0 && (
            <Tile tone="warn" className="tile-cut">
              <p className="font-display text-lg font-bold">They'll hold you to it</p>
              <ul className="mt-1 grid gap-1 text-sm">{claims.map((c, i) => <li key={i}>{c.text}.</li>)}</ul>
            </Tile>
          )}
          {log.map((x, i) => (
            <div key={i} className="bg-card px-4 py-3">
              <p className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{x.title}</span>
                <span className="num shrink-0 text-xs text-muted">{formatDay(x.date)}</span>
              </p>
              <p className="mt-0.5 text-sm text-muted">{x.text}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
