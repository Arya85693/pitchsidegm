/**
 * Managers: who is in charge where, the free agents, this season's sackings and appointments,
 * and each manager's page (style, ability, career).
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
import { Bar, ClubBadge, Empty, PageTitle, Panel } from "../components/bits";
import { playedLeagues } from "../../engine/world";

function age(world: GameWorld, m: Manager): string {
  return m.birthDate ? String(ageOn(m.birthDate, world.meta.date)) : "–";
}

function record(s: ManagerSpell[]): { p: number; w: number; d: number; l: number } {
  return s.reduce((r, x) => ({ p: r.p + (x.p ?? 0), w: r.w + (x.w ?? 0), d: r.d + (x.d ?? 0), l: r.l + (x.l ?? 0) }), { p: 0, w: 0, d: 0, l: 0 });
}

function winRate(r: { p: number; w: number }): string {
  return r.p ? `${Math.round((r.w / r.p) * 100)}%` : "–";
}

export function ManagerLink({ m }: { m: Manager }) {
  return <Link to={`/manager/${m.id}`} className="hover:text-accent">{m.name}</Link>;
}

/** Style in four short words for tables. */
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

type Tab = "jobs" | "free" | "changes";

export function ManagersScreen() {
  const world = useWorld();
  const [tab, setTab] = useState<Tab>("jobs");
  const [league, setLeague] = useState(world.clubs[world.meta.userClubId]?.leagueId ?? world.leagues[0].id);
  if (!world.managers) return <Empty>Managers arrive with the next update of this save.</Empty>;
  const tabs: [Tab, string][] = [["jobs", "In charge"], ["free", "Free agents"], ["changes", "Sackings & appointments"]];
  return (
    <>
      <PageTitle kicker="Around the leagues" title="Managers" />
      <div className="flex flex-wrap gap-1 mb-4">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)}
            className={`font-display uppercase tracking-wide text-sm px-3 py-1.5 rounded border ${tab === id ? "border-accent text-text bg-accent-soft" : "border-line text-muted hover:text-text"}`}>
            {label}
          </button>
        ))}
        {tab === "jobs" && (
          <select className="ml-auto rounded-md bg-raised border border-line-strong px-2 py-1.5 text-sm" value={league} onChange={(e) => setLeague(e.target.value)}>
            {playedLeagues(world).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
      </div>
      {tab === "jobs" && <InCharge world={world} leagueId={league} />}
      {tab === "free" && <FreeAgents world={world} />}
      {tab === "changes" && <Changes world={world} />}
    </>
  );
}

function InCharge({ world, leagueId }: { world: GameWorld; leagueId: string }) {
  const league = world.leagues.find((l) => l.id === leagueId)!;
  const clubs = league.clubIds.map((id) => world.clubs[id]).sort((a, b) => b.reputation - a.reputation);
  return (
    <section className="card overflow-x-auto">
      <table className="table-broadcast text-sm min-w-[720px]">
        <thead>
          <tr><th>Club</th><th>Manager</th><th className="text-right">Age</th><th className="text-right">Ability</th><th>Style</th><th>Since</th><th className="text-right">Record</th><th className="text-right">Target</th></tr>
        </thead>
        <tbody>
          {clubs.map((c) => <JobRow key={c.id} world={world} club={c} />)}
        </tbody>
      </table>
    </section>
  );
}

function JobRow({ world, club }: { world: GameWorld; club: Club }) {
  const m = managerOf(world, club.id);
  const user = club.id === world.meta.userClubId;
  const spell = m ? [...m.career].reverse().find((s) => s.clubId === club.id && !s.to) : undefined;
  const r = spell ? record([spell]) : null;
  return (
    <tr>
      <td><Link to={`/club/${club.id}`} className="flex items-center gap-2 hover:text-accent"><ClubBadge club={club} size={20} />{club.shortName}</Link></td>
      <td>{user ? (m ? <span className="text-accent"><ManagerLink m={m} /> (you)</span> : <span className="text-accent">You</span>) : m ? <ManagerLink m={m} /> : <span className="text-muted">Caretaker</span>}</td>
      <td className="num text-right">{m ? age(world, m) : ""}</td>
      <td className="num text-right">{m ? (m.user ? userAbility(world) : Math.round(m.ability)) : ""}</td>
      <td className="text-xs text-muted">{m ? styleTags(m).join(" · ") : ""}</td>
      <td className="num text-xs text-muted whitespace-nowrap">{m?.since ? formatDay(m.since) : ""}</td>
      <td className="num text-right whitespace-nowrap">{r && r.p ? `${r.w}-${r.d}-${r.l}` : ""}</td>
      <td className="num text-right text-muted">{club.board?.expected ? ordinalShort(club.board.expected) : ""}</td>
    </tr>
  );
}

function ordinalShort(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

function FreeAgents({ world }: { world: GameWorld }) {
  const free = Object.values(world.managers ?? {}).filter((m) => !m.clubId && !m.retired).sort((a, b) => b.reputation - a.reputation);
  if (free.length === 0) return <Panel><Empty>Nobody is out of work.</Empty></Panel>;
  return (
    <section className="card overflow-x-auto">
      <table className="table-broadcast text-sm min-w-[640px]">
        <thead><tr><th>Manager</th><th className="text-right">Age</th><th>Nation</th><th className="text-right">Ability</th><th className="text-right">Standing</th><th>Style</th><th>Last job</th></tr></thead>
        <tbody>
          {free.map((m) => {
            const last = [...m.career].reverse().find((s) => s.to && !s.nationalTeam) ?? m.career.at(-1);
            return (
              <tr key={m.id}>
                <td><ManagerLink m={m} />{!m.real && <span className="ml-2 text-[11px] text-muted">new coach</span>}</td>
                <td className="num text-right">{age(world, m)}</td>
                <td className="text-muted">{m.nationality}</td>
                <td className="num text-right">{Math.round(m.ability)}</td>
                <td className="num text-right">{Math.round(m.reputation)}</td>
                <td className="text-xs text-muted">{m.style.known ? styleTags(m).join(" · ") : "Not enough data"}</td>
                <td className="text-xs text-muted">{last ? `${last.club}${last.to ? `, until ${last.to.slice(0, 4)}` : ""}` : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Changes({ world }: { world: GameWorld }) {
  const moves = [...(world.managerMoves ?? [])].reverse();
  if (moves.length === 0) return <Panel><Empty>No changes yet this season.</Empty></Panel>;
  return (
    <section className="card overflow-x-auto">
      <table className="table-broadcast text-sm min-w-[560px]">
        <thead><tr><th>Date</th><th>Club</th><th>What happened</th><th className="text-right">Position</th></tr></thead>
        <tbody>
          {moves.map((mv, i) => {
            const club = world.clubs[mv.clubId];
            const who = world.managers?.[mv.inId ?? mv.outId ?? ""];
            const text = mv.how === "appointed" ? "appointed" : mv.how === "sacked" ? "sacked" : mv.how === "poached" ? "left for another club" : mv.how === "contract" ? "contract not renewed" : "retired";
            return (
              <tr key={i}>
                <td className="num text-muted whitespace-nowrap">{formatDay(mv.date)}</td>
                <td>{club && <Link to={`/club/${club.id}`} className="flex items-center gap-2 hover:text-accent"><ClubBadge club={club} size={18} />{club.shortName}</Link>}</td>
                <td>{who ? <ManagerLink m={who} /> : "?"} <span className={mv.how === "sacked" ? "text-neg" : "text-muted"}>{text}</span></td>
                <td className="num text-right text-muted">{mv.position ? ordinalShort(mv.position) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** The manager box on a club page. */
export function ManagerPanel({ club }: { club: Club }) {
  const world = useWorld();
  if (!world.managers) return null;
  if (club.id === world.meta.userClubId) {
    return (
      <Panel title="Manager">
        <p className="text-sm">You. System fit at your club follows your tactics: the formation, the press and the tempo you pick.</p>
      </Panel>
    );
  }
  const m = managerOf(world, club.id);
  if (!m) {
    return (
      <Panel title="Manager">
        <p className="text-sm text-muted">A caretaker is in charge{club.vacancy ? ` since ${formatDay(club.vacancy.since)}` : ""} while the club looks for a new manager.</p>
      </Panel>
    );
  }
  const spell = [...m.career].reverse().find((s) => s.clubId === club.id && !s.to);
  const r = spell ? record([spell]) : null;
  return (
    <Panel title="Manager" action={<Link to={`/manager/${m.id}`} className="link-accent text-sm">Profile</Link>}>
      <p className="font-display text-xl font-semibold leading-tight"><ManagerLink m={m} /></p>
      <p className="text-xs text-muted">{m.nationality} · {age(world, m)} · since {m.since ? formatDay(m.since) : "–"}{m.contract ? ` · contract to ${m.contract.until.slice(0, 4)}` : ""}</p>
      <p className="text-sm mt-2">{styleLine(m)}</p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div><dt className="label">Ability</dt><dd className="num text-lg">{m.user ? userAbility(world) : Math.round(m.ability)}</dd></div>
        <div><dt className="label">Record</dt><dd className="num text-lg">{r && r.p ? `${r.w}-${r.d}-${r.l}` : "–"}</dd></div>
        <div><dt className="label">Board target</dt><dd className="num text-lg">{club.board?.expected ? ordinalShort(club.board.expected) : "–"}</dd></div>
      </dl>
    </Panel>
  );
}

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
      <PageTitle
        kicker={m.retired ? `Retired ${m.retired}` : club ? `Manager of ${club.name}` : "Out of work"}
        title={m.name}
        right={club && <Link to={`/club/${club.id}`} className="flex items-center gap-2"><ClubBadge club={club} size={48} /></Link>}
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="grid gap-5 content-start">
          <Panel title="Profile">
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">Age</dt><dd className="num">{age(world, m)}</dd>
              <dt className="text-muted">Nationality</dt><dd>{m.nationality}</dd>
              <dt className="text-muted">Ability</dt><dd className="num">{m.user ? userAbility(world) : Math.round(m.ability)}</dd>
              <dt className="text-muted">Standing</dt><dd className="num">{Math.round(m.reputation)}</dd>
              {m.contract && <><dt className="text-muted">Contract</dt><dd className="num">To June {m.contract.until.slice(0, 4)} · {money(m.contract.wage)} a year</dd></>}
              <dt className="text-muted">In this game</dt><dd className="num">{inGame.p ? `${inGame.w}-${inGame.d}-${inGame.l} (${winRate(inGame)} won)` : "–"}</dd>
            </dl>
            {m.user && <p className="text-xs text-muted mt-3">That's you. Your ability is how boards rate you: where you started (65 for a new manager, the real man's own if you play as him), moved by your last two seasons against your boards' targets and the trophies you won. Your standing rises and falls with the same results.</p>}
            {!m.real && !m.user && <p className="text-xs text-muted mt-3">A new coach, made up for the game{m.playerId ? " (a former player)" : ""}.</p>}
          </Panel>
          <Panel title="Philosophy">
            <p className="text-sm mb-3">{styleLine({ ...m, style: s })}</p>
            <ul className="grid gap-2 text-sm">
              {bars.map(([label, v]) => (
                <li key={label}>
                  <span className="flex justify-between"><span>{label}</span><span className="num text-muted">{Math.round(v * 100)}</span></span>
                  <Bar value={v * 100} tone="accent" />
                </li>
              ))}
            </ul>
            {!s.known && <p className="text-xs text-muted mt-3">He hasn't coached in these leagues lately, so there are no games to measure his style from yet.</p>}
            {s.known && s.basis === "club" && <p className="text-xs text-muted mt-3">Too new in the job for games of his own: his side plays the club's way, measured from its recent seasons.</p>}
            {s.known && s.basis === "model" && <p className="text-xs text-muted mt-3">A new coach: his style follows a real coach's, measured from that coach's games.</p>}
          </Panel>
        </div>
        <Panel title="Career" className="lg:col-span-2">
          {career.length === 0 ? <Empty>No jobs yet.</Empty> : (
            <table className="table-broadcast text-sm">
              <thead><tr><th>Club</th><th>From</th><th>To</th><th className="text-right">Record</th><th>How it ended</th></tr></thead>
              <tbody>
                {career.map((sp, i) => {
                  const c = sp.clubId ? world.clubs[sp.clubId] : null;
                  return (
                    <tr key={i}>
                      <td>{c ? <Link to={`/club/${c.id}`} className="hover:text-accent">{c.name}</Link> : sp.club}{sp.caretaker ? <span className="text-muted"> (caretaker)</span> : ""}</td>
                      <td className="num text-muted whitespace-nowrap">{sp.from.length > 4 ? formatDay(sp.from) : sp.from}</td>
                      <td className="num text-muted whitespace-nowrap">{sp.to ? (sp.to.length > 4 ? formatDay(sp.to) : sp.to) : "now"}</td>
                      <td className="num text-right">{sp.p ? `${sp.w ?? 0}-${sp.d ?? 0}-${sp.l ?? 0}` : ""}</td>
                      <td className={sp.left === "sacked" ? "text-neg" : "text-muted"}>{sp.left ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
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
    return <Panel title="Jobs"><p className="text-sm text-muted">Start a new game with your own manager to move between clubs.</p></Panel>;
  }
  if (!s) return <JobMarket />;
  const old = world.clubs[s.clubId];
  return (
    <div className="grid gap-5">
      <PageTitle kicker="Out of work" title="You've been sacked" />
      <p className="text-sm">{old.name} let you go on {formatDay(s.date)}. Your reputation: <span className="num font-semibold">{me.reputation}</span>.</p>
      <p className="text-sm text-muted">
        These clubs want to talk to you: some have a vacancy, others would replace their manager to bring you in. Choose one to carry on.
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {s.offers.map((id) => {
          const club = world.clubs[id];
          const league = world.leagues.find((l) => l.id === club.leagueId);
          const table = league ? tableFor(world, league.id) : [];
          const pos = table.findIndex((r) => r.clubId === id) + 1;
          const now = managerOf(world, id);
          return (
            <div key={id} className="card p-4 flex items-start gap-3">
              <ClubBadge club={club} size={44} />
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-semibold leading-tight">{club.name}</p>
                <p className="text-xs text-muted">
                  {league?.name}{pos ? ` · ${pos}${["th", "st", "nd", "rd"][(pos % 100 - 20) % 10] || ["th", "st", "nd", "rd"][pos % 100] || "th"}` : ""} · reputation {club.reputation}
                  {club.board?.expected ? ` · the board expects ${club.board.expected}${club.board.expected === 1 ? "st" : club.board.expected === 2 ? "nd" : club.board.expected === 3 ? "rd" : "th"}` : ""}
                </p>
                <p className="mt-1 text-xs">{now ? `${now.name} would make way.` : "The job is vacant."}</p>
                <button className="btn btn-primary mt-3 text-sm" disabled={busy}
                  onClick={async () => { await run({ type: "takeJob", clubId: id }); navigate("/dashboard"); }}>
                  Take the job
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const LABEL_TONE: Record<JobLabel, string> = {
  "Strong candidate": "bg-pos/20 text-pos",
  "In the running": "bg-accent/20 text-accent",
  "Outside chance": "bg-warn/20 text-warn",
  "No chance": "bg-white/10 text-muted",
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
    <div className="grid gap-5">
      <PageTitle kicker="Your career" title="Jobs" />
      <Panel title="Your standing">
        <p className="text-sm">
          Manager of <span className="font-semibold">{club.name}</span> · reputation <span className="num font-semibold">{me.reputation}</span>
          {me.contract && <> · contract to June <span className="num">{me.contract.until.slice(0, 4)}</span> ({money(me.contract.wage)} a year)</>}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm max-w-xs">
          <div><dt className="label">Ability</dt><dd className="num text-lg">{userAbility(world)}</dd></div>
          <div><dt className="label">Reputation</dt><dd className="num text-lg">{me.reputation}</dd></div>
        </dl>
        <p className="text-sm text-muted mt-2">
          {record.line ? `Recent seasons: ${record.line}.` : me.real ? "No full season in charge yet: boards rate you on the real man's ability until your results move it." : "No full season in charge yet: your ability is the average manager's, 65, until your results move it."}
          {" "}A board looks only at managers whose reputation is close to its club's, then rates them mostly on ability (70%) and partly on name (30%), against the other managers it could get.
        </p>
        {world.notice && <p className="text-sm mt-2">{world.notice.text}</p>}
      </Panel>

      {offers.length > 0 && (
        <Panel title="Offers">
          <div className="grid gap-3 md:grid-cols-2">
            {offers.map((l) => {
              const c = world.clubs[l.clubId];
              return (
                <div key={l.clubId} className="card p-4 flex items-start gap-3 border-accent">
                  <ClubBadge club={c} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-xl font-semibold leading-tight">{c.name}</p>
                    <p className="text-xs text-muted">
                      {l.kind === "approach" ? "They came to you" : "You applied"} · open until {l.expires ? formatDay(l.expires) : "–"} · reputation {c.reputation}
                    </p>
                    <p className="text-xs mt-1">
                      {money(managerWage(c, me.reputation))} a year{me.contract && poachFee(me, world.meta.date) > 0 ? ` · they pay ${club.shortName} ${money(poachFee(me, world.meta.date))} for your contract` : ""}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button className="btn btn-primary text-sm" disabled={busy}
                        onClick={async () => { await run({ type: "answerJob", clubId: l.clubId, accept: true }); navigate("/dashboard"); }}>
                        Take the job
                      </button>
                      <button className="btn text-sm" disabled={busy} onClick={() => run({ type: "answerJob", clubId: l.clubId, accept: false })}>
                        Turn it down
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted mt-2">Taking a job moves you there at once: your old club puts a caretaker in. Turning one down costs you nothing.</p>
        </Panel>
      )}

      <Panel title="Open jobs">
        {market.open.length === 0 ? (
          <Empty>No club is looking for a manager right now. Vacancies open when boards sack or lose their managers, most of all in the summer.</Empty>
        ) : (
          <div className="grid gap-2">{market.open.map((j) => <OpenJobRow key={j.clubId} job={j} canApply busy={busy} pending={pending.some((l) => l.clubId === j.clubId)} onApply={() => run({ type: "applyJob", clubId: j.clubId })} />)}</div>
        )}
      </Panel>

      {market.shaky.length > 0 && (
        <Panel title="Jobs that may open soon">
          <p className="text-xs text-muted mb-2">Boards running out of patience. Your chances if the job opens:</p>
          <div className="grid gap-2">{market.shaky.map((j) => <OpenJobRow key={j.clubId} job={j} />)}</div>
        </Panel>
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
    <p className="text-xs text-muted mt-1 num">
      Reputation <span className={repOk ? "text-text" : "text-neg"}>{you.reputation}</span> (they need {needs}+) · Ability <span className="text-text">{you.ability}</span>
      {rival && <> against {rival.name}'s {Math.round(rival.ability)} (reputation {rival.reputation}){ahead !== null && ahead !== 0 ? `, ${Math.abs(ahead)} ${ahead > 0 ? "ahead" : "behind"}` : ", level"}</>}
    </p>
  );
}

function OpenJobRow({ job, canApply, busy, pending, onApply }: { job: Job; canApply?: boolean; busy?: boolean; pending?: boolean; onApply?: () => void }) {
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
    <div className="flex items-start gap-3 rounded border border-line p-3">
      <ClubBadge club={c} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2">
          <Link to={`/club/${c.id}`} className="font-semibold hover:text-accent">{c.name}</Link>
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${LABEL_TONE[job.candidacy.label]}`}>{job.candidacy.label}</span>
        </p>
        <p className="text-xs text-muted">
          {league?.name}{pos ? ` · ${pos}${ordinalSuffix(pos)}` : ""} · reputation {c.reputation}
          {c.board?.expected ? ` · target ${c.board.expected}${ordinalSuffix(c.board.expected)}` : ""}
          {now ? ` · ${now.name} in charge` : " · caretaker in charge"}
        </p>
        <p className="text-xs mt-1">{job.candidacy.reason}</p>
        <Criteria job={job} />
        {status && <p className="text-xs text-accent mt-1">{status}</p>}
      </div>
      {canApply && (
        <button className="btn text-sm shrink-0" disabled={busy || !!pending || !!lead && lead.status !== "expired"} onClick={onApply}>
          Apply
        </button>
      )}
    </div>
  );
}

function ordinalSuffix(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}
