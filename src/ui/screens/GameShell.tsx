/**
 * The in-game frame: the broadcast-style top bar with the date and the Continue
 * controls, the navigation, and the current screen.
 */
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { academyOverflow } from "../../engine/academy";
import { formatDate } from "../../engine/calendar";
import { nextUserFixture, seasonComplete, userMatchToday } from "../../engine/season";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge } from "../components/bits";
import { userClub } from "../lib/select";
import { Ticker } from "../components/Ticker";
import { useAutoSync } from "../../cloud/useAutoSync";
import { clubBand, clubWash, surfaceVars, themeVars } from "../lib/theme";
import { setSoundOn, soundOn } from "../lib/sound";
import { trophiesWon, type Trophy } from "../../engine/celebrations";
import { boardStanding } from "../../engine/managers";
import { pressOpen } from "../../engine/press";
import { money } from "../lib/format";
import { Celebration, celebrated, markCelebrated } from "../components/Celebration";
import { Tour, finishTour, tourWaiting } from "../components/Tour";
import { managerUnveil, markSigningUnveiled, primeUnveilings, recentSignings, setUnveiledClub, signingUnveiled, unveiledClub, Unveiling, type Unveil } from "../components/Unveiling";

/** The navigation: sections across the top, each section's pages in the row below. */
export const SECTIONS: { label: string; pages: { to: string; label: string }[]; also?: string[] }[] = [
  { label: "Home", pages: [{ to: "/dashboard", label: "Home" }, { to: "/board", label: "Board" }, { to: "/inbox", label: "Inbox" }, { to: "/news", label: "News" }], also: ["/review"] },
  {
    label: "Squad",
    pages: [
      { to: "/squad", label: "Squad" }, { to: "/training", label: "Training" }, { to: "/academy", label: "Academy" },
      { to: "/injuries", label: "Injuries" }, { to: "/contracts", label: "Contracts" },
    ],
  },
  {
    label: "Season",
    pages: [
      { to: "/fixtures", label: "Fixtures" }, { to: "/calendar", label: "Calendar" }, { to: "/table", label: "Table" },
      { to: "/competitions", label: "Cups" }, { to: "/leaders", label: "Stats" },
    ],
  },
  { label: "Transfers", pages: [{ to: "/transfers", label: "Transfers" }, { to: "/scout", label: "Scout" }] },
  {
    label: "Club",
    pages: [
      { to: "/finances", label: "Finances" }, { to: "/managers", label: "Managers" }, { to: "/jobs", label: "Jobs" },
      { to: "/international", label: "International" },
    ],
    also: ["/manager"],
  },
  { label: "Save", pages: [{ to: "/save", label: "Save" }, { to: "/help", label: "How to play" }] },
];

const under = (path: string, to: string) => path === to || path.startsWith(`${to}/`);
/** The section a page belongs to, or null for pages that belong to none (a player, a club, a match). */
export function sectionOf(path: string): number | null {
  const i = SECTIONS.findIndex((s) => s.pages.some((p) => under(path, p.to)) || (s.also ?? []).some((a) => under(path, a)));
  return i >= 0 ? i : null;
}

