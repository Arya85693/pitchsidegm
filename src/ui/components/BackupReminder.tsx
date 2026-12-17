/**
 * On Home after a season ends: back the save up to a file, since clearing the browser's data
 * would delete it (lib/backup.ts decides when).
 */
import { useState } from "react";
import { useWorld } from "../../game/GameContext";
import { downloadBackup, shouldRemind, snoozeBackup } from "../lib/backup";
import { Tile } from "./kit";

export function BackupReminder() {
  const world = useWorld();
  const [state, setState] = useState<"ask" | "done" | "hidden">(() => (shouldRemind(world) ? "ask" : "hidden"));
  if (state === "hidden") return null;
  if (state === "done") {
    return (
      <Tile tone="pos">
        <p className="font-semibold">Backed up. Keep the file somewhere safe; Import save on the title screen loads it again.</p>
      </Tile>
    );
  }
  const season = world.history[world.history.length - 1]?.season;
  return (
    <Tile tone="warn">
      <h2 className="text-2xl">Back up your save</h2>
      <p className="mt-1 text-sm">
        {season ? `The ${season} season is over. ` : ""}Your save is kept only in this browser, and clearing the browser's
        data deletes it. Download a backup file you can load again any time.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn btn-primary" onClick={async () => { await downloadBackup(world); setState("done"); }}>
          Download backup
        </button>
        <button className="btn" onClick={() => { snoozeBackup(world); setState("hidden"); }}>Not now</button>
      </div>
    </Tile>
  );
}
