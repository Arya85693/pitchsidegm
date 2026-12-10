/**
 * The save file format, shared by .pitchside exports and cloud saves (Phase 13):
 * gzip-compressed JSON with a format marker. Kept apart from the IndexedDB code so it
 * also runs in Node (tests, scripts).
 */
import type { GameWorld } from "../engine/world";

const FILE_MAGIC = "pitchsidegm-save";

/**
 * A save as a gzip-compressed JSON file. The same bytes are used for the .pitchside
 * export file and for cloud saves (Phase 13), so either can be read back the same way.
 */
export async function encodeSave(world: GameWorld): Promise<Blob> {
  const json = JSON.stringify({ format: FILE_MAGIC, version: 1, world });
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).blob();
}

/** Read encoded save bytes back into a world, checking they really are a PitchsideGM save. */
export async function decodeSave(file: Blob): Promise<GameWorld> {
  const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
  const text = await new Response(stream).text();
  const parsed = JSON.parse(text) as { format?: string; world?: GameWorld };
  if (parsed.format !== FILE_MAGIC || !parsed.world?.meta) throw new Error("This file is not a PitchsideGM save.");
  return parsed.world;
}
