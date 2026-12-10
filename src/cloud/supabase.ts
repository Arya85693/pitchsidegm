/**
 * The real cloud: Supabase (free tier). Set up once with supabase/migrations/*.sql, then
 * give the site its project URL and public "anon" key as VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY (in .env.local, or in Vercel's environment settings).
 *
 * - Sign-in: Supabase emails a one-click link (no passwords to store or forget).
 * - The list of saves: the `cloud_saves` table, one row per save.
 * - The saves themselves: compressed files in the private `saves` storage bucket, at
 *   `<user id>/<save id>.pitchside`.
 * Row-level security means each user can only ever read and write their own rows and files,
 * even though the anon key is public.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CloudBackend, CloudSaveRow, CloudUser } from "./backend";

const BUCKET = "saves";
const TABLE = "cloud_saves";

interface DbRow {
  save_id: string;
  name: string;
  club_id: string;
  club_name: string;
  season: string;
  game_date: string;
  start_mode: string;
  size_bytes: number;
  updated_at: string;
}

const fromDb = (r: DbRow): CloudSaveRow => ({
  saveId: r.save_id, name: r.name, clubId: r.club_id, clubName: r.club_name, season: r.season,
  gameDate: r.game_date, startMode: r.start_mode, sizeBytes: r.size_bytes, updatedAt: r.updated_at,
});

export async function supabaseBackend(url: string, anonKey: string): Promise<CloudBackend> {
  // Loaded only when cloud saves are switched on, so the game itself stays small.
  const { createClient } = await import("@supabase/supabase-js");
  const client: SupabaseClient = createClient(url, anonKey, {
    auth: { persistSession: true, detectSessionInUrl: true, flowType: "pkce" },
  });

  const userOf = (u: { id: string; email?: string } | null | undefined): CloudUser | null =>
    u ? { id: u.id, email: u.email ?? "" } : null;
  const me = async (): Promise<CloudUser> => {
    const { data } = await client.auth.getSession();
    const u = userOf(data.session?.user);
    if (!u) throw new Error("Not signed in.");
    return u;
  };
  const path = (userId: string, saveId: string) => `${userId}/${saveId}.pitchside`;
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };

  return {
    label: "Supabase",
    async currentUser() {
      const { data } = await client.auth.getSession();
      return userOf(data.session?.user);
    },
    async signIn(email) {
      // The link brings the player back to the title screen of this same site.
      const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: `${location.origin}/` } });
      fail("Sign-in", error);
    },
    async signOut() {
      await client.auth.signOut();
    },
    onChange(listener) {
      const { data } = client.auth.onAuthStateChange((_event, session) => listener(userOf(session?.user)));
      return () => data.subscription.unsubscribe();
    },
    async list() {
      const { data, error } = await client.from(TABLE).select("*").order("updated_at", { ascending: false });
      fail("Listing cloud saves", error);
      return ((data ?? []) as DbRow[]).map(fromDb);
    },
    async upload(row, file) {
      const u = await me();
      const up = await client.storage.from(BUCKET).upload(path(u.id, row.saveId), file, { upsert: true, contentType: "application/gzip" });
      fail("Uploading the save", up.error);
      const { error } = await client.from(TABLE).upsert({
        user_id: u.id, save_id: row.saveId, name: row.name, club_id: row.clubId, club_name: row.clubName,
        season: row.season, game_date: row.gameDate, start_mode: row.startMode, size_bytes: row.sizeBytes,
        updated_at: row.updatedAt,
      }, { onConflict: "user_id,save_id" });
      fail("Saving the cloud list", error);
    },
    async download(saveId) {
      const u = await me();
      const { data, error } = await client.storage.from(BUCKET).download(path(u.id, saveId));
      fail("Downloading the save", error);
      return data as Blob;
    },
    async remove(saveId) {
      const u = await me();
      const st = await client.storage.from(BUCKET).remove([path(u.id, saveId)]);
      fail("Deleting the save file", st.error);
      const { error } = await client.from(TABLE).delete().eq("save_id", saveId);
      fail("Deleting from the cloud list", error);
    },
  };
}
