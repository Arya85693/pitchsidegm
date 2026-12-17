/**
 * Title screen: the latest save on a banner in its club's colours (the game's own before
 * there is one), every save as a card in its club's colours, new game, import, cloud saves.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deleteSave, importSave, listSaves, requestPersistentStorage } from "../../db/saves";
import type { SaveIndexRow } from "../../db/db";
import { formatDate } from "../../engine/calendar";
import { useGame } from "../../game/GameContext";
import { CloudPanel } from "../components/CloudPanel";
import { forgetBackup } from "../lib/backup";
import { ClubBadge } from "../components/bits";
import { Slab, Tile } from "../components/kit";
import type { Club } from "../../engine/types";

type Look = Pick<Club, "colors" | "badgeUrl" | "abbrev" | "name">;
/** The game's own colours, for the banner before there is a save: night pitch and kit orange. */
const BRAND: Look = { colors: { primary: "#1F6B3F", secondary: "#FF6B2C" }, badgeUrl: null, abbrev: "PGM", name: "PitchsideGM" };
const PLAIN = { primary: "#2B3138", secondary: "#8A949E" };
const modeText = (s: SaveIndexRow) =>
  `${s.startMode === "live" ? "Live start" : "Start of season"}${s.difficulty && s.difficulty !== "normal" ? `, ${s.difficulty === "easy" ? "easy" : "hard"}` : ""}`;

export function Home() {
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const [saves, setSaves] = useState<SaveIndexRow[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [looks, setLooks] = useState<Record<string, Look>>({});
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => listSaves().then(setSaves).catch(() => setSaves([]));
  useEffect(() => {
    refresh();
    requestPersistentStorage();
  }, []);
  // Each save's club colours and crest, from the small index the new-game page uses.
  useEffect(() => {
    if (!saves?.length) return;
    fetch("/data/world-index.json")
      .then((r) => (r.ok ? r.json() : null))
      .then((index: { clubs: Club[] } | null) => {
        if (index) setLooks(Object.fromEntries(index.clubs.map((c) => [c.id, c])));
      })
      .catch(() => {});
  }, [saves?.length]);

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

  const latest = saves?.length ? [...saves].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0] : null;
  const look = (s: SaveIndexRow): Look => looks[s.clubId] ?? { colors: PLAIN, badgeUrl: null, abbrev: s.clubName.slice(0, 3).toUpperCase(), name: s.clubName };

  return (
    <div className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-4 py-5">
          <div>
            <p className="font-display text-3xl font-bold tracking-wide">PITCHSIDE<span className="text-accent">GM</span></p>
            {latest && <p className="text-sm text-muted">Your club. Real players. A living world.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/new" className="btn btn-primary px-5 py-2.5 text-base">New game</Link>
            <button className="btn px-5 py-2.5 text-base" onClick={() => fileInput.current?.click()}>
              Import save
            </button>
            <Link to="/how-to-play" className="btn px-5 py-2.5 text-base">How to play</Link>
            <input
              ref={fileInput}
              type="file"
              accept=".pitchside,application/gzip"
              className="hidden"
              onChange={(e) => onImport(e.target.files?.[0])}
            />
          </div>
        </header>

        {latest ? (
          <Slab club={look(latest)} className="mb-8">
            <div className="px-6 pb-9 pt-6 sm:px-10">
              <h1 className="text-2xl uppercase tracking-wide">Continue</h1>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-6">
                <div className="min-w-0">
                  <p className="font-display text-5xl font-bold uppercase leading-[0.9] sm:text-7xl">{latest.clubName}</p>
                  <p className="mt-4 flex flex-wrap gap-x-8 gap-y-2">
                    <span><span className="block text-sm" style={{ color: "var(--slab-soft)" }}>Season</span><span className="num text-2xl font-bold">{latest.season}</span></span>
                    <span><span className="block text-sm" style={{ color: "var(--slab-soft)" }}>Date</span><span className="num text-2xl font-bold">{formatDate(latest.date)}</span></span>
                    <span><span className="block text-sm" style={{ color: "var(--slab-soft)" }}>Save</span><span className="text-2xl font-bold font-display">{modeText(latest)}</span></span>
                  </p>
                </div>
                <button className="bg-white px-10 py-4 font-display text-3xl font-bold uppercase text-[#111] transition hover:brightness-90 disabled:opacity-50" disabled={busy} onClick={() => open(latest.id)}>
                  Play
                </button>
              </div>
            </div>
          </Slab>
        ) : (
          <Slab club={BRAND} className="mb-8">
            <div className="px-6 pb-10 pt-8 sm:px-10">
              <h1 className="max-w-3xl text-5xl leading-[0.92] sm:text-7xl">Your club. Real players. A living world.</h1>
              <p className="mt-5 max-w-xl text-lg" style={{ color: "var(--slab-soft)" }}>
                Manage a real club in any of 21 European leagues. Ratings come from real match
                statistics, and the world keeps reacting to real football news.
              </p>
              <Link to="/new" className="mt-7 inline-block bg-white px-8 py-3.5 font-display text-2xl font-bold uppercase text-[#111] hover:brightness-90">Start a new game</Link>
            </div>
          </Slab>
        )}
        {message && <p className="-mt-4 mb-6 font-semibold text-accent">{message}</p>}

        <main className="pb-12">
          <h2 className="mb-3 text-3xl">Your saves</h2>
          {saves === null ? (
            <p className="text-muted">Loading saves…</p>
          ) : saves.length === 0 ? (
            <Tile className="py-8 text-center"><p className="font-display text-xl">No saves yet. Start a new game to begin.</p></Tile>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {saves.map((s) => {
                const l = look(s);
                return (
                  <Tile key={s.id} tone="club" club={l} className="flex flex-col justify-between gap-4" style={{ minHeight: "11rem" }}>
                    <div data-save={s.id} className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-display text-2xl font-bold uppercase leading-tight">{s.clubName}</p>
                        <p className="num mt-1 text-lg font-bold">{s.season}</p>
                        <p className="text-sm" style={{ color: "var(--slab-soft)" }}>{formatDate(s.date)}</p>
                        <p className="text-sm" style={{ color: "var(--slab-soft)" }}>{modeText(s)}</p>
                      </div>
                      <ClubBadge club={l} size={52} />
                    </div>
                    <div className="flex gap-2">
                      <button className="bg-white px-5 py-2 font-display text-lg font-bold uppercase text-[#111] hover:brightness-90 disabled:opacity-50" disabled={busy} onClick={() => open(s.id)}>
                        Play
                      </button>
                      <button
                        className="bg-black/30 px-4 py-2 font-display text-lg font-bold uppercase hover:bg-black/45"
                        onClick={async () => {
                          if (!confirm(`Delete the save "${s.name}"? This can't be undone.`)) return;
                          await deleteSave(s.id);
                          forgetBackup(s.id);
                          refresh();
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </Tile>
                );
              })}
            </div>
          )}
          <CloudPanel localSaves={saves ?? []} onDownloaded={() => refresh()} />
        </main>
      </div>
    </div>
  );
}
