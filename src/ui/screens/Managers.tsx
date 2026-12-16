/**
 * Managers: who is in charge where, the free agents, this season's sackings and appointments,
 * and each manager's page (style, ability, career). Also the manager card on a club's page and
 * the Jobs screen.
 */
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { jobMarket, jobOffersOpen, trackRecord, userAbility, type Job, type JobLabel } from "../../engine/careers";
import { managerOf, managerWage, poachFee, styleFromTactics, styleLine, userManager, type Manager, type ManagerSpell } from "../../engine/managers";
import { money } from "../lib/format";
import { tableFor } from "../../engine/news";
import { ageOn } from "../../engine/ratings";
import type { Club } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty } from "../components/bits";
import { Chip, ClubCard, PlainHeader, RatingBlock, clubEdge, ordinal } from "../components/ClubTiles";
import { Figure, Slab, Tabs, Tile, useTab } from "../components/kit";
import { playedLeagues } from "../../engine/world";
import { Tip } from "../components/Tip";

const NO_CLUB = { colors: { primary: "#2B3138", secondary: "#8A949E" }, badgeUrl: null, abbrev: "", name: "" };

function age(world: GameWorld, m: Manager): string {
  return m.birthDate ? String(ageOn(m.birthDate, world.meta.date)) : "–";
}

function record(s: ManagerSpell[]): { p: number; w: number; d: number; l: number } {
  return s.reduce((r, x) => ({ p: r.p + (x.p ?? 0), w: r.w + (x.w ?? 0), d: r.d + (x.d ?? 0), l: r.l + (x.l ?? 0) }), { p: 0, w: 0, d: 0, l: 0 });
}

function winRate(r: { p: number; w: number }): string {
  return r.p ? `${Math.round((r.w / r.p) * 100)}%` : "–";
}

/** Won, drawn, lost as three coloured numbers. */
function Record({ r, size = "md" }: { r: { p: number; w: number; d: number; l: number } | null; size?: "md" | "lg" }) {
  if (!r || !r.p) return <span className="num text-muted">–</span>;
  const cls = size === "lg" ? "text-4xl" : "text-2xl";
  return (
    <span className={`num inline-flex items-baseline gap-2 font-extrabold leading-none ${cls}`} title={`Won ${r.w}, drawn ${r.d}, lost ${r.l}`}>
      <span className="text-pos">{r.w}<small className="ml-0.5 text-[0.55em] font-bold opacity-80">W</small></span>
      <span className="text-muted">{r.d}<small className="ml-0.5 text-[0.55em] font-bold opacity-80">D</small></span>
      <span className="text-neg">{r.l}<small className="ml-0.5 text-[0.55em] font-bold opacity-80">L</small></span>
    </span>
  );
}

export function ManagerLink({ m }: { m: Manager }) {
  return <Link to={`/manager/${m.id}`} className="hover:text-accent">{m.name}</Link>;
}

/** Style in a few short words for cards. */
function styleTags(m: Manager): string[] {
  const s = m.style;
  const tags: string[] = [s.formation];
  if (s.pressing >= 0.65) tags.push("High press");
  else if (s.pressing <= 0.3) tags.push("Deep block");
  if (s.possession >= 0.65) tags.push("Possession");
  if (s.directness >= 0.65) tags.push("Direct");
  if (s.youth >= 0.7) tags.push("Trusts youth");
  return tags;
}

