/**
 * Home screen of a save: the next match on a banner in the club's colours, then the league
 * place, form and team, the board, the league around you, top performers, squad status, the
 * inbox and the news.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { daysBetween, formatDate, formatDay } from "../../engine/calendar";
import { nextUserFixture } from "../../engine/season";
import type { Club } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { KIND_LABEL } from "../lib/inbox";
import { boardStanding, userManager } from "../../engine/managers";
import { targetWords } from "../lib/board";
import { PressPanel } from "../components/Press";
import { ClubBadge, PosTag } from "../components/bits";
import { Figure, Meter, Slab, Tile } from "../components/kit";
import { FormRow, KIND_COLOUR, Ladder, ladderAround, nth } from "../components/HomeBits";
import { matchRatingTone } from "../lib/format";
import { clubForm, seasonTotals, squad, table, teamStrength, userClub, userLeague, fixtureLabel } from "../lib/select";
import { Tip } from "../components/Tip";
import { BackupReminder } from "../components/BackupReminder";

const NEWS_LABEL: Record<string, string> = {
  results: "Results", transfers: "Transfers", rumours: "Rumours", club: "Club", injuries: "Injuries", board: "Boardroom", "real-world": "Real world",
};

export function Dashboard() {
  const world = useWorld();
  const club = userClub(world);
  const league = userLeague(world);
  const rows = table(world, league.id);
  const myIndex = rows.findIndex((r) => r.clubId === club.id);
  const me = rows[myIndex];
  const next = nextUserFixture(world);
  const lastPlayed = world.fixtures
    .filter((f) => f.result && (f.homeId === club.id || f.awayId === club.id))
    .slice(-1)[0];

  return (
    <div>
      <Tip id="home">Home is your week at a glance: the next match, where you stand, and anything waiting for an answer.</Tip>
      <NextMatch club={club} fixtureId={next?.id} />

      <ClubBand
        position={myIndex >= 0 ? nth(myIndex + 1) : "–"}
        leagueName={league.name}
        record={me ? `${me.points} pts from ${me.played} games, goal difference ${me.goalsFor - me.goalsAgainst >= 0 ? "+" : ""}${me.goalsFor - me.goalsAgainst}` : undefined}
        lastPlayedId={lastPlayed?.id}
        club={club}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 grid gap-6 content-start">
          <BackupReminder />
          <GettingStarted />
          <PressPanel />
          {club.pointsAdjustment !== 0 && (
            <Tile tone="neg" className="tile-cut">
              <Figure size="lg" label="Points adjustment" value={club.pointsAdjustment} />
            </Tile>
          )}
          <InboxBlock />
          <NewsBlock />
        </div>
        <div className="grid gap-6 content-start">
          <BoardPanel />
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-2xl">{league.shortName}</h2>
              <Link to="/table" className="link-accent text-sm">Full table</Link>
            </div>
            <Ladder world={world} leagueId={league.id} focusId={club.id} rows={ladderAround(world, league.id, club.id)} />
          </section>
          <TopPerformers clubId={club.id} />
        </div>
      </div>
    </div>
  );
}

/** The banner: home against away, the date and the competition, each side's strength and form. */
function NextMatch({ club, fixtureId }: { club: Club; fixtureId?: string }) {
  const world = useWorld();
  const f = fixtureId ? world.fixtures.find((x) => x.id === fixtureId) : undefined;
  if (!f) {
    return (
      <Slab club={club} className="mb-6">
        <div className="px-6 py-10 sm:px-8">
          <h1 className="text-5xl uppercase sm:text-7xl leading-none">Season complete</h1>
          <p className="mt-3 text-lg" style={{ color: "var(--slab-soft)" }}>Every fixture has been played. Use “Start next season” to continue.</p>
        </div>
      </Slab>
    );
  }
  const home = world.clubs[f.homeId];
  const away = world.clubs[f.awayId];
  const label = fixtureLabel(world, f);
  const isToday = f.date === world.meta.date;
  const days = daysBetween(world.meta.date, f.date);
  return (
    <Slab club={club} className="mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-6 pt-5 sm:px-8">
        <h1 className="text-2xl uppercase tracking-wide">{isToday ? "Match day" : "Next match"}</h1>
        <p className="text-base font-semibold" style={{ color: "var(--slab-soft)" }}>
          <span>{label.comp}</span><span className="mx-2 opacity-50">/</span><span>{label.stage}</span>
        </p>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 pb-9 pt-6 sm:gap-6 sm:px-8">
        <Side club={home} strength={teamStrength(world, home.id)} form={clubForm(world, home.id)} align="right" />
        <div className="text-center">
          <p className="font-display text-3xl font-bold uppercase leading-none sm:text-6xl">{isToday ? "Today" : formatDate(f.date).replace(/,? \d{4}$/, "").replace(",", "")}</p>
          <p className="num mt-2 text-sm font-semibold" style={{ color: "var(--slab-soft)" }}>{isToday ? formatDate(f.date) : days === 1 ? "Tomorrow" : `In ${days} days`}</p>
        </div>
        <Side club={away} strength={teamStrength(world, away.id)} form={clubForm(world, away.id)} align="left" />
      </div>
    </Slab>
  );
}

