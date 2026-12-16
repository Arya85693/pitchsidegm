/**
 * The guided tour on a new save. It starts on the top bar, then walks section by section through
 * every page of the game, opening each one and pointing at the thing on it that matters most.
 * A stop names what it points at in order of preference: a data-tour="..." name, "sel:" and a CSS
 * selector, or "tab:" and a page's link in the row of pages; the first one on screen wins, and a stop
 * with nothing to point at shows its card in the middle. Top-bar stops not on screen (the budget on
 * a phone) are passed over. A page the tour opens has its first-visit tip marked as seen, since the
 * tour has just explained it. Shown once per save; How to play can start it again.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { markTipSeen } from "./Tip";

type Stop = {
  /** Which part of the game this belongs to, shown on the card. */
  section: string;
  /** The page to open first; top-bar stops have none and stay where they are. */
  path?: string;
  /** What to point at, best first. */
  target: string[];
  title: string;
  text: string;
  /** The page's first-visit tip, marked seen when the tour opens the page. */
  tip?: string;
};

export const TOUR: Stop[] = [
  // The top bar, on every page.
  { section: "The top bar", target: ["club"], title: "Your club", text: "Your club, the season and today's date. Click the badge for the club's page: its history, ground and records." },
  { section: "The top bar", target: ["status"], title: "Money and your job", text: "What's left of your transfer budget, and how the board rates you. Both are on every page." },
  { section: "The top bar", target: ["continue"], title: "Moving time on", text: "Continue plays the days up to your next match. The arrow beside it moves a day, a week, or on to the transfer window. On match day this becomes Watch match and Quick sim." },
  { section: "The top bar", target: ["sections"], title: "Six sections", text: "Everything sits under these six sections, and each one opens a row of pages underneath. The tour now opens every page in turn." },

  // Home.
  { section: "Home", path: "/dashboard", tip: "home", target: ["sel:[aria-label=\"Your club at a glance\"]", "tab:/dashboard"], title: "Home", text: "Your week at a glance: league position, the last five results, team strength and who's fit. Above it is your next match; further down, your best performers, the latest messages and news." },
  { section: "Home", path: "/board", tip: "board", target: ["sel:[aria-labelledby=\"board-expects\"]", "tab:/board"], title: "The board", text: "Where the board expects you to finish, worked out from your squad's strength. Results well below that over a run of games cost you the job; one bad week doesn't." },
  { section: "Home", path: "/inbox", tip: "inbox", target: ["inbox-list", "tab:/inbox"], title: "Inbox", text: "Messages from the board, your staff and other clubs. Bids for your players and contract talks open straight from the message, and the ones waiting for an answer come first." },
  { section: "Home", path: "/news", tip: "news", target: ["page", "tab:/news"], title: "News", text: "Transfers, sackings and results from around the game, along with real football news as it breaks." },

  // Squad.
  { section: "Squad", path: "/squad", tip: "squad", target: ["pitch", "tab:/squad"], title: "Team sheet", text: "Your starting eleven. Drag a player onto the pitch or the bench to change it; the colour on each card shows how well he suits that position. Tired players are weaker, so rotate in a busy week." },
  { section: "Squad", path: "/squad?tab=tactics", target: ["tactics-style", "tab:/squad"], title: "Tactics", text: "Pick a formation, then how the team plays: mentality, pressing, tempo and width. Pressing wants stamina and pace, possession wants good passers, direct play wants pace and strength." },
  { section: "Squad", path: "/squad?tab=room", target: ["sel:main [role=tablist]", "tab:/squad"], title: "The rest of the squad", text: "Dressing room shows morale and every player's mood. Squad stats has the season's numbers, and Squad list has every player with his contract and value." },
  { section: "Squad", path: "/training", tip: "training", target: ["sel:[aria-label=\"Training intensity\"]", "page", "tab:/training"], title: "Training", text: "How hard the whole squad works. Harder training brings young players on faster but causes more injuries. Below, give each player a focus or a new position to learn." },
  { section: "Squad", path: "/academy", tip: "academy", target: ["page", "tab:/academy"], title: "Academy", text: "Your youngsters. A new intake arrives every year; promote the best to the first team. When the academy is full you have to promote or release someone before you can play on." },
  { section: "Squad", path: "/injuries", tip: "injuries", target: ["page", "tab:/injuries"], title: "Injuries", text: "Who's injured or suspended, what's wrong and roughly when he'll be back." },
  { section: "Squad", path: "/contracts", tip: "contracts", target: ["page", "tab:/contracts"], title: "Contracts", text: "Every deal, grouped by when it ends. Renew a player before his contract runs out or he leaves for nothing: click his name and the talks with his agent open." },

  // Season.
  { section: "Season", path: "/fixtures", tip: "fixtures", target: ["sel:main section.card", "page", "tab:/fixtures"], title: "Fixtures", text: "Every match you have this season, in every competition. Open a played match for its report: goals, stats and player ratings." },
  { section: "Season", path: "/calendar", tip: "calendar", target: ["page", "tab:/calendar"], title: "Calendar", text: "The season month by month: your matches, transfer windows and international breaks." },
  { section: "Season", path: "/table", tip: "table", target: ["sel:main table", "page", "tab:/table"], title: "Table", text: "Your league table. Every league in the game plays out, so you can switch to any of them." },
  { section: "Season", path: "/competitions", tip: "cups", target: ["page", "tab:/competitions"], title: "Cups", text: "The domestic cups and Europe: draws, groups and results as they happen." },
  { section: "Season", path: "/leaders", tip: "stats", target: ["page", "tab:/leaders"], title: "Stats", text: "Top scorers, assists and ratings, for any league." },

  // Transfers.
  { section: "Transfers", path: "/transfers?tab=search", tip: "transfers", target: ["sel:main [role=tablist]", "tab:/transfers"], title: "Transfers", text: "Search players, keep a shortlist, see who your scout recommends, follow every negotiation and look back at done deals. Bids for your own players land in Negotiations." },
  { section: "Transfers", path: "/transfers?tab=search", target: ["search-position", "sel:main form", "tab:/transfers"], title: "Searching for players", text: "Pick a position group, then the exact position, and set rating, age, price and fit. Fit is how well a player suits your tactics. Make an offer from his page, then agree his wages." },
  { section: "Transfers", path: "/scout", tip: "scout", target: ["sel:main form", "tab:/scout"], title: "Scout", text: "Ask your scout in plain words, like \"fast left back under 23\", or use the filters below. Players who can also play the position you want are listed after the specialists." },

  // Club.
  { section: "Club", path: "/finances", tip: "finances", target: ["sel:main .slab-split", "tab:/finances"], title: "Finances", text: "Cash, the transfer budget and the wage budget: fees come out of one and wages out of the other. The tabs below show the accounts, the wage bill and the financial rules checked after each season." },
  { section: "Club", path: "/managers", tip: "managers", target: ["page", "tab:/managers"], title: "Managers", text: "Every manager in the game, with his style and record, and the sackings and appointments as they happen." },
  { section: "Club", path: "/jobs", target: ["page", "tab:/jobs"], title: "Jobs", text: "Open jobs at other clubs, and the ones that may open soon. If the board sacks you, this is where you pick your next club." },
  { section: "Club", path: "/international", tip: "international", target: ["page", "tab:/international"], title: "International", text: "National teams, their tournaments and world rankings, and which of your players are called up." },

  // Save.
  { section: "Save", path: "/save", target: ["page", "tab:/save"], title: "Save", text: "The game saves in this browser as you play. Back up to a file for another device, pick 2D or 3D for matches, or turn the tips off." },
  { section: "Save", target: ["help"], title: "Help is always here", text: "How to play explains each part of the game, and can run this tour again." },
];

