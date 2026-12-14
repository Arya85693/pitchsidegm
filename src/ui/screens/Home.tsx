/**
 * Title screen: start a new game, continue a save, import a save file.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deleteSave, importSave, listSaves, requestPersistentStorage } from "../../db/saves";
import type { SaveIndexRow } from "../../db/db";
import { formatDate } from "../../engine/calendar";
import { useGame } from "../../game/GameContext";
import { CloudPanel } from "../components/CloudPanel";

export function Home() {
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const [saves, setSaves] = useState<SaveIndexRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => listSaves().then(setSaves).catch(() => setSaves([]));
  useEffect(() => {
    refresh();
    requestPersistentStorage();
  }, []);

  const open = async (id: string) => {
    await run({ type: "load", saveId: id });
    navigate("/dashboard");
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const world = await importSave(file);
      setMessage(`Imported "${world.meta.name}".`);
      refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Import failed.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <div className="relative overflow-hidden border-b border-line">
        <PitchBackdrop />
        <div className="relative mx-auto max-w-6xl px-6 pt-16 pb-14">
          <div className="flex items-center gap-3">
            <span className="h-3 w-3 rounded-full bg-accent shadow-[0_0_18px_4px_rgba(255,107,44,0.55)]" aria-hidden />
            <span className="font-display text-3xl font-bold tracking-wide">
              PITCHSIDE<span className="text-accent">GM</span>
            </span>
          </div>
          <h1 className="mt-10 text-6xl md:text-7xl leading-[0.95] max-w-3xl">
            Your club. Real players.<br />A living world.
          </h1>
          <p className="mt-5 max-w-xl text-muted text-lg">
            Manage a real club from Europe's top five leagues or their second divisions. Ratings come from real match
            statistics, and the world keeps reacting to real football news.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/new" className="btn btn-primary text-lg px-6 py-3">New game</Link>
            <button className="btn text-lg px-6 py-3" onClick={() => fileInput.current?.click()}>
              Import save
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".pitchside,application/gzip"
              className="hidden"
              onChange={(e) => onImport(e.target.files?.[0])}
            />
          </div>
          {message && <p className="mt-4 text-sm text-muted">{message}</p>}
        </div>
      </div>

      <main className="mx-auto max-w-6xl w-full px-6 py-10">
        <h2 className="text-2xl uppercase tracking-wide mb-4">Continue</h2>
        {saves === null ? (
          <p className="text-muted">Loading saves…</p>
        ) : saves.length === 0 ? (
          <p className="text-muted">No saves yet. Start a new game to begin.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {saves.map((s) => (
              <div key={s.id} className="card p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-display text-xl font-semibold truncate">{s.clubName}</p>
                  <p className="text-sm text-muted">
                    {s.season} · {formatDate(s.date)} · {s.startMode === "live" ? "Live start" : "Start of season"}{s.difficulty && s.difficulty !== "normal" ? ` · ${s.difficulty === "easy" ? "Easy" : "Hard"}` : ""}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <button className="btn btn-primary" disabled={busy} onClick={() => open(s.id)}>
                    Play
                  </button>
                  <button
                    className="btn"
                    onClick={async () => {
                      if (!confirm(`Delete the save "${s.name}"? This can't be undone.`)) return;
                      await deleteSave(s.id);
                      refresh();
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <CloudPanel localSaves={saves ?? []} onDownloaded={() => refresh()} />
      </main>
    </div>
  );
}

/** Faint floodlit pitch markings behind the title. */
function PitchBackdrop() {
  return (
    <svg className="absolute inset-0 h-full w-full opacity-[0.10]" viewBox="0 0 1050 680" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="flood" cx="80%" cy="0%" r="90%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="1050" height="680" fill="url(#flood)" />
      <g fill="none" stroke="#EEF3EC" strokeWidth="3">
        <rect x="20" y="20" width="1010" height="640" />
        <line x1="525" y1="20" x2="525" y2="660" />
        <circle cx="525" cy="340" r="92" />
        <rect x="20" y="138" width="165" height="404" />
        <rect x="865" y="138" width="165" height="404" />
        <rect x="20" y="248" width="55" height="184" />
        <rect x="975" y="248" width="55" height="184" />
      </g>
    </svg>
  );
}