function Side({ club, strength, form, align }: { club: Club; strength: number; form: ("W" | "D" | "L")[]; align: "left" | "right" }) {
  return (
    <Link
      to={`/club/${club.id}`}
      className={`flex min-w-0 flex-col items-center gap-3 text-center sm:flex-row sm:gap-5 ${align === "right" ? "sm:flex-row-reverse sm:text-right" : "sm:text-left"}`}
    >
      <span className="hidden sm:block"><ClubBadge club={club} size={96} /></span>
      <span className="sm:hidden"><ClubBadge club={club} size={56} /></span>
      <span className="min-w-0">
        <span className="block font-display text-2xl font-bold uppercase leading-none sm:text-4xl lg:text-5xl">
          <span className="sm:hidden">{club.shortName}</span>
          <span className="hidden sm:inline">{club.name}</span>
        </span>
        <span className="mt-2 block text-sm" style={{ color: "var(--slab-soft)" }}>Strength <span className="num text-lg font-bold" style={{ color: "inherit" }}>{strength}</span></span>
        <span className="mt-2 hidden sm:block"><FormRow results={form} size={22} /></span>
      </span>
    </Link>
  );
}

/**
 * One band under the banner, four readings side by side: league place, form, the team and who
 * is available. Divided by rules, not boxed.
 */
