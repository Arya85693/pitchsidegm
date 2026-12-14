/**
 * Home screen of a save: next match, league position, form, news, squad alerts.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { formatDate, formatDay } from "../../engine/calendar";
import { nextUserFixture } from "../../engine/season";
import { useWorld } from "../../game/GameContext";
import { KIND_LABEL } from "../lib/inbox";
import { boardStanding, userManager } from "../../engine/managers";
import { targetWords } from "../lib/board";
import { PressPanel } from "../components/Press";
import { Bar, ClubBadge, ClubLink, Empty, FormDots, Panel, PlayerLink, PosTag } from "../components/bits";
import { clubForm, seasonTotals, squad, table, teamStrength, userClub, userLeague, fixtureLabel } from "../lib/select";

export function Dashboard() {
  const world = useWorld();
  const club = userClub(world);
  const league = userLeague(world);
  const rows = table(world, league.id);
  const myIndex = rows.findIndex((r) => r.clubId === club.id);
  const next = nextUserFixture(world);
  const players = squad(world, club.id);
  const injured = players.filter((p) => p.injury && p.injury.until > world.meta.date);
  const suspended = players.filter((p) => (p.suspendedMatches ?? 0) > 0);
  const tired = players.filter((p) => p.condition < 75 && !p.injury);
  const lastPlayed = world.fixtures
    .filter((f) => f.result && (f.homeId === club.id || f.awayId === club.id))
    .slice(-1)[0];
  const scorers = players
    .map((p) => ({ p, t: seasonTotals(p, world.meta.season) }))
    .filter((x) => x.t.apps > 0)
    .sort((a, b) => b.t.goals - a.t.goals || b.t.assists - a.t.assists)
    .slice(0, 5);

  const windowStart = Math.max(0, Math.min(myIndex - 3, rows.length - 7));
  const nearby = rows.slice(windowStart, windowStart + 7);

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="lg:col-span-2 grid gap-5">
        <GettingStarted />
        <PressPanel />
        {next ? (
          <NextMatch fixtureId={next.id} />
        ) : (
          <Panel title="Season complete">
            <p className="text-muted">Every fixture has been played. Use “Start next season” to continue.</p>
          </Panel>
        )}

        <div className="grid gap-5 md:grid-cols-2">
          <Panel title="Form" action={<span className="label">Last 5</span>}>
            <FormDots results={clubForm(world, club.id)} />
            {lastPlayed && (
              <Link to={`/match/${lastPlayed.id}`} className="mt-4 flex items-center gap-2 text-sm hover:text-accent">
                <span className="label">Last result</span>
                <span className="num font-semibold">
                  {world.clubs[lastPlayed.homeId].shortName} {lastPlayed.result!.homeGoals}-{lastPlayed.result!.awayGoals} {world.clubs[lastPlayed.awayId].shortName}
                </span>
              </Link>
            )}
          </Panel>
          <Panel
            title="Squad status"
            action={injured.length + suspended.length > 0 && <Link to="/injuries" className="link-accent text-sm whitespace-nowrap">Injury report</Link>}
          >
            {injured.length + suspended.length + tired.length === 0 ? (
              <p className="text-pos text-sm">Everyone is fit and available.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {injured.map((p) => (
                  <li key={p.id}>
                    <Link
                      to={`/injuries#p-${p.id}`}
                      title="Open the injury report"
                      className="group -mx-2 flex items-start gap-2 rounded px-2 py-1 hover:bg-white/5"
                    >
                      <span className="text-neg font-bold leading-5">+</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="truncate whitespace-nowrap group-hover:text-accent">{p.name}</span>
                          <span className="num shrink-0 whitespace-nowrap text-muted">back {formatDay(p.injury!.until)}</span>
                        </span>
                        <span className="block truncate text-xs text-muted">{p.injury!.description}</span>
                      </span>
                    </Link>
                  </li>
                ))}
                {suspended.map((p) => (
                  <li key={p.id}>
                    <Link
                      to={`/injuries#p-${p.id}`}
                      className="group -mx-2 flex items-center gap-2 rounded px-2 py-1 hover:bg-white/5"
                    >
                      <span className="inline-block h-3 w-2 shrink-0 bg-neg rounded-[1px]" />
                      <span className="truncate whitespace-nowrap group-hover:text-accent">{p.name}</span>
                      <span className="ml-auto shrink-0 whitespace-nowrap text-muted">suspended ({p.suspendedMatches})</span>
                    </Link>
                  </li>
                ))}
                {tired.slice(0, 4).map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <span className="text-warn">◐</span>
                    <PlayerLink player={p} />
                    <span className="text-muted">condition {p.condition}%</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>


        <Panel title="Inbox" action={<Link to="/inbox" className="link-accent text-sm">Open inbox</Link>}>
          {(world.inbox ?? []).length === 0 ? (
            <Empty>No messages yet.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {(world.inbox ?? []).slice(0, 5).map((m) => (
                <li key={m.id}>
                  <Link to={m.link && m.kind === "season" ? m.link.to : "/inbox"} className="flex items-start gap-3 py-2 hover:text-accent">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${m.read ? "bg-line" : "bg-accent"}`} />
                    <span className="min-w-0 flex-1">
                      <span className={`block leading-snug ${m.read ? "" : "font-semibold"}`}>{m.title}</span>
                      <span className="block text-xs text-muted">{KIND_LABEL[m.kind].text} · {formatDate(m.date)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Latest news" action={<Link to="/news" className="link-accent text-sm">All news</Link>}>
          {world.news.length === 0 ? (
            <Empty>No news yet.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {world.news.slice(0, 5).map((n) => (
                <li key={n.id} className="py-2.5">
                  <p className="label">{n.category.replace("-", " ")} · {formatDate(n.date)}</p>
                  <p className="font-display text-lg font-semibold leading-snug">{n.headline}</p>
                  <p className="text-sm text-muted">{n.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-5 content-start">
        <BoardPanel />
        <Panel title={league.name} action={<Link to="/table" className="link-accent text-sm">Full table</Link>}>
          <table className="table-broadcast text-sm">
            <thead>
              <tr><th>#</th><th>Club</th><th className="text-right">P</th><th className="text-right">GD</th><th className="text-right">Pts</th></tr>
            </thead>
            <tbody>
              {nearby.map((r) => {
                const i = rows.indexOf(r);
                const mine = r.clubId === club.id;
                return (
                  <tr key={r.clubId} className={mine ? "bg-accent-soft" : ""}>
                    <td className="num w-6">{i + 1}</td>
                    <td><ClubLink club={world.clubs[r.clubId]} short /></td>
                    <td className="num text-right">{r.played}</td>
                    <td className="num text-right">{r.goalsFor - r.goalsAgainst}</td>
                    <td className="num text-right font-bold">{r.points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        <Panel title="Top performers">
          {scorers.length === 0 ? (
            <Empty>No matches played yet this season.</Empty>
          ) : (
            <table className="table-broadcast text-sm">
              <thead><tr><th>Player</th><th className="text-right">G</th><th className="text-right">A</th><th className="text-right">Avg</th></tr></thead>
              <tbody>
                {scorers.map(({ p, t }) => (
                  <tr key={p.id}>
                    <td className="flex items-center gap-2"><PosTag pos={p.positions[0]} /><PlayerLink player={p} /></td>
                    <td className="num text-right">{t.goals}</td>
                    <td className="num text-right">{t.assists}</td>
                    <td className="num text-right">{t.avgRating.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <Panel title="Club">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-muted">Team strength</dt><dd className="num text-right font-semibold">{teamStrength(world, club.id)}</dd>
            <dt className="text-muted">Squad size</dt><dd className="num text-right">{players.length}</dd>
            <dt className="text-muted">Formation</dt><dd className="num text-right">{club.tactics.formation}</dd>
            {club.pointsAdjustment !== 0 && (<><dt className="text-neg">Points adjustment</dt><dd className="num text-right text-neg">{club.pointsAdjustment}</dd></>)}
          </dl>
        </Panel>
      </div>
    </div>
  );
}

function NextMatch({ fixtureId }: { fixtureId: string }) {
  const world = useWorld();
  const f = world.fixtures.find((x) => x.id === fixtureId)!;
  const home = world.clubs[f.homeId];
  const away = world.clubs[f.awayId];
  const label = fixtureLabel(world, f);
  const isToday = f.date === world.meta.date;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-raised border-b border-line">
        <span className="label">{isToday ? "Match day" : "Next match"} · {label.comp} · {label.stage}</span>
        <span className="num text-sm text-muted">{formatDate(f.date)}</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4 px-3 sm:px-6 py-6">
        <Side club={home} strength={teamStrength(world, home.id)} form={clubForm(world, home.id)} align="right" />
        <span className="font-display text-2xl sm:text-4xl font-bold text-dim">VS</span>
        <Side club={away} strength={teamStrength(world, away.id)} form={clubForm(world, away.id)} align="left" />
      </div>
    </section>
  );
}

function Side({ club, strength, form, align }: { club: ReturnType<typeof userClub>; strength: number; form: ("W" | "D" | "L")[]; align: "left" | "right" }) {
  return (
    <Link
      to={`/club/${club.id}`}
      className={`flex flex-col sm:flex-row items-center gap-2 sm:gap-4 text-center ${align === "right" ? "sm:flex-row-reverse sm:text-right" : "sm:text-left"}`}
    >
      <ClubBadge club={club} size={64} />
      <span className="min-w-0">
        <span className="block font-display text-xl sm:text-2xl md:text-3xl font-bold leading-tight">
          <span className="sm:hidden">{club.shortName}</span>
          <span className="hidden sm:inline">{club.name}</span>
        </span>
        <span className="block text-sm text-muted">Strength <span className="num text-text">{strength}</span></span>
        <span className="mt-1 block"><FormDots results={form} /></span>
      </span>
    </Link>
  );
}

/**
 * First weeks of a new save (Phase 14): what to press and where things are, for someone
 * who has never played a management game. Hidden once dismissed, or after three matches.
 */
