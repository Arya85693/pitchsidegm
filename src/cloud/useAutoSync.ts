/**
 * "Keep the cloud copy up to date": when the player has switched it on for this save
 * (Save page), upload after play moves the save on, at most every two minutes, and
 * once more when the tab is hidden (closing the laptop, switching apps on a phone).
 */
import { useEffect, useRef } from "react";
import type { GameWorld } from "../engine/world";
import { autoSyncKey, uploadWorld } from "./sync";
import { useCloud } from "./useCloud";

export const AUTO_SYNC_INTERVAL_MS = 2 * 60 * 1000;

export function useAutoSync(world: GameWorld | null): void {
  const { cloud, user } = useCloud();
  const lastUpload = useRef(0);
  const uploadedDate = useRef<string | null>(null);
  const latest = useRef(world);
  latest.current = world;

  useEffect(() => {
    if (!cloud || !user || !world) return;
    const enabled = () => localStorage.getItem(autoSyncKey(world.meta.id)) === "1";
    const push = (force: boolean) => {
      const w = latest.current;
      if (!w || !enabled() || uploadedDate.current === w.meta.date) return;
      if (!force && Date.now() - lastUpload.current < AUTO_SYNC_INTERVAL_MS) return;
      lastUpload.current = Date.now();
      uploadedDate.current = w.meta.date;
      uploadWorld(cloud, w).catch(() => {
        uploadedDate.current = null; // try again next time
      });
    };
    push(false);
    const timer = window.setInterval(() => push(false), AUTO_SYNC_INTERVAL_MS);
    const onHide = () => document.visibilityState === "hidden" && push(true);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [cloud, user, world?.meta.id, world?.meta.date]); // eslint-disable-line react-hooks/exhaustive-deps
}