function ClubBand({ position, leagueName, record, lastPlayedId, club }: { position: string; leagueName: string; record?: string; lastPlayedId?: string; club: Club }) {
  const world = useWorld();
  const players = squad(world, club.id);
  const injured = players.filter((p) => p.injury && p.injury.until > world.meta.date);
  const suspended = players.filter((p) => (p.suspendedMatches ?? 0) > 0);
  const tired = players.filter((p) => p.condition < 75 && !p.injury);
  const out = injured.length + suspended.length;
  // A squad with no fit keeper puts an outfield player in goal: say so before match day.
  const noKeeper = !players.some((p) => p.positions[0] === "GK" && !injured.includes(p) && !suspended.includes(p));
  const last = lastPlayedId ? world.fixtures.find((f) => f.id === lastPlayedId) : undefined;
  const cell = "min-w-0 px-5 py-4";
  const label = "text-sm font-medium text-muted";
  return (
    <section aria-label="Your club at a glance" className="mb-6 grid grid-cols-2 border-t-4 bg-card lg:grid-cols-[1fr_1.1fr_0.9fr_1.4fr] [&>*]:border-line max-lg:[&>*:nth-child(n+3)]:border-t lg:[&>*+*]:border-l max-lg:[&>*:nth-child(2)]:border-l" style={{ borderTopColor: "var(--color-accent)" }}>
      <Link to="/table" className={`${cell} hover:bg-card-hover`}>
        <p className={label}>{leagueName}</p>
        <p className="num mt-1 text-5xl font-extrabold leading-none text-accent">{position}</p>
        {record && <p className="mt-2 text-sm text-muted">{record}</p>}
      </Link>
      <div className={cell}>
        <p className={label}>Last five</p>
        <div className="mt-2"><FormRow results={clubForm(world, club.id)} size={30} /></div>
        {last?.result && (
          <Link to={`/match/${last.id}`} className="mt-2 block text-sm hover:text-accent">
            <span className="text-muted">Last: </span>
            <span className="num font-semibold">{world.clubs[last.homeId].shortName} {last.result.homeGoals}-{last.result.awayGoals} {world.clubs[last.awayId].shortName}</span>
          </Link>
        )}
      </div>
      <div className={cell}>
        <p className={label}>Team strength</p>
        <p className="num mt-1 text-5xl font-extrabold leading-none">{teamStrength(world, club.id)}</p>
        <p className="mt-2 text-sm text-muted"><span className="num font-semibold text-text">{club.tactics.formation}</span>, {players.length} players</p>
      </div>
      <div className={`${cell} max-lg:col-span-2`}>
        <div className="flex items-baseline justify-between gap-3">
          <p className={label}>Available</p>
          {out > 0 && <Link to="/injuries" className="link-accent whitespace-nowrap text-sm">Injury report</Link>}
        </div>
        <p className="num mt-1 text-5xl font-extrabold leading-none">
          <span className={out === 0 ? "text-pos" : out >= 4 ? "text-neg" : ""}>{players.length - out}</span>
          <span className="ml-1 text-lg font-bold text-muted">of {players.length}</span>
        </p>
        {noKeeper && (
          <p className="mt-2 text-sm font-semibold text-neg">
            No fit goalkeeper: an outfield player will go in goal. <Link to="/scout" className="underline hover:text-text">Find a keeper</Link>
          </p>
        )}
        {out + tired.length === 0 ? (
          !noKeeper && <p className="mt-2 text-sm text-muted">Everyone is fit</p>
        ) : (
          <ul className="mt-2 grid gap-0.5 text-sm">
            {injured.map((p) => (
              <li key={p.id} className="flex items-baseline gap-2">
                <span className="h-2.5 w-1.5 shrink-0 bg-neg" aria-label="Injured" />
                <Link to={`/injuries#p-${p.id}`} className="truncate font-semibold hover:text-accent" title={p.injury!.description}>{p.name}</Link>
                <span className="num ml-auto shrink-0 whitespace-nowrap text-muted">back {formatDay(p.injury!.until)}</span>
              </li>
            ))}
            {suspended.map((p) => (
              <li key={p.id} className="flex items-baseline gap-2">
                <span className="h-2.5 w-1.5 shrink-0 bg-neg" aria-label="Suspended" />
                <Link to={`/injuries#p-${p.id}`} className="truncate font-semibold hover:text-accent">{p.name}</Link>
                <span className="ml-auto shrink-0 whitespace-nowrap text-muted">suspended ({p.suspendedMatches})</span>
              </li>
            ))}
            {tired.slice(0, Math.max(0, 3 - out)).map((p) => (
              <li key={p.id} className="flex items-baseline gap-2">
                <span className="h-2.5 w-1.5 shrink-0 bg-warn" aria-label="Tired" />
                <Link to={`/player/${p.id}`} className="truncate hover:text-accent">{p.name}</Link>
                <span className="num ml-auto shrink-0 text-warn">{p.condition}%</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function TopPerformers({ clubId }: { clubId: string }) {
  const world = useWorld();
  const scorers = squad(world, clubId)
    .map((p) => ({ p, t: seasonTotals(p, world.meta.season) }))
    .filter((x) => x.t.apps > 0)
    .sort((a, b) => b.t.goals - a.t.goals || b.t.assists - a.t.assists)
    .slice(0, 5);
  return (
    <section>
      <h2 className="mb-2 text-2xl">Top performers</h2>
      {scorers.length === 0 ? (
        <Tile><p className="text-muted">No matches played yet this season.</p></Tile>
      ) : (
        <ol className="grid gap-[3px]">
          {scorers.map(({ p, t }, i) => (
            <li key={p.id}>
              <Link to={`/player/${p.id}`} className={`grid grid-cols-[auto_1fr_auto_auto_auto] items-center gap-3 bg-card px-3 hover:bg-card-hover ${i === 0 ? "py-3" : "py-2"}`}>
                <PosTag pos={p.positions[0]} />
                <span className={`truncate font-semibold ${i === 0 ? "font-display text-xl uppercase" : ""}`}>{p.name}</span>
                <span className="text-center leading-none"><span className={`num block font-extrabold ${i === 0 ? "text-3xl" : "text-xl"}`}>{t.goals}</span><span className="text-[11px] text-muted">goals</span></span>
                <span className="text-center leading-none"><span className={`num block font-bold ${i === 0 ? "text-2xl" : "text-lg"}`}>{t.assists}</span><span className="text-[11px] text-muted">assists</span></span>
                <span className={`num inline-block min-w-11 rounded-sm px-1.5 py-1 text-center text-sm font-bold ${matchRatingTone(t.avgRating)}`} title="Average rating">{t.avgRating.toFixed(2)}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function InboxBlock() {
  const world = useWorld();
  const inbox = world.inbox ?? [];
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-2xl">Inbox</h2>
        <Link to="/inbox" className="link-accent text-sm">Open inbox</Link>
      </div>
      {inbox.length === 0 ? (
        <Tile><p className="text-muted">No messages yet.</p></Tile>
      ) : (
        <ul className="grid gap-[3px]">
          {inbox.slice(0, 5).map((m) => (
            <li key={m.id}>
              <Link to={m.link && m.kind === "season" ? m.link.to : "/inbox"} className="flex items-stretch bg-card hover:bg-card-hover">
                <span className="w-1.5 shrink-0" style={{ background: KIND_COLOUR[m.kind] }} />
                <span className="min-w-0 flex-1 px-3 py-2.5">
                  <span className={`block leading-snug ${m.read ? "" : "font-semibold"}`}>{m.title}</span>
                  <span className="mt-0.5 flex gap-3 text-xs">
                    <span className="font-semibold" style={{ color: KIND_COLOUR[m.kind] }}>{KIND_LABEL[m.kind].text}</span>
                    <span className="num text-muted">{formatDate(m.date)}</span>
                  </span>
                </span>
                {!m.read && <span className="self-center pr-3 text-xs font-bold text-accent">New</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NewsBlock() {
  const world = useWorld();
  const items = world.news.slice(0, 5);
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-2xl">Latest news</h2>
        <Link to="/news" className="link-accent text-sm">All news</Link>
      </div>
      {items.length === 0 ? (
        <Tile><p className="text-muted">No news yet.</p></Tile>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((n, i) => {
            const c = n.clubIds.map((id) => world.clubs[id]).find(Boolean);
            const body = (
              <>
                <p className="text-xs font-semibold" style={{ color: "var(--slab-soft, var(--color-muted))" }}>
                  <span>{NEWS_LABEL[n.category] ?? n.category}</span><span className="num ml-3">{formatDate(n.date)}</span>
                </p>
                <p className={`mt-1 font-display font-bold leading-tight ${i === 0 ? "text-3xl" : "text-xl"}`}>{n.headline}</p>
                <p className={`mt-1 text-sm ${i === 0 ? "line-clamp-3" : "line-clamp-2"}`} style={{ color: "var(--slab-soft, var(--color-muted))" }}>{n.body}</p>
              </>
            );
            return (
              <Link key={n.id} to={`/news?story=${n.id}`} className={`block ${i === 0 ? "sm:col-span-2" : ""}`}>
                {i === 0 && c ? (
                  <Tile tone="club" club={c} className="tile-cut h-full">
                    <div className="flex items-start gap-4"><div className="min-w-0 flex-1">{body}</div><ClubBadge club={c} size={56} /></div>
                  </Tile>
                ) : (
                  <Tile className="h-full hover:bg-card-hover">{body}</Tile>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </section>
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
  const steps = [
    <><b>Continue</b> (top right) plays on to your next match day. The ▾ next to it skips a day, a week or the whole season.</>,
    <>On match day, <b>Watch match</b> shows it live: pause, change speed, make substitutions or change tactics. <b>Quick sim</b> plays it instantly.</>,
    <><Link to="/squad" className="text-accent hover:underline">Squad</Link>: pick your formation and line-up, or leave it to your assistant.</>,
    <><Link to="/transfers" className="text-accent hover:underline">Transfers</Link> and <Link to="/scout" className="text-accent hover:underline">Scout</Link>: find players (try “young fast winger under €25M”), make bids, answer offers.</>,
    <><Link to="/news" className="text-accent hover:underline">News</Link> follows your season and real football news. Everything saves automatically.</>,
  ];
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-2xl">Getting started</h2>
        <button className="text-sm text-muted underline hover:text-text" onClick={dismiss}>Hide</button>
      </div>
      <ol className="grid gap-[3px] sm:grid-cols-2">
        {steps.map((s, i) => (
          <li key={i} className={`flex gap-3 bg-card px-4 py-3 text-sm ${i === 0 ? "sm:col-span-2" : ""}`}>
            <span className="num text-3xl font-extrabold leading-none text-accent">{i + 1}</span>
            <span className="[&_b]:font-semibold [&_b]:text-text">{s}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Your board: the finish it expects, where you are, your form, how safe your job is and why. */
function BoardPanel() {
  const world = useWorld();
  const st = boardStanding(world);
  const me = userManager(world);
  // The header's job chip and the board's messages link here.
  const hash = useLocation().hash;
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (hash === "#board") ref.current?.scrollIntoView({ block: "start" }); }, [hash]);
  if (!st || !me) return null;
  const league = world.leagues.find((l) => l.id === world.clubs[world.meta.userClubId].leagueId);
  const colour = st.tone === "pos" ? "var(--color-pos)" : st.tone === "warn" ? "var(--color-warn)" : "var(--color-neg)";
  const summer = !world.meta.sackable ? null
    : st.summer < 0.1 ? "Safe: the board is happy with the season so far."
    : st.summer < 0.25 ? `Some doubt: about a ${Math.round(st.summer * 100)}% chance of a change.`
    : `At risk: about a ${Math.round(st.summer * 100)}% chance the board makes a change.`;
  return (
    <section id="board" ref={ref} className="scroll-mt-28">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-2xl">The board</h2>
        <Link to={`/manager/${me.id}`} className="link-accent text-sm">Your profile</Link>
      </div>
      <Tile tone={st.tone === "pos" ? "pos" : st.tone === "warn" ? "warn" : "neg"} className="tile-cut">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-2xl font-bold uppercase leading-none" style={{ color: colour }}>{st.label}</p>
            <p className="mt-1 text-sm opacity-75">Confidence</p>
          </div>
          <p className="num text-6xl font-extrabold leading-none">{st.confidence}</p>
        </div>
        <Meter value={st.confidence} color={colour} className="mt-3" />
        <div className="mt-4 grid grid-cols-3 gap-3">
          <div>
            <p className="text-sm opacity-75">Target</p>
            <p className="num text-2xl font-extrabold leading-tight">{st.expected ? nth(st.expected) : "–"}</p>
            {st.expected && league ? <p className="text-xs opacity-75">{st.expected > 1 ? "or higher, " : ""}{targetWords(st.expected, league)[0]}</p> : null}
          </div>
          <div>
            <p className="text-sm opacity-75">Now</p>
            <p className="num text-2xl font-extrabold leading-tight">{st.position ? nth(st.position) : "–"}</p>
            {st.position && <p className="text-xs opacity-75">of {st.n}</p>}
          </div>
          <div>
            <p className="text-sm opacity-75">Form</p>
            <div className="mt-1"><FormRow results={st.form} size={16} /></div>
          </div>
        </div>
        {st.reasons.length > 0 && (
          <ul className="mt-4 grid gap-1 text-sm">
            {st.reasons.slice(0, 3).map((r) => <li key={r} className="border-l-2 pl-2" style={{ borderColor: colour }}>{r}</li>)}
          </ul>
        )}
        {summer && <p className="mt-3 text-sm"><span className="font-semibold">If the season ended today:</span> {summer}</p>}
        <p className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <Link to="/board" className="font-semibold underline underline-offset-2 hover:text-accent">The full picture{st.reasons.length > 3 ? ` (${st.reasons.length - 3} more)` : ""}, the season's chart and the fans</Link>
          <span className="opacity-75">Your reputation <span className="num font-bold">{me.reputation}</span></span>
        </p>
      </Tile>
    </section>
  );
}
