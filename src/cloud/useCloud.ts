/**
 * React access to the cloud: the backend (null when cloud saves aren't set up on this
 * site) and the signed-in user, kept current as the player signs in and out.
 */
import { useEffect, useState } from "react";
import type { CloudBackend, CloudUser } from "./backend";
import { getCloud } from "./sync";

export function useCloud(): { cloud: CloudBackend | null; user: CloudUser | null; ready: boolean } {
  const [cloud, setCloud] = useState<CloudBackend | null>(null);
  const [user, setUser] = useState<CloudUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = () => {};
    let alive = true;
    getCloud()
      .then(async (c) => {
        if (!alive) return;
        setCloud(c);
        if (c) {
          setUser(await c.currentUser());
          stop = c.onChange(setUser);
        }
      })
      .catch(() => setCloud(null))
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
      stop();
    };
  }, []);

  return { cloud, user, ready };
}