const TOUR_KEY = (saveId: string) => `pgm.tour.${saveId}`;
/** Marks a brand-new save so its first visit gets the tour. */
export function queueTour(saveId: string) {
  try { localStorage.setItem(TOUR_KEY(saveId), "todo"); } catch { /* storage off: no tour */ }
}
export function tourWaiting(saveId: string): boolean {
  try { return localStorage.getItem(TOUR_KEY(saveId)) === "todo"; } catch { return false; }
}
export function finishTour(saveId: string) {
  try { localStorage.setItem(TOUR_KEY(saveId), "done"); } catch { /* ignore */ }
}

function selector(target: string): string {
  if (target.startsWith("sel:")) return target.slice(4);
  if (target.startsWith("tab:")) return `[data-tour-page="${target.slice(4)}"]`;
  return `[data-tour="${target}"]`;
}
/** The first element a stop can point at that is on screen (has a size), and which target it was. */
function find(targets: string[]): { el: HTMLElement; target: string } | null {
  for (const target of targets) {
    for (const el of document.querySelectorAll<HTMLElement>(selector(target))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { el, target };
    }
  }
  return null;
}

/** The height of the sticky top bar, which covers the top of the page. */
function headerHeight(): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 0;
}
/**
 * Scrolls a page's target into view: centred if it fits under the top bar with room for the card,
 * otherwise its top just under the top bar, so a tall section is seen from its start. Things in the
 * top bar itself only need scrolling sideways (the section links on a phone).
 */
