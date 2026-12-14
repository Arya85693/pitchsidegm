/**
 * Saves live in IndexedDB, the database built into every browser.
 *
 * Two tables:
 * - saveIndex: one small row per save (name, club, season, date). The save list reads
 *   only this, so it stays fast however big the saves get.
 * - worlds: the full GameWorld for each save, stored as one object.
 *
 * Dexie is a thin wrapper that gives IndexedDB a promise-based API.
 */
import Dexie, { type Table } from "dexie";
import type { GameWorld } from "../engine/world";

export interface SaveIndexRow {
  id: string;
  name: string;
  clubId: string;
  clubName: string;
  season: string;
  date: string;
  startMode: string;
  /** Easy, normal or hard; older saves have none (normal). */
  difficulty?: string;
  updatedAt: string;
}

export interface WorldRow {
  id: string;
  world: GameWorld;
}

class PitchsideDb extends Dexie {
  saveIndex!: Table<SaveIndexRow, string>;
  worlds!: Table<WorldRow, string>;

  constructor() {
    super("pitchsidegm");
    this.version(1).stores({
      saveIndex: "id, updatedAt",
      worlds: "id",
    });
  }
}

export const db = new PitchsideDb();
