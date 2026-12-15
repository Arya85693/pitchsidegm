/**
 * Formation slots.
 *
 * Each formation is eleven slots. A slot has a position (what the player is asked to
 * play) and a base spot on the pitch in the team's own "attack frame":
 *   x: 0 = own goal line, 100 = opponent's goal line
 *   y: 0 = the team's left touchline, 100 = its right touchline
 * The base spot is the shape with the ball in the centre circle. The engine shifts it
 * every tick with the ball and the phase of play (see positions in engine.ts).
 */
import type { Formation, Position } from "../types";

export interface Slot {
  pos: Position;
  x: number;
  y: number;
}

const GK: Slot = { pos: "GK", x: 5, y: 50 };
const back4: Slot[] = [
  { pos: "LB", x: 26, y: 14 },
  { pos: "CB", x: 22, y: 38 },
  { pos: "CB", x: 22, y: 62 },
  { pos: "RB", x: 26, y: 86 },
];
const back3: Slot[] = [
  { pos: "CB", x: 22, y: 28 },
  { pos: "CB", x: 20, y: 50 },
  { pos: "CB", x: 22, y: 72 },
];

const wingBacks3: Slot[] = [
  { pos: "LWB", x: 48, y: 12 },
  { pos: "CM", x: 44, y: 38 },
  { pos: "CM", x: 44, y: 62 },
  { pos: "RWB", x: 48, y: 88 },
];
const back5: Slot[] = [
  { pos: "LWB", x: 32, y: 10 },
  { pos: "CB", x: 22, y: 30 },
  { pos: "CB", x: 20, y: 50 },
  { pos: "CB", x: 22, y: 70 },
  { pos: "RWB", x: 32, y: 90 },
];
const twoUpFront: Slot[] = [
  { pos: "ST", x: 73, y: 40 },
  { pos: "ST", x: 73, y: 60 },
];

