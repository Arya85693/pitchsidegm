/**
 * Save management: list, load, write, delete, export to a file and import from one.
 */
import type { GameWorld } from "../engine/world";
import { db, type SaveIndexRow } from "./db";

export async function listSaves(): Promise<SaveIndexRow[]> {
  return db.saveIndex.orderBy("updatedAt").reverse().toArray();
}

export async function loadWorld(id: string): Promise<GameWorld | undefined> {
  return (await db.worlds.get(id))?.world;
}

export async function writeWorld(world: GameWorld): Promise<void> {
  const club = world.clubs[world.meta.userClubId];
  await db.transaction("rw", db.saveIndex, db.worlds, async () => {
    await db.worlds.put({ id: world.meta.id, world });
    await db.saveIndex.put({
      id: world.meta.id,
      name: world.meta.name,
      clubId: world.meta.userClubId,
      clubName: club?.name ?? "",
      season: world.meta.season,
      date: world.meta.date,
      startMode: world.meta.startMode,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function deleteSave(id: string): Promise<void> {
  await db.transaction("rw", db.saveIndex, db.worlds, async () => {
    await db.worlds.delete(id);
    await db.saveIndex.delete(id);
  });
}

/**
 * Ask the browser to keep our data permanently, so it isn't cleared when the device
 * runs low on space. Browsers may decide silently; the result says whether it worked.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}

const FILE_MAGIC = "pitchsidegm-save";

/** Export a save as a gzip-compressed JSON file (.pitchside). */
export async function exportSave(world: GameWorld): Promise<Blob> {
  const json = JSON.stringify({ format: FILE_MAGIC, version: 1, world });
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

/** Read a .pitchside file back into a world. A save with the same id is overwritten. */
export async function importSave(file: Blob): Promise<GameWorld> {
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  const text = await new Response(stream).text();
  const parsed = JSON.parse(text) as { format?: string; world?: GameWorld };
  if (parsed.format !== FILE_MAGIC || !parsed.world?.meta) throw new Error("This file is not a PitchsideGM save.");
  await writeWorld(parsed.world);
  return parsed.world;
}
