/**
 * New game: choose how to start, then a club (league by league), then who you are as a manager.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { formatDate } from "../../engine/calendar";
import { DIFFICULTY, type Difficulty } from "../../engine/difficulty";
import { managerTactics, startingJobs, type Background, type ManagerData, type UserManagerInput } from "../../engine/managers";
import type { Club, Formation, StartMode, Tactics, WorldSnapshot } from "../../engine/types";
import { buildWorldIndex, type WorldIndex } from "../../engine/world-index";
import { useGame } from "../../game/GameContext";
import { ClubPicker } from "../components/ClubPicker";
import { surfaceVars, themeVars } from "../lib/theme";
import { managerUnveil, primeUnveilings, Unveiling, type Unveil } from "../components/Unveiling";
import { queueTour } from "../components/Tour";

export const SNAPSHOT_URL = "/data/world.json";
export const INDEX_URL = "/data/world-index.json";
export const MANAGERS_URL = "/data/managers.json";

type RealManager = ManagerData["managers"][number];

export function NewGame() {
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const [snap, setSnap] = useState<WorldIndex | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<StartMode>("season-start");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const [clubId, setClubId] = useState<string | null>(null);
  const [me, setMe] = useState<UserManagerInput>({
    name: "", nationality: "ENG", birthDate: "1986-01-01", background: "coach",
    formation: "4-3-3", pressing: "medium", tempo: "normal", sackable: true,
  });
  const [managers, setManagers] = useState<ManagerData | null>(null);
  const [asReal, setAsReal] = useState(true);

  useEffect(() => {
    // The small index lists the clubs at once. The full world (players, fixtures) starts
    // downloading in the background meanwhile, so "Take charge" finds it in the browser
    // cache. Without an index (a plain `vite build`), fall back to the full world.
    const full = fetch(SNAPSHOT_URL).then((r) => {
      if (!r.ok) throw new Error(`World data not found (${r.status}).`);
      return r;
    });
    fetch(INDEX_URL)
      .then((r) => (r.ok ? r.json() as Promise<WorldIndex> : full.then((f) => f.json()).then((w: WorldSnapshot) => buildWorldIndex(w))))
      .then((s) => {
        setSnap(s);
        setLeagueId(s.leagues[0]?.id ?? null);
      })
      .catch((e) => setLoadError(e.message));
    // Read the background download through, so it lands in the HTTP cache.
    full.then((r) => r.blob()).catch(() => {});
    // The real managers, to offer playing as the club's own (the game works without them).
    fetch(MANAGERS_URL).then((r) => (r.ok ? r.json() : null)).then(setManagers).catch(() => {});
  }, []);

  const clubInfo = useMemo(() => new Map(Object.entries(snap?.summary ?? {})), [snap]);

  const league = snap?.leagues.find((l) => l.id === leagueId);
  const clubs: Club[] = useMemo(() => {
    if (!snap || !league) return [];
    return snap.clubs
      .filter((c) => c.leagueId === league.id)
      .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  }, [snap, league]);
  const chosen = snap?.clubs.find((c) => c.id === clubId);
  // A league always has a club showing: the first in alphabetical order, until you pick another.
  useEffect(() => {
    if (clubs.length && !clubs.some((c) => c.id === clubId)) setClubId(clubs[0].id);
  }, [clubs, clubId]);
  // The man in charge of the chosen club on the save's first day (August or today).
  const real: RealManager | null = useMemo(() => {
    if (!managers || !clubId) return null;
    const id = startingJobs(managers, snap?.clubs ?? [], mode === "live").jobs[clubId];
    return managers.managers.find((m) => m.id === id) ?? null;
  }, [managers, clubId, mode, snap]);
  const playReal = asReal && !!real;
  // Playing as him starts with his own tactics (still yours to change).
  useEffect(() => {
    if (!playReal || !real) return;
    const t = managerTactics({ formation: "4-3-3", pressing: "medium", tempo: "normal" } as Tactics, real.style);
    setMe((m) => ({ ...m, formation: t.formation, pressing: t.pressing, tempo: t.tempo }));
  }, [playReal, real]);
  const myName = playReal ? real!.name : me.name.trim() || "You";
  const liveTable = league && snap ? snap.tables[league.id] : undefined;

  // "Agreeing terms" while the save is made, then the unveiling with the real contract; Home after.
  const [unveiling, setUnveiling] = useState(false);
  const [contract, setContract] = useState<Unveil | null>(null);
  const unveiled = useRef<() => void>(() => {});
  const start = async () => {
    if (!clubId) return;
    setContract(null);
    setUnveiling(true);
    const shown = new Promise<void>((resolve) => { unveiled.current = resolve; });
    const w = await run({
      type: "new",
      snapshotUrl: SNAPSHOT_URL,
      options: { userClubId: clubId, startMode: mode, difficulty, seed: Math.floor(Math.random() * 2 ** 31), manager: { ...me, realId: playReal ? real!.id : null } },
    }).catch(() => null);
    if (!w) {
      setUnveiling(false);
      return;
    }
    primeUnveilings(w);
    queueTour(w.meta.id);
    setContract(managerUnveil(w));
    await shown;
    navigate("/dashboard");
  };
  const unveilClub = clubId && snap ? snap.clubs.find((c) => c.id === clubId) : undefined;

  // The page takes the colours of the club you are looking at.
  const look = chosen ? { ...surfaceVars(chosen.colors), ...themeVars(chosen.colors) } : undefined;
  return (
    <div className="min-h-screen bg-bg text-text transition-colors duration-300" style={look}>
      {unveiling && unveilClub && (
        <Unveiling club={unveilClub} who={contract} onDone={() => unveiled.current()} />
      )}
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
          <div className="mt-5">
            <span className="label">Difficulty</span>
            <div className="mt-2 grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Difficulty">
              {(Object.keys(DIFFICULTY) as Difficulty[]).map((d) => (
                <button
                  key={d}
                  role="radio"
                  aria-checked={difficulty === d}
                  onClick={() => setDifficulty(d)}
                  className={`card text-left p-4 transition-colors hover:bg-card-hover ${difficulty === d ? "border-accent ring-1 ring-accent" : ""}`}
                >
                  <span className="block font-display text-xl font-bold uppercase">{DIFFICULTY[d].label}</span>
                  <span className="block mt-1 text-sm text-muted">{DIFFICULTY[d].blurb}</span>
                </button>
              ))}
            </div>
          </div>
        </Step>

        <Step n={2} title="Pick your club">
          {snap && league && chosen && clubs.length > 0 ? (
            <ClubPicker leagues={snap.leagues.filter((l) => !l.external)} league={league} clubs={clubs} club={chosen}
              summary={clubInfo} table={liveTable} mode={mode} manager={real?.name ?? chosen.managerName}
              onLeague={setLeagueId} onClub={setClubId} />
          ) : <div className="card p-6 text-muted">Loading the clubs…</div>}
        </Step>

        <Step n={3} title="Who are you?">
          <div className="grid gap-3 md:grid-cols-2 mb-4">
            <button
              disabled={!real}
              onClick={() => setAsReal(true)}
              className={`card text-left p-4 transition-colors hover:bg-card-hover disabled:opacity-50 disabled:cursor-not-allowed ${playReal ? "border-accent ring-1 ring-accent" : ""}`}
            >
              <span className="block font-display text-xl font-bold uppercase">{real ? `Play as ${real.name}` : "The real manager"}</span>
              <span className="block mt-1 text-sm text-muted">
                {real
                  ? "The club's real manager: his name, age, career, reputation and ability, so boards rate you as him. How well he does from here is up to you."
                  : clubId ? "No record of this club's manager: create your own." : "Choose a club first."}
              </span>
            </button>
            <button
              onClick={() => setAsReal(false)}
              className={`card text-left p-4 transition-colors hover:bg-card-hover ${!playReal ? "border-accent ring-1 ring-accent" : ""}`}
            >
              <span className="block font-display text-xl font-bold uppercase">Create your own</span>
              <span className="block mt-1 text-sm text-muted">Your name, nationality, age and background. The real manager is out of a job.</span>
            </button>
          </div>
          {playReal ? <RealManagerCard m={real!} value={me} onChange={setMe} /> : <ManagerForm value={me} onChange={setMe} />}
        </Step>

        <div className="sticky bottom-0 mt-8 -mx-6 px-6 py-4 bg-bg/95 backdrop-blur border-t border-line flex items-center justify-between gap-4">
          <div>
          <p className="text-muted">
            {chosen ? (
              <>
                {myName} will manage <span className="text-text font-semibold">{chosen.name}</span>
                {mode === "live" ? " from today" : " from the start of the season"}
                {difficulty !== "normal" ? `, on ${DIFFICULTY[difficulty].label.toLowerCase()}.` : "."}
              </>
            ) : (
              "Choose a club to continue."
            )}
          </p>
          <p className="mt-1 text-xs text-muted">Your save is kept in this browser, and clearing the browser's data deletes it. Back it up from Save now and then.</p>
          </div>
          <button className="btn btn-primary text-lg px-6 py-2.5" disabled={!clubId || busy || !snap} onClick={start}>
            {busy ? "Building your world…" : "Take charge"}
          </button>
        </div>
      </main>
    </div>
  );
}

const NATIONS: [string, string][] = [
  ["ENG", "England"], ["SCO", "Scotland"], ["WAL", "Wales"], ["NIR", "Northern Ireland"], ["IRL", "Ireland"],
  ["ESP", "Spain"], ["GER", "Germany"], ["ITA", "Italy"], ["FRA", "France"], ["POR", "Portugal"], ["NED", "Netherlands"],
  ["BEL", "Belgium"], ["SUI", "Switzerland"], ["AUT", "Austria"], ["DEN", "Denmark"], ["NOR", "Norway"], ["SWE", "Sweden"],
  ["POL", "Poland"], ["CZE", "Czech Republic"], ["CRO", "Croatia"], ["SRB", "Serbia"], ["TUR", "Turkey"], ["GRE", "Greece"], ["ARG", "Argentina"],
  ["BRA", "Brazil"], ["URU", "Uruguay"], ["COL", "Colombia"], ["MEX", "Mexico"], ["USA", "United States"], ["CAN", "Canada"],
  ["MAR", "Morocco"], ["SEN", "Senegal"], ["NGA", "Nigeria"], ["GHA", "Ghana"], ["CIV", "Ivory Coast"], ["EGY", "Egypt"],
  ["ALG", "Algeria"], ["JPN", "Japan"], ["KOR", "South Korea"], ["AUS", "Australia"], ["IND", "India"], ["CHN", "China"],
];

const BACKGROUNDS: { id: Background; title: string; text: string }[] = [
  { id: "international", title: "Former international", text: "A famous name: big clubs listen, players want to play for you, and the board gives you time." },
  { id: "pro", title: "Former pro", text: "A solid playing career: respected in the game, with a little goodwill to spend." },
  { id: "coach", title: "Coaching badges", text: "Years in the lower leagues and the academies: you'll have to earn your name." },
  { id: "unknown", title: "Complete unknown", text: "Nobody has heard of you. Players doubt you and the board's patience is short." },
];

const field = "w-full rounded-md bg-raised border border-line-strong px-2 py-1.5";

/** Your manager: name, nationality, age, background (your starting reputation) and how you like to play. */
function ManagerForm({ value, onChange }: { value: UserManagerInput; onChange: (v: UserManagerInput) => void }) {
  const set = <K extends keyof UserManagerInput>(k: K, v: UserManagerInput[K]) => onChange({ ...value, [k]: v });
  const age = 2026 - Number(value.birthDate.slice(0, 4));
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block"><span className="label">Name</span>
          <input className={field} value={value.name} placeholder="Your name" maxLength={40} onChange={(e) => set("name", e.target.value)} />
        </label>
        <label className="block"><span className="label">Nationality</span>
          <select className={field} value={value.nationality} onChange={(e) => set("nationality", e.target.value)}>
            {NATIONS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Age</span>
          <input className={`${field} num`} type="number" min={28} max={75} value={age}
            onChange={(e) => set("birthDate", `${2026 - Math.max(28, Math.min(75, Number(e.target.value) || 40))}-01-01`)} />
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {BACKGROUNDS.map((b) => (
          <button key={b.id} onClick={() => set("background", b.id)}
            className={`card text-left p-3 transition-colors hover:bg-card-hover ${value.background === b.id ? "border-accent ring-1 ring-accent" : ""}`}>
            <span className="block font-display text-lg font-semibold">{b.title}</span>
            <span className="block mt-1 text-xs text-muted">{b.text}</span>
          </button>
        ))}
      </div>
      <TacticsFields value={value} onChange={onChange} />
      <p className="text-xs text-muted">
        Your style sets your starting tactics and which players suit you (system fit). You can change tactics any time. Your
        reputation moves with your results: it decides how patient the board is, which players want to join, and which clubs
        offer you a job if you're sacked.
      </p>
    </div>
  );
}