/** Four at the back first, then three, then five: the order the Tactics tab shows them in. */
export const FORMATIONS: Record<Formation, Slot[]> = {
  "4-3-3": [
    GK, ...back4,
    { pos: "CM", x: 46, y: 30 },
    { pos: "DM", x: 39, y: 50 },
    { pos: "CM", x: 46, y: 70 },
    { pos: "LW", x: 68, y: 17 },
    { pos: "ST", x: 73, y: 50 },
    { pos: "RW", x: 68, y: 83 },
  ],
  "4-2-3-1": [
    GK, ...back4,
    { pos: "DM", x: 40, y: 38 },
    { pos: "DM", x: 40, y: 62 },
    { pos: "LW", x: 63, y: 17 },
    { pos: "AM", x: 61, y: 50 },
    { pos: "RW", x: 63, y: 83 },
    { pos: "ST", x: 75, y: 50 },
  ],
  "4-4-2": [
    GK, ...back4,
    { pos: "LM", x: 50, y: 15 },
    { pos: "CM", x: 45, y: 38 },
    { pos: "CM", x: 45, y: 62 },
    { pos: "RM", x: 50, y: 85 },
    { pos: "ST", x: 72, y: 40 },
    { pos: "ST", x: 72, y: 60 },
  ],
  "4-1-4-1": [
    GK, ...back4,
    { pos: "DM", x: 38, y: 50 },
    { pos: "LM", x: 52, y: 15 },
    { pos: "CM", x: 50, y: 38 },
    { pos: "CM", x: 50, y: 62 },
    { pos: "RM", x: 52, y: 85 },
    { pos: "ST", x: 74, y: 50 },
  ],
  // A 4-4-2 with one striker dropped in behind the other.
  "4-4-1-1": [
    GK, ...back4,
    { pos: "LM", x: 50, y: 15 },
    { pos: "CM", x: 45, y: 38 },
    { pos: "CM", x: 45, y: 62 },
    { pos: "RM", x: 50, y: 85 },
    { pos: "AM", x: 63, y: 50 },
    { pos: "ST", x: 75, y: 50 },
  ],
  // A flat three in the middle with wide men: compact, one up front.
  "4-5-1": [
    GK, ...back4,
    { pos: "LM", x: 50, y: 14 },
    { pos: "CM", x: 46, y: 33 },
    { pos: "CM", x: 43, y: 50 },
    { pos: "CM", x: 46, y: 67 },
    { pos: "RM", x: 50, y: 86 },
    { pos: "ST", x: 74, y: 50 },
  ],
  // The Christmas tree: three in midfield, two playmakers behind a striker.
  "4-3-2-1": [
    GK, ...back4,
    { pos: "CM", x: 45, y: 30 },
    { pos: "DM", x: 39, y: 50 },
    { pos: "CM", x: 45, y: 70 },
    { pos: "AM", x: 63, y: 36 },
    { pos: "AM", x: 63, y: 64 },
    { pos: "ST", x: 75, y: 50 },
  ],
  // The diamond: narrow, a holding midfielder and a playmaker, two strikers.
  "4-1-2-1-2": [
    GK, ...back4,
    { pos: "DM", x: 38, y: 50 },
    { pos: "CM", x: 47, y: 31 },
    { pos: "CM", x: 47, y: 69 },
    { pos: "AM", x: 60, y: 50 },
    ...twoUpFront,
  ],
  // Two holders, two attacking midfielders inside the wide channels, two strikers.
  "4-2-2-2": [
    GK, ...back4,
    { pos: "DM", x: 40, y: 38 },
    { pos: "DM", x: 40, y: 62 },
    { pos: "AM", x: 59, y: 24 },
    { pos: "AM", x: 59, y: 76 },
    ...twoUpFront,
  ],
  // All-out: two in midfield, wingers and two strikers.
  "4-2-4": [
    GK, ...back4,
    { pos: "CM", x: 44, y: 38 },
    { pos: "CM", x: 44, y: 62 },
    { pos: "LW", x: 68, y: 15 },
    { pos: "ST", x: 74, y: 40 },
    { pos: "ST", x: 74, y: 60 },
    { pos: "RW", x: 68, y: 85 },
  ],
  "3-5-2": [
    GK, ...back3,
    { pos: "LWB", x: 48, y: 10 },
    { pos: "CM", x: 46, y: 34 },
    { pos: "DM", x: 40, y: 50 },
    { pos: "CM", x: 46, y: 66 },
    { pos: "RWB", x: 48, y: 90 },
    { pos: "ST", x: 72, y: 40 },
    { pos: "ST", x: 72, y: 60 },
  ],
  "3-4-3": [
    GK, ...back3,
    { pos: "LWB", x: 48, y: 12 },
    { pos: "CM", x: 45, y: 38 },
    { pos: "CM", x: 45, y: 62 },
    { pos: "RWB", x: 48, y: 88 },
    { pos: "LW", x: 68, y: 20 },
    { pos: "ST", x: 73, y: 50 },
    { pos: "RW", x: 68, y: 80 },
  ],
  // Wing-backs, two playmakers inside behind one striker.
  "3-4-2-1": [
    GK, ...back3, ...wingBacks3,
    { pos: "AM", x: 61, y: 36 },
    { pos: "AM", x: 61, y: 64 },
    { pos: "ST", x: 74, y: 50 },
  ],
  // Wing-backs, a playmaker behind two strikers.
  "3-4-1-2": [
    GK, ...back3, ...wingBacks3,
    { pos: "AM", x: 60, y: 50 },
    ...twoUpFront,
  ],
  "5-3-2": [
    GK, ...back5,
    { pos: "CM", x: 45, y: 30 },
    { pos: "CM", x: 42, y: 50 },
    { pos: "CM", x: 45, y: 70 },
    { pos: "ST", x: 70, y: 40 },
    { pos: "ST", x: 70, y: 60 },
  ],
  // Deep and compact: five at the back, a flat four, one striker.
  "5-4-1": [
    GK, ...back5,
    { pos: "LM", x: 53, y: 15 },
    { pos: "CM", x: 46, y: 38 },
    { pos: "CM", x: 46, y: 62 },
    { pos: "RM", x: 53, y: 85 },
    { pos: "ST", x: 74, y: 50 },
  ],
};

export const FORMATION_NAMES = Object.keys(FORMATIONS) as Formation[];