function GettingStarted() {
  const world = useWorld();
  const key = `pitchsidegm:tips:${world.meta.id}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === "1");
  const me = world.meta.userClubId;
  const played = world.fixtures.filter((f) => f.result && !f.real && (f.homeId === me || f.awayId === me)).length;
  if (hidden || world.history.length > 0 || played >= 3) return null;
  const dismiss = () => {
    localStorage.setItem(key, "1");
    setHidden(true);
  };
  return (
    <Panel title="Getting started" action={<button className="text-xs text-muted hover:text-text underline" onClick={dismiss}>Hide</button>}>
      <ol className="grid gap-2 text-sm list-decimal pl-5 marker:text-accent">
        <li><span className="text-text font-semibold">Continue</span> (top right) plays on to your next match day. The ▾ next to it skips a day, a week or the whole season.</li>
        <li>On match day, <span className="text-text font-semibold">Watch match</span> shows it live: pause, change speed, make substitutions or change tactics. <span className="text-text font-semibold">Quick sim</span> plays it instantly.</li>
        <li><Link to="/squad" className="text-accent hover:underline">Squad</Link>: pick your formation and line-up, or leave it to your assistant.</li>
        <li><Link to="/transfers" className="text-accent hover:underline">Transfers</Link> and <Link to="/scout" className="text-accent hover:underline">Scout</Link>: find players (try “young fast winger under €25M”), make bids, answer offers.</li>
        <li><Link to="/news" className="text-accent hover:underline">News</Link> follows your season and real football news. Everything saves automatically.</li>
      </ol>
    </Panel>
  );
}

/** Your board: the finish it expects, where you are, your form, how safe your job is and why. */
function BoardPanel() {
  const world = useWorld();
  const st = boardStanding(world);
  const me = userManager(world);
  // The header's job chip and the board's messages link here.
  const hash = useLocation().hash;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (hash === "#board") ref.current?.scrollIntoView({ block: "start" }); }, [hash]);
  if (!st || !me) return null;
  const league = world.leagues.find((l) => l.id === world.clubs[world.meta.userClubId].leagueId);
  const tone = st.tone === "pos" ? "text-pos" : st.tone === "warn" ? "text-warn" : "text-neg";
  const bar = st.tone === "pos" ? "pos" : st.tone === "warn" ? "accent" : "neg";
  const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th"}`;
  const summer = !world.meta.sackable ? null
    : st.summer < 0.1 ? "Safe: the board is happy with the season so far."
    : st.summer < 0.25 ? `Some doubt: about a ${Math.round(st.summer * 100)}% chance of a change.`
    : `At risk: about a ${Math.round(st.summer * 100)}% chance the board makes a change.`;
  return (
    <div id="board" ref={ref} className="scroll-mt-28">
      <Panel title="The board" action={<Link to={`/manager/${me.id}`} className="link-accent text-sm">Your profile</Link>}>
        <div className="flex items-baseline justify-between gap-3">
          <span className={`font-display text-xl font-bold uppercase ${tone}`}>{st.label}</span>
          <span className="num text-sm text-muted">Confidence {st.confidence}/100</span>
        </div>
        <div className="mt-2"><Bar value={st.confidence} tone={bar} /></div>
        <dl className="grid grid-cols-3 gap-3 text-sm mt-4">
          <div>
            <dt className="label">Target</dt>
            <dd className="num font-semibold">{st.expected ? `${nth(st.expected)}${st.expected > 1 ? " or higher" : ""}` : "–"}</dd>
            {st.expected && league ? <dd className="text-xs text-muted">{targetWords(st.expected, league)[0]}</dd> : null}
          </div>
          <div><dt className="label">Now</dt><dd className="num font-semibold">{st.position ? `${nth(st.position)} of ${st.n}` : "–"}</dd></div>
          <div><dt className="label">Form</dt><dd>{st.form.length ? <FormDots results={st.form} /> : <span className="text-muted">–</span>}</dd></div>
        </dl>
        {st.reasons.length > 0 && (
          <ul className="mt-4 space-y-1 text-sm">
            {st.reasons.slice(0, 3).map((r) => <li key={r} className="flex gap-2"><span className="text-accent">•</span><span>{r}</span></li>)}
          </ul>
        )}
        <p className="mt-2 text-sm"><Link to="/board" className="link-accent">The full picture{st.reasons.length > 3 ? ` (${st.reasons.length - 3} more)` : ""}, the season's chart and the fans</Link></p>
        {summer && (
          <p className="mt-3 text-sm"><span className="label mr-2">If the season ended today</span>{summer}</p>
        )}
        <p className="mt-3 text-xs text-muted">Your reputation {me.reputation}. The board warns you in your inbox before it acts.</p>
      </Panel>
    </div>
  );
}
