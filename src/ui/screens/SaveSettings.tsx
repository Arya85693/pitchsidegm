/**
 * Save management: rename, export to a file, cloud, delete, storage status. The save's name and
 * where it stands go in the banner; each action is a tile.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { exportSave, requestPersistentStorage } from "../../db/saves";
import { formatDate } from "../../engine/calendar";
import { LAST_SAVE_KEY, useGame, useWorld } from "../../game/GameContext";
import { Figure, Slab, Tile } from "../components/kit";
import type { CloudSaveRow } from "../../cloud/backend";
import { difficultyOf } from "../../engine/difficulty";
import { autoSyncKey, COMPARISON_TEXT, compareCopies, uploadWorld } from "../../cloud/sync";
import { useCloud } from "../../cloud/useCloud";
import type { GameWorld } from "../../engine/world";
import { setTipsOn, tipsOn } from "../components/Tip";
import { commentaryOn, setCommentaryOn } from "../commentary/player";
import { CAMERAS, matchCamera, matchView, setMatchCamera, setMatchView, webglOk, type CameraMode, type MatchView } from "../lib/matchView";

export function SaveScreen() {
  const world = useWorld();
  const { run } = useGame();
  const [name, setName] = useState(world.meta.name);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const club = world.clubs[world.meta.userClubId];

  useEffect(() => {
    requestPersistentStorage().then(setPersisted);
  }, []);

  const download = async () => {
    const blob = await exportSave(world);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${world.meta.name.replace(/[^\w-]+/g, "_")}.pitchside`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <Slab club={club} className="mb-6">
        <div data-tour="page" className="flex flex-wrap items-baseline gap-x-4 px-6 pt-4 sm:px-8">
          <h1 className="text-3xl uppercase leading-none tracking-wide sm:text-4xl">{world.meta.name}</h1>
          <p className="text-sm" style={{ color: "var(--slab-soft)" }}>{club.name}</p>
        </div>
        <div className="slab-split grid grid-cols-2 pb-5 pt-2 md:grid-cols-4">
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Today" value={formatDate(world.meta.date)} /></div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Seasons completed" value={world.history.length} /></div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Difficulty" value={difficultyOf(world).label} /></div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Started" value={world.meta.startMode === "live" ? "Live" : "Season start"} sub={world.meta.startMode === "live" ? "Point in time" : "Start of season"} /></div>
        </div>
      </Slab>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tile>
          <h2 className="mb-3 text-2xl">Name</h2>
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Save name" className="min-w-0 flex-1 rounded-[3px] border border-line-strong bg-raised px-3 py-2 font-display text-xl font-semibold" />
            <button className="btn btn-primary" onClick={() => run({ type: "rename", name })}>Rename</button>
          </div>
        </Tile>
        <Tile>
          <h2 className="text-2xl">Back up</h2>
          <p className="mb-3 mt-1 text-sm text-muted">
            Your save is stored in this browser and saved automatically after every action. Export it to a file to back it
            up or move it to another device, then use “Import save” on the title screen.
          </p>
          <button className="btn btn-primary" onClick={download}>Export save file</button>
        </Tile>
        <CloudSave world={world} />
        <Tile tone={persisted === false ? "warn" : "surface"}>
          <h2 className="text-2xl">Storage</h2>
          <p className="mt-1 font-display text-xl font-bold">{persisted === null ? "Checking…" : persisted ? "Permanent storage granted" : "Permanent storage not granted"}</p>
          <p className="text-sm opacity-80">{persisted === null ? "" : persisted ? "The browser won't clear this save to free space." : "Export backups now and then."}</p>
          <p className="mt-3 text-sm text-muted">World snapshot <span className="num font-semibold text-text">{formatDate(world.meta.worldVersion)}</span></p>
        </Tile>
        <MatchViewTile />
        <CommentaryTile />
        <TipsTile />
        <div className="lg:col-span-2"><DeleteSave world={world} /></div>
      </div>
    </div>
  );
}

/** How matches you watch are shown on this device: the 2D board or the 3D view, and the 3D camera. */
function MatchViewTile() {
  const [view, setView] = useState<MatchView>(() => matchView());
  const [cam, setCam] = useState<CameraMode>(() => matchCamera());
  const can3d = webglOk();
  return (
    <Tile>
      <h2 className="text-2xl">Match view</h2>
      <p className="mb-3 mt-1 text-sm text-muted">
        {can3d
          ? "How matches you watch start on this device. You can switch view and camera during a match too."
          : "This browser can't draw 3D, so matches are shown on the 2D board."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {(["2d", "3d"] as const).map((v) => (
          <button key={v} className={`btn ${view === v ? "btn-primary" : ""}`} aria-pressed={view === v} disabled={!can3d && v === "3d"}
            onClick={() => { setView(v); setMatchView(v); }}>
            {v === "2d" ? "2D board" : "3D view"}
          </button>
        ))}
        {can3d && (
          <label className="ml-auto flex items-center gap-1.5">
            <span className="label">Camera</span>
            <select className="rounded-md bg-raised border border-line-strong px-2 py-1 text-sm" value={cam} onChange={(e) => { const c = e.target.value as CameraMode; setCam(c); setMatchCamera(c); }}>
              {CAMERAS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
        )}
      </div>
    </Tile>
  );
}

/** Spoken commentary and the crowd in matches you watch, on this device. */
function CommentaryTile() {
  const [on, setOn] = useState(commentaryOn);
  return (
    <Tile>
      <h2 className="text-2xl">Commentary</h2>
      <p className="mb-3 mt-1 text-sm text-muted">Two commentators and the crowd in matches you watch, on this device. They need the sound on (the speaker in the top bar).</p>
      <div className="flex gap-2">
        {[true, false].map((v) => (
          <button key={String(v)} className={`btn ${on === v ? "btn-primary" : ""}`} aria-pressed={on === v} onClick={() => { setOn(v); setCommentaryOn(v); }}>
            {v ? "Commentary on" : "Commentary off"}
          </button>
        ))}
      </div>
    </Tile>
  );
}

/** First-visit tips on or off, on this device. */
function TipsTile() {
  const [on, setOn] = useState(tipsOn);
  return (
    <Tile>
      <h2 className="text-2xl">Tips</h2>
      <p className="mb-3 mt-1 text-sm text-muted">A short tip at the top of each screen the first time you open it, on this device.</p>
      <div className="flex gap-2">
        {[true, false].map((v) => (
          <button key={String(v)} className={`btn ${on === v ? "btn-primary" : ""}`} aria-pressed={on === v} onClick={() => { setOn(v); setTipsOn(v); }}>
            {v ? "Show tips" : "No tips"}
          </button>
        ))}
      </div>
    </Tile>
  );
}

/** Delete this save from the browser, after asking twice over: it can't be undone. */
function DeleteSave({ world }: { world: GameWorld }) {
  const { run } = useGame();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState(false);
  const id = world.meta.id;

  const remove = async () => {
    setWorking(true);
    // Forget it first, so nothing reopens it while it is being deleted.
    localStorage.removeItem(LAST_SAVE_KEY);
    localStorage.removeItem(autoSyncKey(id));
    localStorage.removeItem(`pitchsidegm:tips:${id}`);
    await run({ type: "deleteOpen" });
    navigate("/", { replace: true });
  };

  return (
    <Tile tone={confirming ? "neg" : "surface"} className="tile-cut">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl">Delete save</h2>
          <p className="text-sm text-muted">Removes this save from this browser for good. Exported save files and any copy in the cloud are kept.</p>
        </div>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">Delete “{world.meta.name}”? This can't be undone.</span>
            <button className="btn border-neg bg-neg/25 text-text hover:bg-neg/40" disabled={working} onClick={remove}>
              {working ? "Deleting…" : "Yes, delete it"}
            </button>
            <button className="btn" disabled={working} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        ) : (
          <button className="btn border-neg text-neg hover:bg-neg/15" onClick={() => setConfirming(true)}>Delete this save</button>
        )}
      </div>
    </Tile>
  );
}

