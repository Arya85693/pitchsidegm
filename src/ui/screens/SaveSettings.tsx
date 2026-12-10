/**
 * Save management: rename, export to a file, storage status.
 */
import { useEffect, useState } from "react";
import { exportSave, requestPersistentStorage } from "../../db/saves";
import { formatDate } from "../../engine/calendar";
import { useGame, useWorld } from "../../game/GameContext";
import { PageTitle, Panel } from "../components/bits";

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
        <Panel title="Details">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">Started</dt><dd>{world.meta.startMode === "live" ? "Live (point in time)" : "Start of season"}</dd>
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