const TABS = [
  { id: "jobs", label: "In charge" },
  { id: "free", label: "Free agents" },
  { id: "changes", label: "Sackings & appointments" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function ManagersScreen() {
  const world = useWorld();
  const [tab, setTab] = useTab(TABS.map((t) => t.id) as Tab[]);
  const [league, setLeague] = useState(world.clubs[world.meta.userClubId]?.leagueId ?? world.leagues[0].id);
  if (!world.managers) return <Empty>Managers arrive with the next update of this save.</Empty>;
  const club = world.clubs[world.meta.userClubId];
  const moves = world.managerMoves ?? [];
  const sacked = moves.filter((m) => m.how === "sacked").length;
  const appointed = moves.filter((m) => m.how === "appointed").length;
  const free = Object.values(world.managers).filter((m) => !m.clubId && !m.retired).length;
  // The longest-serving manager in your league.
  const lg = world.leagues.find((l) => l.id === club.leagueId);
  const longest = lg?.clubIds.map((id) => managerOf(world, id)).filter((m): m is Manager => !!m && !!m.since && !m.user)
    .sort((a, b) => (a.since! < b.since! ? -1 : 1))[0];
  return (
    <>
      <Tip id="managers">Every manager in the game, with his style and his record.</Tip>
      <PlainHeader
        kicker="Around the leagues"
        title="Managers"
        stats={[
          ["Sacked so far", sacked],
          ["Appointed", appointed],
          ["Out of work", free],
          [`Longest in a job, ${lg?.name ?? "your league"}`, longest ? <>{longest.name}{longest.since ? <span className="ml-2 text-sm font-normal text-muted">since {formatDay(longest.since)}</span> : null}</> : "–"],
        ]}
      />
      <Tabs label="Managers" tabs={TABS} value={tab} onChange={setTab} />
      <div className="pt-6" role="tabpanel">
        {tab === "jobs" && (
          <>
            <label className="mb-4 flex items-center gap-3">
              <span className="text-sm text-muted">League</span>
              <select className="rounded-[3px] border border-line-strong bg-raised px-3 py-2 font-display text-lg font-semibold" value={league} onChange={(e) => setLeague(e.target.value)}>
                {playedLeagues(world).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <InCharge world={world} leagueId={league} />
          </>
        )}
        {tab === "free" && <FreeAgents world={world} />}
        {tab === "changes" && <Changes world={world} />}
      </div>
    </>
  );
}

function InCharge({ world, leagueId }: { world: GameWorld; leagueId: string }) {
  const league = world.leagues.find((l) => l.id === leagueId)!;
  const clubs = league.clubIds.map((id) => world.clubs[id]).sort((a, b) => b.reputation - a.reputation);
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {clubs.map((c) => <li key={c.id}><JobCard world={world} club={c} /></li>)}
    </ul>
  );
}

function JobCard({ world, club }: { world: GameWorld; club: Club }) {
  const m = managerOf(world, club.id);
  const user = club.id === world.meta.userClubId;
  const spell = m ? [...m.career].reverse().find((s) => s.clubId === club.id && !s.to) : undefined;
  const r = spell ? record([spell]) : null;
  return (
    <ClubCard
      club={club}
      highlight={user}
      title={<Link to={`/club/${club.id}`} className="hover:underline">{club.shortName}</Link>}
      right={club.board?.expected ? <Chip tone="dark">Target {ordinal(club.board.expected)}</Chip> : undefined}
    >
      <div className="flex items-start gap-3">
        {m ? <RatingBlock value={m.user ? userAbility(world) : Math.round(m.ability)} label="Ability" /> : <RatingBlock value="–" label="Ability" />}
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-2xl font-bold leading-tight">
            {user ? (m ? <span className="text-accent"><ManagerLink m={m} /> (you)</span> : <span className="text-accent">You</span>) : m ? <ManagerLink m={m} /> : <span className="text-muted">Caretaker</span>}
          </p>
          {m && <p className="num text-sm text-muted">{age(world, m)} yrs{m.since ? <> <span aria-hidden>|</span> since {formatDay(m.since)}</> : null}</p>}
        </div>
        {r && r.p ? <Record r={r} /> : null}
      </div>
      {m && <div className="mt-3 flex flex-wrap gap-1.5">{styleTags(m).map((t) => <Chip key={t}>{t}</Chip>)}</div>}
    </ClubCard>
  );
}

function FreeAgents({ world }: { world: GameWorld }) {
  const free = Object.values(world.managers ?? {}).filter((m) => !m.clubId && !m.retired).sort((a, b) => b.reputation - a.reputation);
  if (free.length === 0) return <Tile className="py-8 text-center"><p className="font-display text-xl">Nobody is out of work</p></Tile>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {free.map((m) => {
        const last = [...m.career].reverse().find((s) => s.to && !s.nationalTeam) ?? m.career.at(-1);
        return (
          <li key={m.id} className="rounded-[3px] bg-card p-3">
            <div className="flex items-start gap-3">
              <RatingBlock value={Math.round(m.ability)} label="Ability" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-2xl font-bold leading-tight"><ManagerLink m={m} /></p>
                <p className="text-sm text-muted">{m.nationality} <span aria-hidden>|</span> <span className="num">{age(world, m)} yrs</span></p>
              </div>
              <div className="text-right">
                <p className="num text-2xl font-extrabold leading-none">{Math.round(m.reputation)}</p>
                <p className="text-xs text-muted">Standing</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {!m.real && <Chip tone="warn">New coach</Chip>}
              {m.style.known ? styleTags(m).map((t) => <Chip key={t}>{t}</Chip>) : <Chip>Style not known yet</Chip>}
            </div>
            <p className="mt-2 text-sm text-muted">{last ? `Last job: ${last.club}${last.to ? `, until ${last.to.slice(0, 4)}` : ""}` : "No job before"}</p>
          </li>
        );
      })}
    </ul>
  );
}

function Changes({ world }: { world: GameWorld }) {
  const moves = [...(world.managerMoves ?? [])].reverse();
  if (moves.length === 0) return <Tile className="py-8 text-center"><p className="font-display text-xl">No changes yet this season</p></Tile>;
  return (
    <ul className="grid gap-2">
      {moves.map((mv, i) => {
        const club = world.clubs[mv.clubId];
        const who = world.managers?.[mv.inId ?? mv.outId ?? ""];
        const text = mv.how === "appointed" ? "Appointed" : mv.how === "sacked" ? "Sacked" : mv.how === "poached" ? "Left for another club" : mv.how === "contract" ? "Contract not renewed" : "Retired";
        return (
          <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[3px] bg-card px-4 py-3" style={club ? clubEdge(club.colors) : undefined}>
            <span className="num w-24 text-sm text-muted">{formatDay(mv.date)}</span>
            {club && <Link to={`/club/${club.id}`} className="flex min-w-40 items-center gap-2 font-semibold hover:text-accent"><ClubBadge club={club} size={24} />{club.shortName}</Link>}
            <span className="font-display text-xl font-bold">{who ? <ManagerLink m={who} /> : "?"}</span>
            <Chip tone={mv.how === "sacked" ? "neg" : mv.how === "appointed" ? "pos" : "plain"}>{text}</Chip>
            {mv.position ? <span className="num ml-auto text-sm text-muted">{ordinal(mv.position)} in the table</span> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The manager card on a club page. */
export function ManagerPanel({ club }: { club: Club }) {
  const world = useWorld();
  if (!world.managers) return null;
  if (club.id === world.meta.userClubId) {
    return (
      <Tile className="h-full">
        <p className="text-sm text-muted">Manager</p>
        <p className="mt-1 font-display text-4xl font-bold leading-none">You</p>
        <p className="mt-3 text-sm text-muted">System fit at your club follows your tactics: the formation, the press and the tempo you pick.</p>
      </Tile>
    );
  }
  const m = managerOf(world, club.id);
  if (!m) {
    return (
      <Tile tone="warn" className="h-full">
        <p className="text-sm opacity-75">Manager</p>
        <p className="mt-1 font-display text-4xl font-bold leading-none">Caretaker</p>
        <p className="mt-3 text-sm opacity-80">In charge{club.vacancy ? ` since ${formatDay(club.vacancy.since)}` : ""} while the club looks for a new manager.</p>
      </Tile>
    );
  }
  const spell = [...m.career].reverse().find((s) => s.clubId === club.id && !s.to);
  const r = spell ? record([spell]) : null;
  return (
    <Tile className="h-full">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">Manager</p>
          <p className="mt-1 font-display text-4xl font-bold leading-none"><ManagerLink m={m} /></p>
          <p className="mt-1.5 text-sm text-muted">{m.nationality} <span aria-hidden>|</span> <span className="num">{age(world, m)} yrs</span> <span aria-hidden>|</span> since {m.since ? formatDay(m.since) : "–"}{m.contract ? `, contract to ${m.contract.until.slice(0, 4)}` : ""}</p>
        </div>
        <Link to={`/manager/${m.id}`} className="btn text-sm">Profile</Link>
      </div>
      <p className="mt-3">{styleLine(m)}</p>
      <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
        <RatingBlock value={m.user ? userAbility(world) : Math.round(m.ability)} label="Ability" size="lg" />
        <div><p className="text-sm text-muted">Record here</p><Record r={r} size="lg" /></div>
        <div><p className="text-sm text-muted">Board target</p><p className="num text-4xl font-extrabold leading-none">{club.board?.expected ? ordinal(club.board.expected) : "–"}</p></div>
      </div>
    </Tile>
  );
}

const STYLE_WORD = (v: number) => (v >= 0.65 ? "High" : v <= 0.3 ? "Low" : "Middling");

export function ManagerScreen() {
  const world = useWorld();
  const { managerId } = useParams();
  const m = managerId ? world.managers?.[managerId] : undefined;
  const career = useMemo(() => (m ? [...m.career].reverse() : []), [m]);
  if (!m) return <Empty>Manager not found.</Empty>;
  const club = m.clubId ? world.clubs[m.clubId] : null;
  const inGame = record(m.career);
  // Your own philosophy is whatever your tactics say today.
  const s = m.user && m.clubId ? styleFromTactics(world.clubs[m.clubId].tactics) : m.style;
  const bars: [string, number][] = [["Pressing", s.pressing], ["Possession", s.possession], ["Directness", s.directness], ["Trust in youth", s.youth]];
  return (
    <>
      <Slab club={club ?? { ...NO_CLUB, name: m.name, abbrev: m.name.slice(0, 3).toUpperCase() }} className="mb-6">
        <div className="flex flex-wrap items-center gap-4 px-6 pt-6 sm:px-8">
          {club && <Link to={`/club/${club.id}`} aria-label={club.name}><ClubBadge club={club} size={64} /></Link>}
          <div className="min-w-0">
            <p className="text-sm font-medium" style={{ color: "var(--slab-soft)" }}>{m.retired ? `Retired ${m.retired}` : club ? `Manager of ${club.name}` : "Out of work"}</p>
            <h1 className="text-4xl uppercase leading-none tracking-wide sm:text-6xl">{m.name}</h1>
            <p className="mt-1.5 text-sm" style={{ color: "var(--slab-soft)" }}>{m.nationality} <span aria-hidden>|</span> <span className="num">{age(world, m)} yrs</span></p>
          </div>
        </div>
        <div className="slab-split grid grid-cols-2 pb-8 pt-5 md:grid-cols-[1.2fr_1fr_1.2fr_1.2fr]">
          <div className="col-span-2 px-6 py-3 sm:px-8 md:col-span-1"><Figure size="xl" label="Ability" value={m.user ? userAbility(world) : Math.round(m.ability)} /></div>
          <div className="px-6 py-3 sm:px-8"><Figure size="lg" label="Standing" value={Math.round(m.reputation)} /></div>
          <div className="px-6 py-3 sm:px-8"><Figure size="lg" label="In this game" value={inGame.p ? `${inGame.w}-${inGame.d}-${inGame.l}` : "–"} sub={inGame.p ? `${winRate(inGame)} won` : undefined} /></div>
          <div className="col-span-2 px-6 py-3 sm:px-8 md:col-span-1">
            <Figure size="lg" label="Contract" value={m.contract ? `June ${m.contract.until.slice(0, 4)}` : "–"} sub={m.contract ? `${money(m.contract.wage)} a year` : undefined} />
          </div>
        </div>
      </Slab>
      {(m.user || (!m.real && !m.user)) && (
        <p className="mb-4 max-w-3xl text-sm text-muted">
          {m.user
            ? "That's you. Your ability is how boards rate you: where you started (65 for a new manager, the real man's own if you play as him), moved by your last two seasons against your boards' targets and the trophies you won. Your standing rises and falls with the same results."
            : `A new coach, made up for the game${m.playerId ? " (a former player)" : ""}.`}
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
        <section>
          <h2 className="mb-2 text-2xl">Philosophy</h2>
          <Tile tone="raised" className="tile-cut">
            <p className="font-display text-2xl font-bold leading-tight">{styleLine({ ...m, style: s })}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {bars.map(([label, v]) => (
                <div key={label} className="rounded-[3px] bg-black/25 p-3">
                  <p className="text-sm text-muted">{label}</p>
                  <p className="num text-4xl font-extrabold leading-none">{Math.round(v * 100)}</p>
                  <p className={`text-sm font-semibold ${v >= 0.65 ? "text-accent" : "text-muted"}`}>{STYLE_WORD(v)}</p>
                </div>
              ))}
            </div>
            {!s.known && <p className="mt-3 text-xs text-muted">He hasn't coached in these leagues lately, so there are no games to measure his style from yet.</p>}
            {s.known && s.basis === "club" && <p className="mt-3 text-xs text-muted">Too new in the job for games of his own: his side plays the club's way, measured from its recent seasons.</p>}
            {s.known && s.basis === "model" && <p className="mt-3 text-xs text-muted">A new coach: his style follows a real coach's, measured from that coach's games.</p>}
          </Tile>
        </section>
        <section>
          <h2 className="mb-2 text-2xl">Career</h2>
          {career.length === 0 ? <Tile className="py-8 text-center"><p className="font-display text-xl">No jobs yet</p></Tile> : (
            <ol className="grid gap-2">
              {career.map((sp, i) => {
                const c = sp.clubId ? world.clubs[sp.clubId] : null;
                return (
                  <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[3px] bg-card px-4 py-3" style={c ? clubEdge(c.colors) : { boxShadow: "inset 5px 0 0 var(--color-line-strong)" }}>
                    {c && <ClubBadge club={c} size={28} />}
                    <span className="min-w-0 flex-1">
                      <span className="block font-display text-xl font-bold leading-tight">
                        {c ? <Link to={`/club/${c.id}`} className="hover:text-accent">{c.name}</Link> : sp.club}
                        {sp.caretaker ? <span className="text-base font-normal text-muted"> (caretaker)</span> : ""}
                      </span>
                      <span className="num block text-sm text-muted">
                        {sp.from.length > 4 ? formatDay(sp.from) : sp.from} to {sp.to ? (sp.to.length > 4 ? formatDay(sp.to) : sp.to) : "now"}
                      </span>
                    </span>
                    {sp.p ? <Record r={{ p: sp.p, w: sp.w ?? 0, d: sp.d ?? 0, l: sp.l ?? 0 }} /> : null}
                    {sp.left && <Chip tone={sp.left === "sacked" ? "neg" : "plain"}>{sp.left[0].toUpperCase() + sp.left.slice(1)}</Chip>}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}

/** Sacked: the clubs offering you a job. The game waits until you take one. */
export function JobOffersScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const s = world.meta.sacked;
  const me = userManager(world);
  if (!me) {
    return <Tile className="py-8 text-center"><p className="font-display text-xl">Start a new game with your own manager to move between clubs</p></Tile>;
  }
  if (!s) return <JobMarket />;
  const old = world.clubs[s.clubId];
  return (
    <div>
      <PlainHeader
        kicker={<>Out of work: {old.name} let you go on {formatDay(s.date)}</>}
        title="You've been sacked"
        stats={[["Your reputation", me.reputation], ["Clubs want to talk", s.offers.length]]}
      />
      <p className="mb-3 text-muted">Some have a vacancy, others would replace their manager to bring you in. Choose one to carry on.</p>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {s.offers.map((id) => {
          const club = world.clubs[id];
          const league = world.leagues.find((l) => l.id === club.leagueId);
          const table = league ? tableFor(world, league.id) : [];
          const pos = table.findIndex((r) => r.clubId === id) + 1;
          const now = managerOf(world, id);
          return (
            <li key={id}>
              <ClubCard club={club}>
                <p className="text-sm text-muted">{league?.name}</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <div><p className="text-xs text-muted">Now</p><p className="num text-2xl font-extrabold">{pos ? ordinal(pos) : "–"}</p></div>
                  <div><p className="text-xs text-muted">Board expects</p><p className="num text-2xl font-extrabold">{club.board?.expected ? ordinal(club.board.expected) : "–"}</p></div>
                  <div><p className="text-xs text-muted">Reputation</p><p className="num text-2xl font-extrabold">{club.reputation}</p></div>
                </div>
                <p className="mt-2 text-sm">{now ? `${now.name} would make way.` : "The job is vacant."}</p>
                <button className="btn btn-primary mt-3 w-full justify-center" disabled={busy}
                  onClick={async () => { await run({ type: "takeJob", clubId: id }); navigate("/dashboard"); }}>
                  Take the job
                </button>
              </ClubCard>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const LABEL_TONE: Record<JobLabel, "pos" | "accent" | "warn" | "plain"> = {
  "Strong candidate": "pos",
  "In the running": "accent",
  "Outside chance": "warn",
  "No chance": "plain",
};

/** In work: the open jobs with your chances, offers to answer, and jobs that may open soon. */
function JobMarket() {
  const world = useWorld();
  const { run, busy } = useGame();
  const navigate = useNavigate();
  const me = userManager(world)!;
  const club = world.clubs[world.meta.userClubId];
  const market = useMemo(() => jobMarket(world), [world]);
  const offers = jobOffersOpen(world);
  const record = trackRecord(world);
  const pending = (world.jobLeads ?? []).filter((l) => l.status === "pending");
  return (
    <div>
      <PlainHeader
        kicker={`Manager of ${club.name}`}
        title="Jobs"
        stats={[
          ["Ability", userAbility(world)],
          ["Reputation", me.reputation],
          ["Contract", me.contract ? <>June {me.contract.until.slice(0, 4)}<span className="ml-2 text-sm font-normal text-muted">{money(me.contract.wage)} a year</span></> : "–"],
          ["Open jobs", <>{market.open.length}{offers.length ? <span className="ml-2 text-sm font-normal text-muted">{offers.length} offer{offers.length === 1 ? "" : "s"} waiting</span> : null}</>],
        ]}
      />
      <div className="mb-6 grid max-w-4xl gap-1 text-sm text-muted">
        <p>{record.line ? `Recent seasons: ${record.line}.` : me.real ? "No full season in charge yet: boards rate you on the real man's ability until your results move it." : "No full season in charge yet: your ability is the average manager's, 65, until your results move it."}</p>
        <p>A board looks only at managers whose reputation is close to its club's, then rates them mostly on ability (70%) and partly on name (30%), against the other managers it could get.</p>
      </div>
      {world.notice && <Tile tone="raised" className="mb-6 !py-3"><p className="font-semibold">{world.notice.text}</p></Tile>}

      {offers.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 text-2xl">Offers</h2>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {offers.map((l) => {
              const c = world.clubs[l.clubId];
              return (
                <li key={l.clubId}>
                  <ClubCard club={c} highlight right={<Chip tone="dark">{l.kind === "approach" ? "They came to you" : "You applied"}</Chip>}>
                    <div className="grid grid-cols-2 gap-2">
                      <div><p className="text-xs text-muted">Wage</p><p className="num text-2xl font-extrabold">{money(managerWage(c, me.reputation))}</p><p className="text-xs text-muted">a year</p></div>
                      <div><p className="text-xs text-muted">Reputation</p><p className="num text-2xl font-extrabold">{c.reputation}</p></div>
                    </div>
                    <p className="mt-2 text-sm text-muted">
                      Open until {l.expires ? formatDay(l.expires) : "–"}
                      {me.contract && poachFee(me, world.meta.date) > 0 ? `. They pay ${club.shortName} ${money(poachFee(me, world.meta.date))} for your contract` : ""}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button className="btn btn-primary flex-1 justify-center" disabled={busy}
                        onClick={async () => { await run({ type: "answerJob", clubId: l.clubId, accept: true }); navigate("/dashboard"); }}>
                        Take the job
                      </button>
                      <button className="btn" disabled={busy} onClick={() => run({ type: "answerJob", clubId: l.clubId, accept: false })}>
                        Turn it down
                      </button>
                    </div>
                  </ClubCard>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-sm text-muted">Taking a job moves you there at once: your old club puts a caretaker in. Turning one down costs you nothing.</p>
        </section>
      )}

      <section className="mb-8">
        <h2 className="mb-2 text-2xl">Open jobs</h2>
        {market.open.length === 0 ? (
          <Tile className="py-8 text-center">
            <p className="font-display text-xl">No club is looking for a manager right now</p>
            <p className="mt-1 text-sm text-muted">Vacancies open when boards sack or lose their managers, most of all in the summer.</p>
          </Tile>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{market.open.map((j) => <li key={j.clubId}><OpenJobCard job={j} canApply busy={busy} pending={pending.some((l) => l.clubId === j.clubId)} onApply={() => run({ type: "applyJob", clubId: j.clubId })} /></li>)}</ul>
        )}
      </section>

      {market.shaky.length > 0 && (
        <section>
          <h2 className="text-2xl">Jobs that may open soon</h2>
          <p className="mb-2 text-sm text-muted">Boards running out of patience. Your chances if the job opens:</p>
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{market.shaky.map((j) => <li key={j.clubId}><OpenJobCard job={j} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}

/** The two things the board weighs: your reputation against its minimum, your ability against the best rival's. */
function Criteria({ job }: { job: Job }) {
  const { you, needs, rival } = job.candidacy;
  const repOk = you.reputation >= needs;
  const ahead = rival ? you.ability - Math.round(rival.ability) : null;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <div className="rounded-[3px] bg-black/20 p-2">
        <p className="text-xs text-muted">Your reputation</p>
        <p className={`num text-2xl font-extrabold leading-none ${repOk ? "text-pos" : "text-neg"}`}>{you.reputation}</p>
        <p className="text-xs text-muted">they need {needs}+</p>
      </div>
      <div className="rounded-[3px] bg-black/20 p-2">
        <p className="text-xs text-muted">Your ability</p>
        <p className={`num text-2xl font-extrabold leading-none ${ahead === null ? "" : ahead > 0 ? "text-pos" : ahead < 0 ? "text-neg" : ""}`}>{you.ability}</p>
        {rival && <p className="text-xs text-muted">{rival.name}: {Math.round(rival.ability)} (rep {rival.reputation}){ahead !== null && ahead !== 0 ? `, ${Math.abs(ahead)} ${ahead > 0 ? "ahead" : "behind"}` : ", level"}</p>}
      </div>
    </div>
  );
}

function OpenJobCard({ job, canApply, busy, pending, onApply }: { job: Job; canApply?: boolean; busy?: boolean; pending?: boolean; onApply?: () => void }) {
  const world = useWorld();
  const c = world.clubs[job.clubId];
  const league = world.leagues.find((l) => l.id === c.leagueId);
  const table = league ? tableFor(world, league.id) : [];
  const pos = table.findIndex((r) => r.clubId === c.id) + 1;
  const now = managerOf(world, c.id);
  const lead = job.lead;
  const status = pending ? "Applied: waiting for the board"
    : lead?.status === "rejected" ? "They turned you down"
    : lead?.status === "declined" ? "You turned them down"
    : lead?.status === "offered" ? "They've offered you the job" : null;
  return (
    <ClubCard club={c} title={<Link to={`/club/${c.id}`} className="hover:underline">{c.name}</Link>}>
      <p className="mb-2"><Chip tone={LABEL_TONE[job.candidacy.label]}>{job.candidacy.label}</Chip></p>
      <p className="text-sm text-muted">
        {league?.name}{pos ? `, ${ordinal(pos)}` : ""}{c.board?.expected ? `, target ${ordinal(c.board.expected)}` : ""}. Reputation {c.reputation}. {now ? `${now.name} in charge` : "Caretaker in charge"}.
      </p>
      <p className="mt-2">{job.candidacy.reason}</p>
      <Criteria job={job} />
      {status && <p className="mt-2 text-sm font-semibold text-accent">{status}</p>}
      {canApply && (
        <button className="btn mt-3 w-full justify-center" disabled={busy || !!pending || !!lead && lead.status !== "expired"} onClick={onApply}>
          Apply
        </button>
      )}
    </ClubCard>
  );
}
