/**
 * Press conferences: the one waiting for you (Home) and what the papers have kept (the Board page).
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { pressOpen } from "../../engine/press";
import { useGame, useWorld } from "../../game/GameContext";
import { Panel } from "./bits";

/** Home: today's press conference, question by question. */
export function PressPanel() {
  const world = useWorld();
  const { run, busy } = useGame();
  const hash = useLocation().hash;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hash === "#press") ref.current?.scrollIntoView({ block: "start" }); }, [hash]);
  const c = world.press?.pending;
  if (!c) return null;
  const open = !!pressOpen(world);
  return (
    <div id="press" ref={ref} className="scroll-mt-28">
      <Panel title={c.kind === "pre" ? "Press conference" : "After the game"} action={<span className="label">{open ? "The press are waiting" : "Done"}</span>}>
        <p className="text-sm text-muted">
          {c.title.replace(/^Press conference: |^After the game: /, c.kind === "pre" ? "Before " : "After ")}.
          {" "}What you say reaches the players and the fans{c.kind === "pre" ? "; a bold claim is judged by the result. Skip it and it lapses at kick-off." : "."}
        </p>
        <ol className="mt-4 grid gap-5">
          {c.questions.map((q, qi) => (
            <li key={qi}>
              <p className="font-semibold">{q.text}</p>
              {q.chosen === undefined ? (
                <ul className="mt-2 grid gap-2">
                  {q.answers.map((a, ai) => (
                    <li key={ai} className="flex items-start justify-between gap-3 rounded border border-line px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-sm">{a.label}</div>
                        <div className="text-xs text-muted">{a.hint}</div>
                      </div>
                      <button className="btn text-xs shrink-0" disabled={busy} onClick={() => run({ type: "answerPress", question: qi, answer: ai })}>Say it</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-1 text-sm">
                  <span>{q.answers[q.chosen].label}</span>
                  <span className="text-muted"> {q.answers[q.chosen].reaction}</span>
                </div>
              )}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

/** The Board page: what the papers have kept, and the claims they'll hold you to. */
export function PressLog() {
  const world = useWorld();
  const s = world.press;
  const claims = s?.claims ?? [];
  const log = (s?.log ?? []).slice(0, 6);
  return (
    <Panel title="In the papers">
      {!log.length && !claims.length ? (
        <p className="text-sm text-muted">Nothing yet. The press want you before and after the big games: derbies, the top sides and knockout ties.</p>
      ) : (
        <div className="grid gap-3 text-sm">
          {claims.length > 0 && (
            <div>
              <div className="label">They'll hold you to it</div>
              <ul className="mt-1 list-disc pl-5">{claims.map((c, i) => <li key={i}>{c.text}.</li>)}</ul>
            </div>
          )}
          <ul className="grid gap-2">
            {log.map((x, i) => (
              <li key={i}>
                <span className="num text-xs text-muted mr-2">{formatDay(x.date)}</span>
                <span className="font-semibold">{x.title}.</span> <span className="text-muted">{x.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
