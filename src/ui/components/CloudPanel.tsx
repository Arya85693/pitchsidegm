/**
 * Title screen: cloud saves (Phase 13). Sign in with an emailed link, see the saves in
 * the cloud, and bring one onto this device. Hidden when the site has no cloud set up.
 */
import { useEffect, useState } from "react";
import type { SaveIndexRow } from "../../db/db";
import { writeWorld } from "../../db/saves";
import type { CloudSaveRow } from "../../cloud/backend";
import { COMPARISON_TEXT, compareCopies, downloadWorld } from "../../cloud/sync";
import { useCloud } from "../../cloud/useCloud";
import { formatDate } from "../../engine/calendar";

export function CloudPanel({ localSaves, onDownloaded }: { localSaves: SaveIndexRow[]; onDownloaded: (saveId: string) => void }) {
  const { cloud, user, ready } = useCloud();
  const [rows, setRows] = useState<CloudSaveRow[] | null>(null);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  const refresh = () => {
    if (!cloud || !user) return;
    cloud.list().then(setRows).catch((e) => setMessage(e instanceof Error ? e.message : "Couldn't reach the cloud."));
  };
  useEffect(refresh, [cloud, user]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || !cloud) return null;

  const signIn = async () => {
    if (!email.includes("@")) return setMessage("Enter your email address.");
    setWorking("signin");
    try {
      await cloud.signIn(email.trim());
      setMessage(cloud.label === "Supabase" ? `Check ${email.trim()} for a sign-in link. Open it on this device.` : null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setWorking(null);
    }
  };

  const bringHere = async (row: CloudSaveRow) => {
    const local = localSaves.find((s) => s.id === row.saveId);
    if (compareCopies(local, row) === "here-ahead"
      && !confirm(`This device's copy of "${row.name}" is further ahead (${formatDate(local!.date)}). Replace it with the cloud copy (${formatDate(row.gameDate)})?`)) return;
    setWorking(row.saveId);
    try {
      const world = await downloadWorld(cloud, row.saveId);
      await writeWorld(world);
      setMessage(`"${row.name}" is now on this device.`);
      onDownloaded(row.saveId);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setWorking(null);
    }
  };

  const remove = async (row: CloudSaveRow) => {
    if (!confirm(`Delete the cloud copy of "${row.name}"? Copies on your devices are kept.`)) return;
    await cloud.remove(row.saveId);
    refresh();
  };

  return (
    <section className="mt-10" aria-label="Cloud saves">
      <div className="flex items-baseline justify-between gap-4 mb-4 flex-wrap">
        <h2 className="text-2xl uppercase tracking-wide">Cloud saves</h2>
        {user && (
          <p className="text-sm text-muted">
            Signed in as <span className="text-text">{user.email}</span>{" "}
            <button className="underline hover:text-accent ml-2" onClick={() => cloud.signOut()}>Sign out</button>
          </p>
        )}
      </div>

      {!user ? (
        <div className="card p-5 max-w-2xl">
          <p className="text-sm text-muted mb-3">
            Sign in to keep your saves in the cloud and carry on from another computer or your phone. No password: we
            email you a link.
          </p>
          <form className="flex gap-2 flex-wrap" onSubmit={(e) => { e.preventDefault(); signIn(); }}>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              aria-label="Email address"
              className="flex-1 min-w-[14rem] rounded-md bg-raised border border-line-strong px-3 py-2"
            />
            <button className="btn btn-primary" disabled={working === "signin"}>Email me a sign-in link</button>
          </form>
        </div>
      ) : rows === null ? (
        <p className="text-muted">Loading cloud saves…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted">Nothing in the cloud yet. Open a save and use “Upload to cloud” on its Save page.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((row) => {
            const local = localSaves.find((s) => s.id === row.saveId);
            const state = compareCopies(local, row);
            return (
              <div key={row.saveId} className="card p-4 flex items-center justify-between gap-4" data-cloud-save={row.saveId}>
                <div className="min-w-0">
                  <p className="font-display text-xl font-semibold truncate">{row.clubName}</p>
                  <p className="text-sm text-muted">{row.season} · {formatDate(row.gameDate)}</p>
                  <p className={`text-xs mt-1 ${state === "cloud-ahead" || state === "only-cloud" ? "text-accent" : "text-muted"}`}>
                    {COMPARISON_TEXT[state]}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  {state !== "same" && (
                    <button className="btn btn-primary" disabled={working === row.saveId} onClick={() => bringHere(row)}>
                      {working === row.saveId ? "Downloading…" : "Download"}
                    </button>
                  )}
                  <button className="btn" onClick={() => remove(row)}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {message && <p className="mt-3 text-sm text-muted">{message}</p>}
    </section>
  );
}