/** Playing as the club's real manager: who he is, and his tactics to start from. */
function RealManagerCard({ m, value, onChange }: { m: RealManager; value: UserManagerInput; onChange: (v: UserManagerInput) => void }) {
  const age = m.birthDate ? 2026 - Number(m.birthDate.slice(0, 4)) : null;
  const nation = NATIONS.find(([id]) => id === m.nationality)?.[1] ?? m.nationality;
  const jobs = m.career.filter((s) => !s.caretaker).slice(-4).reverse();
  return (
    <div className="grid gap-4">
      <div className="card p-4 grid gap-3 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="font-display text-2xl font-bold">{m.name}</p>
          <p className="text-sm text-muted">{[nation, age ? `${age} years old` : null].filter(Boolean).join(" · ")}</p>
          <ul className="mt-2 text-sm grid gap-0.5">
            {jobs.map((s, i) => (
              <li key={i}><span className="text-text">{s.club}</span> <span className="text-muted num">{s.from.slice(0, 4)}–{s.to ? s.to.slice(0, 4) : "now"}</span></li>
            ))}
          </ul>
        </div>
        <div className="text-right">
          <span className="label">Reputation</span>
          <p className="num text-3xl font-bold">{Math.round(m.reputation)}</p>
          <p className="text-xs text-muted">{repWord(m.reputation)}</p>
        </div>
      </div>
      <TacticsFields value={value} onChange={onChange} />
      <p className="text-xs text-muted">
        His usual formation and style to start with: change them now or any time. His reputation is his real one: it decides how
        patient the board is and which players want to join, and it moves with your results.
      </p>
    </div>
  );
}

