/**
 * Save management: rename, export to a file, cloud, delete, storage status.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { exportSave, requestPersistentStorage } from "../../db/saves";
import { formatDate } from "../../engine/calendar";
import { LAST_SAVE_KEY, useGame, useWorld } from "../../game/GameContext";
import { PageTitle, Panel } from "../components/bits";
import type { CloudSaveRow } from "../../cloud/backend";
import { difficultyOf } from "../../engine/difficulty";
import { autoSyncKey, COMPARISON_TEXT, compareCopies, uploadWorld } from "../../cloud/sync";
import { useCloud } from "../../cloud/useCloud";
import type { GameWorld } from "../../engine/world";

export function SaveScreen() {
  const world = useWorld();
  const { run } = useGame();
  const [name, setName] = useState(world.meta.name);
  const [persisted, setPersisted] = useState<boolean | null>(null);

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
    <div className="max-w-3xl">
      <PageTitle kicker="Save" title={world.meta.name} />
      <div className="grid gap-5">
        <Panel title="Name">
          <div className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} className="flex-1 rounded-md bg-raised border border-line-strong px-3 py-2" />
            <button className="btn btn-primary" onClick={() => run({ type: "rename", name })}>Rename</button>
          </div>
        </Panel>
        <Panel title="Back up">
          <p className="text-sm text-muted mb-3">
            Your save is stored in this browser and saved automatically after every action. Export it to a file to back it
            up or move it to another device, then use “Import save” on the title screen.
          </p>
          <button className="btn btn-primary" onClick={download}>Export save file</button>
        </Panel>
        <CloudSave world={world} />
        <DeleteSave world={world} />
        <Panel title="Details">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">Started</dt><dd>{world.meta.startMode === "live" ? "Live (point in time)" : "Start of season"}</dd>
            <dt className="text-muted">Difficulty</dt><dd>{difficultyOf(world).label}</dd>
            <dt className="text-muted">World snapshot</dt><dd className="num">{formatDate(world.meta.worldVersion)}</dd>
            <dt className="text-muted">Current date</dt><dd className="num">{formatDate(world.meta.date)}</dd>
            <dt className="text-muted">Seasons completed</dt><dd className="num">{world.history.length}</dd>
            <dt className="text-muted">Permanent storage</dt>
            <dd>{persisted === null ? "Checking…" : persisted ? "Granted: the browser won't clear this save to free space" : "Not granted: export backups now and then"}</dd>
          </dl>
        </Panel>
      </div>
    </div>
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
    <Panel title="Delete save">
      <p className="text-sm text-muted mb-3">
        Removes this save from this browser for good. Exported save files and any copy in the cloud are kept.
      </p>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-semibold">Delete “{world.meta.name}”? This can't be undone.</span>
          <button className="btn border-neg bg-neg/15 text-neg hover:bg-neg/25" disabled={working} onClick={remove}>
            {working ? "Deleting…" : "Yes, delete it"}
          </button>
          <button className="btn" disabled={working} onClick={() => setConfirming(false)}>Cancel</button>
        </div>
      ) : (
        <button className="btn border-neg text-neg hover:bg-neg/15" onClick={() => setConfirming(true)}>Delete this save</button>
      )}
    </Panel>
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
      <Panel title="Cloud">
        <p className="text-sm text-muted">Cloud saves aren't switched on for this site. Use “Export save file” to move a save between devices.</p>
      </Panel>
    );
  }
  if (!user) {
    return (
      <Panel title="Cloud">
        <p className="text-sm text-muted">Sign in under “Cloud saves” on the title screen to keep this save in the cloud and continue it on another device.</p>
      </Panel>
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
    <Panel title="Cloud">
      <p className="text-sm text-muted mb-3">
        {state === null ? "Checking the cloud…" : COMPARISON_TEXT[state]}
        {row ? ` · cloud copy from ${formatDate(row.gameDate)}, ${(row.sizeBytes / 1e6).toFixed(1)} MB` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <button className="btn btn-primary" disabled={working} onClick={upload}>{working ? "Uploading…" : "Upload to cloud"}</button>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={auto} onChange={(e) => toggle(e.target.checked)} />
          Keep the cloud copy up to date automatically
        </label>
      </div>
      {message && <p className="mt-3 text-sm text-muted">{message}</p>}
    </Panel>
  );
}
