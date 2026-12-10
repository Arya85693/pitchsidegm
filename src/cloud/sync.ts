/**
 * Cloud sync logic: which cloud to use, turning a save into a cloud row, uploading,
 * downloading, and comparing a cloud copy with the one on this device.
 *
 * There is no automatic merging. A save is one story, so two copies can't be combined;
 * the player decides which one to keep, and the game shows which is further along.
 */
import { decodeSave, encodeSave } from "../db/encoding";
import type { GameWorld } from "../engine/world";
import { httpBackend, type CloudBackend, type CloudSaveRow } from "./backend";

/** localStorage key that points the game at a test cloud server (browser tests only). */
export const TEST_CLOUD_KEY = "pitchsidegm:testCloud";

let backendPromise: Promise<CloudBackend | null> | null = null;

/**
 * The cloud this site uses, or null when cloud saves aren't set up (no Supabase keys).
 * The game works fully without it: saves stay in the browser and can be exported.
 */
export function getCloud(): Promise<CloudBackend | null> {
  if (backendPromise) return backendPromise;
  backendPromise = (async () => {
    const test = typeof localStorage !== "undefined" ? localStorage.getItem(TEST_CLOUD_KEY) : null;
    if (test) return httpBackend(test);
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    if (!url || !key) return null;
    const { supabaseBackend } = await import("./supabase");
    return supabaseBackend(url, key);
  })();
  return backendPromise;
}

export function cloudRow(world: GameWorld, sizeBytes: number, now = new Date()): CloudSaveRow {
  return {
    saveId: world.meta.id,
    name: world.meta.name,
    clubId: world.meta.userClubId,
    clubName: world.clubs[world.meta.userClubId]?.name ?? "",
    season: world.meta.season,
    gameDate: world.meta.date,
    startMode: world.meta.startMode,
    sizeBytes,
    updatedAt: now.toISOString(),
  };
}

/** Compress and upload a save. Returns the row that was stored. */
export async function uploadWorld(cloud: CloudBackend, world: GameWorld): Promise<CloudSaveRow> {
  const file = await encodeSave(world);
  const row = cloudRow(world, file.size);
  await cloud.upload(row, file);
  return row;
}

/** Download a cloud save and read it back into a world (not yet stored on this device). */
export async function downloadWorld(cloud: CloudBackend, saveId: string): Promise<GameWorld> {
  return decodeSave(await cloud.download(saveId));
}

export type Comparison = "only-cloud" | "only-here" | "same" | "cloud-ahead" | "here-ahead";

/**
 * Which copy is further along, by in-game date. The date is what matters to a player
 * ("I've played to March on my laptop"), and it only ever moves forward within a save.
 */
export function compareCopies(here: { date: string } | null | undefined, cloud: { gameDate: string } | null | undefined): Comparison {
  if (!cloud) return "only-here";
  if (!here) return "only-cloud";
  if (here.date === cloud.gameDate) return "same";
  return cloud.gameDate > here.date ? "cloud-ahead" : "here-ahead";
}

export const COMPARISON_TEXT: Record<Comparison, string> = {
  "only-cloud": "Not on this device",
  "only-here": "Not in the cloud",
  same: "Up to date on this device",
  "cloud-ahead": "Cloud copy is further ahead",
  "here-ahead": "This device is further ahead",
};

/** Per-save "keep the cloud copy up to date" switch, remembered in this browser. */
export const autoSyncKey = (saveId: string) => `pitchsidegm:autoSync:${saveId}`;