function repWord(r: number): string {
  return r >= 90 ? "One of the biggest names in the game" : r >= 75 ? "A big name" : r >= 60 ? "Established" : r >= 45 ? "Respected" : "Still making his name";
}

/** Formation, pressing, tempo and whether the board can sack you. */
function TacticsFields({ value, onChange }: { value: UserManagerInput; onChange: (v: UserManagerInput) => void }) {
  const set = <K extends keyof UserManagerInput>(k: K, v: UserManagerInput[K]) => onChange({ ...value, [k]: v });
  return (
      <div className="grid gap-3 sm:grid-cols-4 items-end">
        <label className="block"><span className="label">Formation</span>
          <select className={field} value={value.formation} onChange={(e) => set("formation", e.target.value as Formation)}>
            {(["4-3-3", "4-2-3-1", "4-4-2", "3-5-2", "3-4-3", "5-3-2", "4-1-4-1"] as Formation[]).map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Pressing</span>
          <select className={field} value={value.pressing} onChange={(e) => set("pressing", e.target.value as Tactics["pressing"])}>
            <option value="low">Deep block</option><option value="medium">Medium</option><option value="high">High press</option>
          </select>
        </label>
        <label className="block"><span className="label">Tempo</span>
          <select className={field} value={value.tempo} onChange={(e) => set("tempo", e.target.value as Tactics["tempo"])}>
            <option value="slow">Patient possession</option><option value="normal">Balanced</option><option value="fast">Direct</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm pb-2">
          <input type="checkbox" checked={value.sackable} onChange={(e) => set("sackable", e.target.checked)} />
          My board can sack me
        </label>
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
