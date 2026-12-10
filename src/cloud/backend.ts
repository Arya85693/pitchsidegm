/**
 * Phase 13: cloud saves.
 *
 * The game talks to "a cloud" through this small interface, so the sync logic doesn't
 * care where saves go. Three implementations:
 *   - supabaseBackend (supabase.ts): the real one. Email sign-in, a `cloud_saves` table
 *     for the list, and a private storage bucket for the compressed save files.
 *   - memoryBackend: in memory, for unit tests.
 *   - httpBackend: a tiny REST server, used by the browser test that plays a save on
 *     two "devices" (two browser profiles) without a real Supabase project.
 */

export interface CloudUser {
  id: string;
  email: string;
}

/** One save in the cloud: enough to list it without downloading it. */
export interface CloudSaveRow {
  saveId: string;
  name: string;
  clubId: string;
  clubName: string;
  season: string;
  /** The save's in-game date: how far it has got. */
  gameDate: string;
  startMode: string;
  sizeBytes: number;
  /** When it was uploaded (real time, ISO). */
  updatedAt: string;
}

export interface CloudBackend {
  /** Short name for messages ("Supabase", "test server"). */
  readonly label: string;
  currentUser(): Promise<CloudUser | null>;
  /** Start sign-in: Supabase emails a one-click link. */
  signIn(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Called when the user signs in or out (for example after following the email link). */
  onChange(listener: (user: CloudUser | null) => void): () => void;
  list(): Promise<CloudSaveRow[]>;
  upload(row: CloudSaveRow, file: Blob): Promise<void>;
  download(saveId: string): Promise<Blob>;
  remove(saveId: string): Promise<void>;
}

/** In-memory cloud for tests. `shared` lets two "devices" use the same cloud. */
export function memoryBackend(shared = new Map<string, { row: CloudSaveRow; file: Blob }>()): CloudBackend {
  let user: CloudUser | null = null;
  const listeners = new Set<(u: CloudUser | null) => void>();
  const need = () => {
    if (!user) throw new Error("Not signed in.");
  };
  return {
    label: "memory",
    async currentUser() { return user; },
    async signIn(email) {
      user = { id: `u-${email}`, email };
      listeners.forEach((l) => l(user));
    },
    async signOut() {
      user = null;
      listeners.forEach((l) => l(null));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async list() {
      need();
      return [...shared.values()].map((x) => x.row).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async upload(row, file) {
      need();
      shared.set(row.saveId, { row, file });
    },
    async download(saveId) {
      need();
      const hit = shared.get(saveId);
      if (!hit) throw new Error("That save is not in the cloud.");
      return hit.file;
    },
    async remove(saveId) {
      need();
      shared.delete(saveId);
    },
  };
}

/**
 * A plain REST cloud: GET /saves, PUT /saves/:id (file body, row in the x-row header),
 * GET /saves/:id, DELETE /saves/:id. Signing in only remembers the email in this browser.
 * Used by scripts/ui-cloud.ts, which answers these requests itself.
 */
export function httpBackend(baseUrl: string): CloudBackend {
  const KEY = "pitchsidegm:testCloudUser";
  const listeners = new Set<(u: CloudUser | null) => void>();
  const user = (): CloudUser | null => {
    const email = localStorage.getItem(KEY);
    return email ? { id: `u-${email}`, email } : null;
  };
  const call = async (path: string, init?: RequestInit) => {
    const u = user();
    if (!u) throw new Error("Not signed in.");
    const res = await fetch(`${baseUrl}${path}`, { ...init, headers: { ...(init?.headers ?? {}), "x-user": u.id } });
    if (!res.ok) throw new Error(`Cloud request failed (${res.status}).`);
    return res;
  };
  return {
    label: "test server",
    async currentUser() { return user(); },
    async signIn(email) {
      localStorage.setItem(KEY, email);
      listeners.forEach((l) => l(user()));
    },
    async signOut() {
      localStorage.removeItem(KEY);
      listeners.forEach((l) => l(null));
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async list() { return (await call("/saves")).json(); },
    async upload(row, file) {
      await call(`/saves/${encodeURIComponent(row.saveId)}`, {
        method: "PUT",
        body: file,
        headers: { "x-row": encodeURIComponent(JSON.stringify(row)) },
      });
    },
    async download(saveId) { return (await call(`/saves/${encodeURIComponent(saveId)}`)).blob(); },
    async remove(saveId) { await call(`/saves/${encodeURIComponent(saveId)}`, { method: "DELETE" }); },
  };
}