export function GameShell() {
  const world = useWorld();
  const { run, stop, busy, progressDate, error, clearError } = useGame();
  const [stopping, setStopping] = useState(false);
  useEffect(() => { if (!busy) setStopping(false); }, [busy]);
  const navigate = useNavigate();
  const path = useLocation().pathname;
  const watching = path.startsWith("/live/");
  const [menuOpen, setMenuOpen] = useState(false);
  const [sound, setSound] = useState(soundOn);
  // Big moments, one at a time and only when play has stopped (not mid-match): the user
  // unveiled at a new club, a new signing unveiled, a trophy won.
  const [trophy, setTrophy] = useState<Trophy | null>(null);
  const [unveil, setUnveil] = useState<Unveil | null>(null);
  useEffect(() => {
    if (busy || watching || trophy || unveil) return;
    const id = world.meta.id;
    const now = world.meta.userClubId;
    const was = unveiledClub(id);
    if (!was) primeUnveilings(world); // a save from before unveilings: nothing to replay
    else if (was !== now) {
      setUnveiledClub(id, now);
      setUnveil(managerUnveil(world));
      return;
    }
    const signing = recentSignings(world).find((s) => !signingUnveiled(s.key));
    if (signing) {
      markSigningUnveiled([signing.key]);
      setUnveil(signing.who);
      return;
    }
    const next = trophiesWon(world).find((t) => !celebrated(id, t.key));
    if (next) {
      markCelebrated(id, next.key);
      setTrophy(next);
    }
  }, [world, busy, watching, trophy, unveil]);
  // The guided tour, once on a new save (or again from How to play), when nothing else is showing.
  const [touring, setTouring] = useState(false);
  useEffect(() => {
    if (!busy && !watching && !trophy && !unveil && !touring && tourWaiting(world.meta.id)) setTouring(true);
  }, [world.meta.id, busy, watching, trophy, unveil, touring, path]);
  const endTour = () => { finishTour(world.meta.id); setTouring(false); };
  // Your club's two colours across the whole game: surfaces tinted with one, the accent in the
  // other (theme.ts). Set on the page itself so the background behind everything follows.
  const clubColors = world.clubs[world.meta.userClubId]?.colors;
  useEffect(() => {
    if (!clubColors) return;
    const root = document.documentElement.style;
    const vars = { ...surfaceVars(clubColors), ...(themeVars(clubColors) as Record<string, string>) };
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    return () => { for (const k of Object.keys(vars)) root.removeProperty(k); };
  }, [clubColors]);
  // The top bar's height, for things that stick under it (the live scoreboard).
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--header-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useAutoSync(world);
  const club = userClub(world);
  const next = nextUserFixture(world);
  const matchToday = userMatchToday(world);
  const complete = seasonComplete(world);
  const overflow = academyOverflow(world);
  const unread = (world.inbox ?? []).filter((m) => !m.read).length;
  const pendingOffers = (world.offers ?? []).filter((o) => o.status === "pending" && o.sellerId === club.id).length;
  const opponent = next ? world.clubs[next.homeId === club.id ? next.awayId : next.homeId] : null;
  const standing = boardStanding(world);
  // Pages outside every section (a player, a club, a match) keep the section you came from.
  const lastSection = useRef(0);
  const found = sectionOf(path);
  if (found !== null) lastSection.current = found;
  const section = found ?? lastSection.current;
  const jobTone = !standing ? "" : standing.tone === "pos" ? "text-pos" : standing.tone === "warn" ? "text-warn" : "text-neg";

  const play = async (mode: "day" | "toMatchday" | "week" | "toSeasonEnd" | "toWindow" | "toDeadline") => {
    setMenuOpen(false);
    await run({ type: "play", mode });
  };
  const simUserMatch = async () => {
    if (!next) return;
    await run({ type: "playUserMatch", fixtureId: next.id });
    navigate(`/match/${next.id}`);
  };

  // Sacked: nothing else until a new job is chosen.
  if (world.meta.sacked && path !== "/jobs") return <Navigate to="/jobs" replace />;

  return (
    // Your club's colours (set on the page, see the effect above), a band and wash across the top bar.
    <div className="min-h-screen flex flex-col">
      <header ref={headerRef} className="sticky top-0 z-30 bg-card/95 backdrop-blur border-b border-line" style={{ backgroundImage: clubWash(club.colors, 0.16) }}>
        <div className="h-1" style={{ background: clubBand(club.colors) }} aria-hidden />
        <div className="mx-auto max-w-7xl px-4 h-16 flex items-center gap-4">
          <Link to="/" className="font-display text-xl font-bold tracking-wide shrink-0 hidden sm:block" title="Back to title screen">
            P<span className="text-accent">GM</span>
          </Link>
          <Link to={`/club/${club.id}`} className="flex items-center gap-2 min-w-0" data-tour="club">
            <ClubBadge club={club} size={34} />
            <span className="min-w-0">
              <span className="block font-display text-lg font-bold leading-none truncate">{club.name}</span>
              <span className="block text-xs text-muted num">{world.meta.season} · {formatDate(world.meta.date)}</span>
            </span>
          </Link>

          {/* What's left to spend, and how safe your job is, on every page. */}
          <div className="hidden sm:flex items-center gap-4 pl-4 border-l border-line" data-tour="status">
            <Link to="/finances" className="leading-tight hover:text-accent" title="Transfer budget left: Finances">
              <span className="block label text-[10px]">Budget left</span>
              <span className="block num font-semibold text-sm">{money(club.finances.transferBudget)}</span>
            </Link>
            {standing && (
              <Link to="/board" className="leading-tight hover:opacity-80" title={`Board confidence ${standing.confidence}/100: see the board`}>
                <span className="block label text-[10px]">Your job</span>
                <span className={`block font-semibold text-sm whitespace-nowrap ${jobTone}`}>{standing.label.replace(" (sackings off)", "")}</span>
              </Link>
            )}
          </div>

          <div className="ml-auto flex items-center gap-3">
            <Link
              to="/help"
              className="grid place-items-center h-7 w-7 rounded-full border border-line-strong text-muted hover:text-text hover:border-dim font-display font-bold text-sm"
              title="How to play"
              aria-label="How to play"
              data-tour="help"
            >
              ?
            </Link>
            <button
              className="text-muted hover:text-text text-lg leading-none px-1"
              title={sound ? "Sound on: click to mute" : "Sound off: click to turn on"}
              aria-label={sound ? "Mute sound" : "Turn sound on"}
              aria-pressed={sound}
              onClick={() => { setSoundOn(!sound); setSound(!sound); }}
            >
              {sound ? "🔊" : "🔇"}
            </button>
            {next && opponent && !complete && (
              <Link to="/fixtures" className="hidden md:flex items-center gap-2 text-sm text-muted hover:text-text">
                <span className="label">{matchToday ? "Today" : "Next"}</span>
                <span>{next.homeId === club.id ? "vs" : "at"}</span>
                <ClubBadge club={opponent} size={20} />
                <span className="text-text">{opponent.shortName}</span>
                {!matchToday && <span className="num">{formatDate(next.date)}</span>}
              </Link>
            )}

            {!watching && pressOpen(world) && (
              <Link to="/dashboard#press" className="btn" title="The press are waiting: answer before it lapses">Press</Link>
            )}
            <div className="flex items-center gap-3" data-tour="continue">
            {watching ? (
              <span className="flex items-center gap-2 label"><span className="h-2 w-2 rounded-full bg-accent animate-pulse" />Live match</span>
            ) : overflow ? (
              <Link to="/academy" className="btn btn-primary" title="Promote or release players to play on">
                Academy full: {overflow.count}/{overflow.limit}
              </Link>
            ) : complete ? (
              <button className="btn btn-primary" disabled={busy} onClick={() => play("day")}>
                Start next season
              </button>
            ) : matchToday ? (
              <>
                <Link to="/squad" className="btn hidden sm:inline-flex">Team</Link>
                <button className="btn" disabled={busy} onClick={simUserMatch} title="Simulate instantly">
                  Quick sim
                </button>
                <button className="btn btn-primary" disabled={busy} onClick={() => next && navigate(`/live/${next.id}`)}>
                  Watch match
                </button>
              </>
            ) : (
              <div className="relative flex">
                <button className="btn btn-primary rounded-r-none" disabled={busy} onClick={() => play("toMatchday")}>
                  Continue
                </button>
                <button
                  className="btn btn-primary rounded-l-none border-l border-l-on-accent/30 px-2"
                  disabled={busy}
                  aria-label="More options"
                  onClick={() => setMenuOpen((o) => !o)}
                >
                  ▾
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-full mt-1 w-72 card p-1 shadow-xl z-40">
                    <MenuItem onClick={() => play("day")}>Next day</MenuItem>
                    <MenuItem onClick={() => play("week")}>Next week</MenuItem>
                    <MenuItem onClick={() => play("toMatchday")}>To next match day</MenuItem>
                    <MenuItem onClick={() => play("toWindow")}>To next transfer window ({nextWindowLabel(world.meta.date)})</MenuItem>
                    <MenuItem onClick={() => play("toDeadline")}>To transfer deadline day ({deadlineLabel(world.meta.date)})</MenuItem>
                    <MenuItem onClick={() => play("toSeasonEnd")}>Simulate to end of season</MenuItem>
                  </div>
                )}
              </div>
            )}
            </div>
          </div>
        </div>
        <nav aria-label="Sections" data-tour="sections" className="mx-auto max-w-7xl px-4 flex gap-1 overflow-x-auto">
          {SECTIONS.map((sec, i) => {
            const active = i === section;
            const badge = sec.label === "Home" ? unread : sec.label === "Transfers" ? pendingOffers : 0;
            return (
              <Link
                key={sec.label}
                to={sec.pages[0].to}
                aria-current={active ? "true" : undefined}
                data-tour={`nav-${sec.label.toLowerCase()}`}
                className={`font-display uppercase tracking-wider text-sm px-3 py-2 border-b-2 whitespace-nowrap ${
                  active ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
                }`}
              >
                {sec.label}
                {badge > 0 && <span aria-hidden="true" className="ml-1.5 rounded-full bg-accent px-1.5 text-[11px] text-on-accent num">{badge > 99 ? "99+" : badge}</span>}
              </Link>
            );
          })}
        </nav>
        {SECTIONS[section].pages.length > 1 && (
          <nav aria-label="Pages" className="border-t border-line bg-bg/30">
            <div className="mx-auto max-w-7xl px-4 flex gap-1 overflow-x-auto">
              {SECTIONS[section].pages.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  data-tour-page={n.to}
                  end={n.to === "/dashboard"}
                  className={({ isActive }) =>
                    `text-sm px-3 py-1.5 rounded-md my-1 whitespace-nowrap ${isActive ? "bg-card-hover text-text font-semibold" : "text-muted hover:text-text"}`
                  }
                >
                  {n.label}
                  {n.to === "/inbox" && unread > 0 && (
                    <span aria-hidden="true" className="ml-1.5 rounded-full bg-accent px-1.5 text-[11px] text-on-accent num">{unread > 99 ? "99+" : unread}</span>
                  )}
                  {n.to === "/transfers" && pendingOffers > 0 && (
                    <span aria-hidden="true" className="ml-1.5 rounded-full bg-accent px-1.5 text-[11px] text-on-accent num">{pendingOffers}</span>
                  )}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>

      <Ticker />
      {unveil && <Unveiling club={club} who={unveil} onDone={() => setUnveil(null)} />}
      {touring && <Tour onDone={endTour} />}
      {trophy && <Celebration trophy={trophy} club={club} season={world.meta.season} onClose={() => setTrophy(null)} />}

      {error && (
        <div className="mx-auto max-w-7xl w-full px-4 mt-3">
          <div className="card border-neg p-3 flex justify-between gap-3 text-sm">
            <span className="text-neg">{error}</span>
            <button className="text-muted hover:text-text" onClick={clearError}>Dismiss</button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl w-full px-4 py-6 flex-1">
        <Outlet />
      </main>

      {busy && (
        <div className="fixed inset-x-0 bottom-0 z-40 bg-card border-t border-accent/60">
          <div className="mx-auto max-w-7xl px-4 py-2 flex items-center gap-3 text-sm">
            <span className="h-2 w-2 rounded-full bg-accent animate-pulse" aria-hidden />
            <span className="font-display uppercase tracking-wider">{stopping ? "Stopping" : "Simulating"}</span>
            {progressDate && <span className="num text-muted">{formatDate(progressDate)}</span>}
            {!watching && (
              <button className="btn ml-auto text-xs py-1" disabled={stopping} onClick={() => { setStopping(true); stop(); }}>
                Stop
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="w-full text-left px-3 py-2 rounded hover:bg-card-hover font-display uppercase tracking-wide text-sm">
      {children}
    </button>
  );
}

/** When the next transfer window opens: 1 June or 1 January. */
function nextWindowLabel(date: string): string {
  const year = Number(date.slice(0, 4));
  const md = date.slice(5);
  if (md < "06-01") return `1 Jun ${year}`;
  return `1 Jan ${year + 1}`;
}

/** Deadline day of the window that is open, or of the next one: 31 August or 31 January. */
function deadlineLabel(date: string): string {
  const year = Number(date.slice(0, 4));
  const md = date.slice(5);
  if (md < "01-31") return `31 Jan ${year}`;
  if (md < "08-31") return `31 Aug ${year}`;
  return `31 Jan ${year + 1}`;
}