/** Phase 13: upload this save to the cloud, and keep it up to date automatically. */
function CloudSave({ world }: { world: GameWorld }) {
  const { cloud, user, ready } = useCloud();
  const [row, setRow] = useState<CloudSaveRow | null | undefined>(undefined);
  const [auto, setAuto] = useState(() => localStorage.getItem(autoSyncKey(world.meta.id)) === "1");
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!cloud || !user) return;
    cloud.list().then((rows) => setRow(rows.find((r) => r.saveId === world.meta.id) ?? null)).catch(() => setRow(null));
  }, [cloud, user, world.meta.id]);

  if (!ready) return null;
  if (!cloud) {
    return (
      <Tile>
        <h2 className="text-2xl">Cloud</h2>
        <p className="mt-1 text-sm text-muted">Cloud saves aren't switched on for this site. Use “Export save file” to move a save between devices.</p>
      </Tile>
    );
  }
  if (!user) {
    return (
      <Tile>
        <h2 className="text-2xl">Cloud</h2>
        <p className="mt-1 text-sm text-muted">Sign in under “Cloud saves” on the title screen to keep this save in the cloud and continue it on another device.</p>
      </Tile>
    );
  }

  const upload = async () => {
    setWorking(true);
    setMessage(null);
    try {
      setRow(await uploadWorld(cloud, world));
      setMessage("Uploaded.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setWorking(false);
    }
  };
  const toggle = (on: boolean) => {
    setAuto(on);
    if (on) localStorage.setItem(autoSyncKey(world.meta.id), "1");
    else localStorage.removeItem(autoSyncKey(world.meta.id));
  };
  const state = row === undefined ? null : compareCopies(world.meta, row);

  return (
    <Tile>
      <h2 className="text-2xl">Cloud</h2>
      <p className="mt-1 font-display text-xl font-bold">{state === null ? "Checking the cloud…" : COMPARISON_TEXT[state]}</p>
      {row && <p className="text-sm text-muted">Cloud copy from {formatDate(row.gameDate)}, {(row.sizeBytes / 1e6).toFixed(1)} MB</p>}
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <button className="btn btn-primary" disabled={working} onClick={upload}>{working ? "Uploading…" : "Upload to cloud"}</button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={(e) => toggle(e.target.checked)} />
          Keep the cloud copy up to date automatically
        </label>
      </div>
      {message && <p className="mt-3 text-sm text-muted">{message}</p>}
    </Tile>
  );
}