function bringIntoView(el: HTMLElement, onPage: boolean) {
  if (!onPage) { el.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
  const r = el.getBoundingClientRect();
  const top = headerHeight();
  const room = window.innerHeight - top - 260;
  const y = r.height <= room ? r.top - top - (window.innerHeight - top - r.height) / 2 + 60 : r.top - top - 16;
  window.scrollBy({ top: y, behavior: "instant" as ScrollBehavior });
}

/** How long to wait for a page the tour opened before showing its card without a pointer. */
const WAIT_MS = 6000;

export function Tour({ onDone }: { onDone: () => void }) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const here = pathname + search;
  // Fixed when the tour starts, so the count doesn't move as pages open.
  const [stops] = useState(() => TOUR.filter((s) => s.path || find(s.target)));
  const [i, setI] = useState(0);
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [pointing, setPointing] = useState("");
  const [waiting, setWaiting] = useState(true);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardH, setCardH] = useState(220);
  const card = useRef<HTMLDivElement>(null);
  const stop = stops[i];

  // Open the stop's page; its tip is covered by the tour.
  useEffect(() => {
    if (!stop?.path) return;
    if (stop.tip) markTipSeen(stop.tip);
    if (here !== stop.path) navigate(stop.path);
    // Only when the stop changes: navigating changes `here`, which must not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop]);

  // Wait for the thing to point at (a page can take a moment to load), then bring it into view.
  useEffect(() => {
    if (!stop) return;
    setEl(null);
    setPointing("");
    setWaiting(true);
    const t0 = performance.now();
    let raf = 0;
    const look = () => {
      const onPage = !stop.path || here === stop.path;
      const found = onPage ? find(stop.target) : null;
      if (found) {
        bringIntoView(found.el, !!stop.path);
        setEl(found.el);
        setPointing(found.target);
        setWaiting(false);
      } else if (performance.now() - t0 > WAIT_MS) setWaiting(false);
      else raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [stop, here]);

  const measure = useCallback(() => {
    setRect(el && el.isConnected ? el.getBoundingClientRect() : null);
  }, [el]);
  useLayoutEffect(measure, [measure]);
  useEffect(() => {
    // Pages settle as their data and images arrive, so the pointer follows for a while.
    const tick = window.setInterval(measure, 250);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.clearInterval(tick); window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [measure]);
  useLayoutEffect(() => {
    const h = card.current?.offsetHeight;
    if (h && h !== cardH) setCardH(h);
  });
  useEffect(() => { card.current?.focus(); }, [i, waiting]);

  const last = i === stops.length - 1;
  const next = useCallback(() => {
    if (i < stops.length - 1) setI(i + 1);
    else { onDone(); navigate("/dashboard"); }
  }, [i, stops.length, onDone, navigate]);
  const back = useCallback(() => setI((n) => Math.max(n - 1, 0)), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDone();
      else if (e.key === "ArrowRight" && !last) next();
      else if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onDone, next, back, last]);

  if (!stop) return null;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const W = Math.min(360, vw - 24);
  const pad = 6;
  // The part of the target inside the window: a tall page section is cut at the edges.
  const hole = rect && {
    left: Math.max(4, rect.left - pad),
    // A page's target stops at the top bar, which sits over the page.
    top: Math.max(stop.path ? headerHeight() + 4 : 4, rect.top - pad),
    right: Math.min(vw - 4, rect.right + pad),
    bottom: Math.min(vh - 4, rect.bottom + pad),
  };
  let left = (vw - W) / 2;
  let top = (vh - cardH) / 2;
  if (hole) {
    left = Math.max(12, Math.min((hole.left + hole.right) / 2 - W / 2, vw - W - 12));
    if (hole.bottom + 14 + cardH < vh - 8) top = hole.bottom + 14;
    else if (hole.top - 14 - cardH > 8) top = hole.top - 14 - cardH;
    else top = vh - cardH - 12; // no room either side: over the bottom of the target
  }

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Guided tour" data-pointing={pointing}>
      {hole ? (
        // The page dimmed around the thing being explained.
        <div className="tour-hole" style={{ left: hole.left, top: hole.top, width: hole.right - hole.left, height: hole.bottom - hole.top }} aria-hidden />
      ) : (
        <div className="tour-dim" aria-hidden />
      )}
      {!waiting && (
        <div ref={card} tabIndex={-1} className="tour-card" style={{ left, top, width: W }}>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-xs font-semibold text-accent">{stop.section}</p>
            <span className="num text-xs text-muted shrink-0">{i + 1} of {stops.length}</span>
          </div>
          <h2 className="mt-0.5 font-display text-lg font-bold leading-tight">{stop.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed">{stop.text}</p>
          <div className="mt-4 flex items-center gap-2">
            <button className="text-sm text-muted hover:text-text underline-offset-2 hover:underline" onClick={onDone}>Skip the tour</button>
            <span className="ml-auto" />
            {i > 0 && <button className="btn" onClick={back}>Back</button>}
            <button className="btn btn-primary" onClick={next}>{last ? "Start playing" : "Next"}</button>
          </div>
        </div>
      )}
    </div>
  );
}
