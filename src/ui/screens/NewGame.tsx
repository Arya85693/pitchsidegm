/**
 * New game: choose how to start, then a league, then a club.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import { overall } from "../../engine/ratings";
import type { Club, StartMode, WorldSnapshot } from "../../engine/types";
import { useGame } from "../../game/GameContext";
import { ClubBadge } from "../components/bits";
import { money } from "../lib/format";

export const SNAPSHOT_URL = "/data/world.json";

export function NewGame() {
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const [snap, setSnap] = useState<WorldSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<StartMode>("season-start");
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const [clubId, setClubId] = useState<string | null>(null);

  useEffect(() => {
    fetch(SNAPSHOT_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`World data not found (${r.status}).`);
        return r.json();
      })
      .then((s: WorldSnapshot) => {
        setSnap(s);
        setLeagueId(s.leagues[0]?.id ?? null);
      })
      .catch((e) => setLoadError(e.message));
  }, []);

  const clubInfo = useMemo(() => {
    if (!snap) return new Map<string, { strength: number; value: number; size: number }>();
    const byClub = new Map<string, number[]>();
    const values = new Map<string, number>();
    for (const p of snap.players) {
      if (!p.clubId) continue;
      (byClub.get(p.clubId) ?? byClub.set(p.clubId, []).get(p.clubId)!).push(overall(p));
      values.set(p.clubId, (values.get(p.clubId) ?? 0) + p.value);
    }
    const out = new Map<string, { strength: number; value: number; size: number }>();
    for (const [id, ratings] of byClub) {
      const top = ratings.sort((a, b) => b - a).slice(0, 11);
      out.set(id, {
        strength: Math.round(top.reduce((s, x) => s + x, 0) / top.length),
        value: values.get(id) ?? 0,
        size: ratings.length,
      });
    }
    return out;
  }, [snap]);

  const league = snap?.leagues.find((l) => l.id === leagueId);
  const clubs: Club[] = useMemo(() => {
    if (!snap || !league) return [];
    return snap.clubs
      .filter((c) => c.leagueId === league.id)
      .sort((a, b) => (clubInfo.get(b.id)?.strength ?? 0) - (clubInfo.get(a.id)?.strength ?? 0));
  }, [snap, league, clubInfo]);
  const chosen = snap?.clubs.find((c) => c.id === clubId);
  const liveTable = league && snap ? snap.tables[league.id] : undefined;

  const start = async () => {
    if (!clubId) return;
    await run({
      type: "new",
      snapshotUrl: SNAPSHOT_URL,
      options: { userClubId: clubId, startMode: mode, seed: Math.floor(Math.random() * 2 ** 31) },
    });
    navigate("/dashboard");
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-card">
        <div className="mx-auto max-w-6xl px-6 h-14 flex items-center justify-between">
          <Link to="/" className="font-display text-2xl font-bold tracking-wide">
            PITCHSIDE<span className="text-accent">GM</span>
          </Link>
          <span className="label">New game</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {loadError && (
          <div className="card p-4 border-neg text-neg mb-6">
            {loadError} Run the data pipeline to build <code>public/data/world.json</code>.
          </div>
        )}

        <Step n={1} title="How do you want to start?">
          <div className="grid gap-3 md:grid-cols-2">
            <ModeCard
              active={mode === "season-start"}
              onClick={() => setMode("season-start")}
              title="Start of season"
              text={`Summer ${snap?.season.slice(0, 4) ?? ""}: current real squads, every fixture still to play. The classic career-mode start.`}
              detail={snap ? `First matchday ${formatDate(snap.seasonStart)}` : ""}
            />
            <ModeCard
              active={mode === "live"}
              onClick={() => setMode("live")}
              title="Live: today's table"
              text="Jump in today. The real table, points and remaining fixtures as they stand, with every current injury."
              detail={snap ? `Snapshot taken ${formatDate(snap.version)}` : ""}
              live
            />
          </div>
        </Step>

        <Step n={2} title="Pick a league">
          <div className="flex flex-wrap gap-2">
            {snap?.leagues.map((l) => (
              <button
                key={l.id}
                onClick={() => {
                  setLeagueId(l.id);
                  setClubId(null);
                }}
                className={`btn ${l.id === leagueId ? "btn-primary" : ""}`}
              >
                {l.name}
              </button>
            ))}
          </div>
        </Step>

        <Step n={3} title="Pick your club">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {clubs.map((c) => {
              const info = clubInfo.get(c.id);
              const pos = liveTable?.findIndex((r) => r.clubId === c.id);
              return (
                <button
                  key={c.id}
                  onClick={() => setClubId(c.id)}
                  className={`card text-left p-3 flex items-center gap-3 transition-colors hover:bg-card-hover ${
                    c.id === clubId ? "border-accent ring-1 ring-accent" : ""
                  }`}
                >
                  <ClubBadge club={c} size={40} />
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-semibold leading-tight truncate">{c.name}</span>
                    <span className="block text-xs text-muted">
                      Strength <span className="num text-text">{info?.strength ?? "–"}</span> · {money(info?.value ?? 0)}
                      {mode === "live" && pos !== undefined && pos >= 0 && <> · {ordinal(pos + 1)}</>}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </Step>

        <div className="sticky bottom-0 mt-8 -mx-6 px-6 py-4 bg-bg/95 backdrop-blur border-t border-line flex items-center justify-between gap-4">
          <p className="text-muted">
            {chosen ? (
              <>
                You'll manage <span className="text-text font-semibold">{chosen.name}</span>
                {mode === "live" ? " from today." : " from the start of the season."}
              </>
            ) : (
              "Choose a club to continue."
            )}
          </p>
          <button className="btn btn-primary text-lg px-6 py-2.5" disabled={!clubId || busy || !snap} onClick={start}>
            {busy ? "Building your world…" : "Take charge"}
          </button>
        </div>
      </main>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="text-2xl uppercase tracking-wide mb-3">
        <span className="text-accent num mr-2">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function ModeCard(props: { active: boolean; onClick: () => void; title: string; text: string; detail: string; live?: boolean }) {
  return (
    <button
      onClick={props.onClick}
      className={`card text-left p-5 transition-colors hover:bg-card-hover ${props.active ? "border-accent ring-1 ring-accent" : ""}`}
    >
      <span className="flex items-center gap-2">
        {props.live && <span className="h-2 w-2 rounded-full bg-accent animate-pulse" aria-hidden />}
        <span className="font-display text-2xl font-bold uppercase">{props.title}</span>
      </span>
      <span className="block mt-2 text-muted">{props.text}</span>
      {props.detail && <span className="block mt-3 label">{props.detail}</span>}
    </button>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
