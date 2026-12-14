/**
 * React side of the simulation worker. Holds the latest world the worker sent back,
 * and exposes `run(command)` to every screen through `useGame()`.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { GameWorld } from "../engine/world";
import type { Command, Envelope, Reply } from "./protocol";

interface GameApi {
  world: GameWorld | null;
  busy: boolean;
  /** Game date the worker has reached during a long simulation. */
  progressDate: string | null;
  error: string | null;
  clearError: () => void;
  run: (command: Command) => Promise<GameWorld | null>;
  /** Stop the simulation in progress after the day it is playing. */
  stop: () => void;
}

const GameCtx = createContext<GameApi | null>(null);

/** localStorage key holding the id of the save played most recently. */
export const LAST_SAVE_KEY = "pitchsidegm:lastSave";

export function GameProvider({ children }: { children: ReactNode }) {
  const workerRef = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, { resolve: (w: GameWorld | null) => void; reject: (e: Error) => void }>());
  const nextId = useRef(1);
  const [world, setWorld] = useState<GameWorld | null>(null);
  const [busy, setBusy] = useState(false);
  const [progressDate, setProgressDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The worker is started on first use rather than in an effect: React runs child effects
  // before parent ones, so a page opened directly (say /player/123 after a refresh) asks
  // to load its save before an effect here would have created the worker. The provider
  // lives as long as the page, so the worker is never terminated by hand.
  const getWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const reply = event.data;
      if (reply.type === "progress") {
        setProgressDate(reply.date);
        return;
      }
      // A long simulation sends the world so far: the screens follow along.
      if (reply.type === "snapshot") {
        setWorld(reply.world);
        setProgressDate(reply.world.meta.date);
        return;
      }
      const waiter = pending.current.get(reply.requestId);
      pending.current.delete(reply.requestId);
      if (pending.current.size === 0) {
        setBusy(false);
        setProgressDate(null);
      }
      if (reply.type === "world") {
        setWorld(reply.world);
        if (reply.world) localStorage.setItem(LAST_SAVE_KEY, reply.world.meta.id);
        waiter?.resolve(reply.world);
      } else {
        setError(reply.message);
        waiter?.reject(new Error(reply.message));
      }
    };
    return worker;
  }, []);

  const run = useCallback(
    (command: Command) => {
      const worker = getWorker();
      const requestId = nextId.current++;
      // Shortlisting shows at once and doesn't bring up the simulation bar: the save catches up behind it.
      if (command.type === "toggleShortlist") {
        const id = command.playerId;
        setWorld((w) => {
          if (!w) return w;
          const list = w.shortlist ?? [];
          return { ...w, shortlist: list.includes(id) ? list.filter((x) => x !== id) : [...list, id] };
        });
      } else {
        setBusy(true);
      }
      return new Promise<GameWorld | null>((resolve, reject) => {
        pending.current.set(requestId, { resolve, reject });
        const envelope: Envelope = { requestId, command };
        worker.postMessage(envelope);
      });
    },
    [getWorker],
  );

  const stop = useCallback(() => {
    workerRef.current?.postMessage({ requestId: 0, command: { type: "stop" } } satisfies Envelope);
  }, []);

  const api = useMemo<GameApi>(
    () => ({ world, busy, progressDate, error, clearError: () => setError(null), run, stop }),
    [world, busy, progressDate, error, run, stop],
  );
  return <GameCtx.Provider value={api}>{children}</GameCtx.Provider>;
}

export function useGame(): GameApi {
  const ctx = useContext(GameCtx);
  if (!ctx) throw new Error("useGame must be used inside GameProvider");
  return ctx;
}

/** The open world. Screens under the game layout can rely on it being there. */
export function useWorld(): GameWorld {
  const { world } = useGame();
  if (!world) throw new Error("No save is open");
  return world;
}
