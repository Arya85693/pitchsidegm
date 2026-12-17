/**
 * Backups of a save to a file, and when to remind the player to make one. A save lives only in
 * this browser: clearing the browser's data deletes it, and a site can't see that coming. So
 * after each season the game asks for a backup, unless one was made since or the save is
 * already kept in the cloud automatically. What was backed up is remembered on this device.
 */
import { exportSave } from "../../db/saves";
import { autoSyncKey } from "../../cloud/sync";
import type { GameWorld } from "../../engine/world";

export interface BackupMark {
  /** Seasons completed in the save when it was backed up. */
  seasons: number;
  /** The game date of the backed-up save. */
  date: string;
}

export const backupKey = (saveId: string) => `pitchsidegm:backup:${saveId}`;
export const backupSnoozeKey = (saveId: string) => `pitchsidegm:backupSnooze:${saveId}`;

export function lastBackup(saveId: string): BackupMark | null {
  try {
    const raw = localStorage.getItem(backupKey(saveId));
    return raw ? (JSON.parse(raw) as BackupMark) : null;
  } catch {
    return null;
  }
}

/**
 * Whether to ask for a backup: a season has ended since the last backup (or there has never
 * been one), the player hasn't said "Not now" since that season ended, and the cloud doesn't
 * already keep the save up to date.
 */
export function needsBackup(seasonsDone: number, last: BackupMark | null, snoozedAt: number, autoSync: boolean): boolean {
  if (autoSync || seasonsDone === 0) return false;
  if (last && last.seasons >= seasonsDone) return false;
  return snoozedAt < seasonsDone;
}

export function shouldRemind(world: GameWorld): boolean {
  const id = world.meta.id;
  return needsBackup(
    world.history.length,
    lastBackup(id),
    Number(localStorage.getItem(backupSnoozeKey(id)) ?? -1),
    localStorage.getItem(autoSyncKey(id)) === "1",
  );
}

/** "Not now": no reminder again until the next season ends. */
export function snoozeBackup(world: GameWorld): void {
  localStorage.setItem(backupSnoozeKey(world.meta.id), String(world.history.length));
}

/** Download the save as a .pitchside file and remember it was backed up. */
export async function downloadBackup(world: GameWorld): Promise<void> {
  const blob = await exportSave(world);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${world.meta.name.replace(/[^\w-]+/g, "_")}.pitchside`;
  a.click();
  URL.revokeObjectURL(url);
  const mark: BackupMark = { seasons: world.history.length, date: world.meta.date };
  localStorage.setItem(backupKey(world.meta.id), JSON.stringify(mark));
}

/** Forget this save's backup notes (when the save is deleted). */
export function forgetBackup(saveId: string): void {
  localStorage.removeItem(backupKey(saveId));
  localStorage.removeItem(backupSnoozeKey(saveId));
}
