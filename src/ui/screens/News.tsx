/**
 * News centre, laid out like a sports news site:
 *   - section tabs and a "My club" switch, and a scrolling "Latest" ticker
 *   - the front page: the lead story in big type, two second stories, the latest news, a tile per section, and a side
 *     column with the top of the league and the biggest stories
 *   - section pages (every story in one category)
 *   - an article view (?story=id) with the clubs and players it mentions and related stories
 */
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { addDays, daysBetween, formatDate } from "../../engine/calendar";
import { leagueTable } from "../../engine/season";
import type { NewsCategory, NewsItem } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import type { Club } from "../../engine/types";
import { ClubBadge } from "../components/bits";
import { Ladder } from "../components/HomeBits";
import { Tile } from "../components/kit";
import { inkOn } from "../lib/theme";
import { userLeague } from "../lib/select";
import "../styles/home.css";
import { Tip } from "../components/Tip";

const SECTIONS: { id: NewsCategory; label: string }[] = [
  { id: "results", label: "Results" },
  { id: "transfers", label: "Transfers" },
  { id: "rumours", label: "Rumours" },
  { id: "club", label: "Club" },
  { id: "injuries", label: "Injuries" },
  { id: "board", label: "Boardroom" },
  { id: "real-world", label: "Real world" },
];

const LABEL = Object.fromEntries(SECTIONS.map((s) => [s.id, s.label])) as Record<NewsCategory, string>;

/**
 * Front-page weight: importance, plus half a point for the user's own club, minus a point
 * for each week of age, so fresh news about your club leads and old news slides down.
 */
function weight(world: GameWorld, n: NewsItem): number {
  const ours = n.clubIds.includes(world.meta.userClubId) ? 0.5 : 0;
  return n.importance + ours - daysBetween(n.date, world.meta.date) / 7;
}

function when(world: GameWorld, date: string): string {
  const today = world.meta.date;
  if (date >= today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return formatDate(date);
}

type Setter = (next: Record<string, string | null>) => void;

/** A colour for each section, so a story's kind reads at a glance. */
const CAT_COLOUR: Record<NewsCategory, string> = {
  results: "#4C8BF0",
  transfers: "var(--color-accent)",
  rumours: "#B07CE8",
  club: "var(--color-pos)",
  injuries: "var(--color-neg)",
  board: "var(--color-warn)",
  "real-world": "#9AA0A8",
};

/** The front page's running order: the lead, two second stories, the latest and the big ones. */
function frontPage(world: GameWorld, news: NewsItem[]) {
  // The lead and second stories come from the last fortnight when there is enough.
  const recent = news.filter((n) => n.date >= addDays(world.meta.date, -14));
  const byWeight = (a: NewsItem, b: NewsItem) => weight(world, b) - weight(world, a);
  const ranked = [...(recent.length >= 3 ? recent : news)].sort(byWeight);
  const lead = ranked[0];
  const seconds = ranked.slice(1, 3);
  const used = new Set([lead?.id, ...seconds.map((s) => s.id)]);
  const latest = news.filter((n) => !used.has(n.id)).slice(0, 14);
  const big = news
    .filter((n) => n.importance >= 2 && !used.has(n.id) && n.date >= addDays(world.meta.date, -30))
    .sort(byWeight)
    .slice(0, 5);
  return { lead, seconds, latest, big };
}

const firstClub = (world: GameWorld, n: NewsItem | undefined): Club | undefined => n?.clubIds.map((id) => world.clubs[id]).find(Boolean);

export function NewsScreen() {
  const world = useWorld();
  const [params, setParams] = useSearchParams();
  const section = (params.get("section") as NewsCategory | null) ?? null;
  const mine = params.get("mine") === "1";
  const storyId = params.get("story");
  const userId = world.meta.userClubId;

  const news = useMemo(
    () => (mine ? world.news.filter((n) => n.clubIds.includes(userId)) : world.news),
    [world.news, mine, userId],
  );

  const set: Setter = (next) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p);
    window.scrollTo({ top: 0 });
  };
  const open = (id: string) => set({ story: id });

  const story = storyId ? world.news.find((n) => n.id === storyId) : undefined;
  const front = frontPage(world, news);
  const sectionNews = section ? news.filter((n) => n.category === section) : [];

  return (
    <div>
      <Tip id="news">What's happening around the game, along with real football news as it breaks.</Tip>
      <header data-tour="page" className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        {story ? <p className="font-display text-4xl font-bold leading-none">Pitchside Sport</p> : <h1 className="text-4xl leading-none">{section ? LABEL[section] : "Pitchside Sport"}</h1>}
        <p className="num text-sm text-muted">
          {section && !story ? `${sectionNews.length} ${sectionNews.length === 1 ? "story" : "stories"}, ` : ""}{formatDate(world.meta.date)}<span className="ml-3">{world.meta.season}</span>
        </p>
      </header>
      <Masthead world={world} section={section} mine={mine} set={set} />
      <LatestTicker world={world} news={news} open={open} />
      {world.news.length === 0 ? (
        <p className="bg-card px-4 py-10 text-center font-display text-xl">Play a few days and the stories will start coming in.</p>
      ) : story ? (
        <>
          <ArticleHead world={world} story={story} />
          <Article world={world} story={story} open={open} back={() => set({ story: null })} />
        </>
      ) : section ? (
        <SectionPage world={world} news={sectionNews} title={LABEL[section]} open={open} />
      ) : (
        <>
          {front.lead && (
            <button onClick={() => open(front.lead.id)} className="group mb-6 block w-full border-b border-line pb-6 text-left">
              <Kicker world={world} n={front.lead} />
              <div className="mt-2 flex items-start justify-between gap-6">
                <h2 className="max-w-4xl text-4xl leading-[0.95] group-hover:text-accent sm:text-6xl">{front.lead.headline}</h2>
                <span className="hidden shrink-0 sm:block"><Badges world={world} n={front.lead} size={72} /></span>
              </div>
              <p className="mt-3 max-w-3xl text-lg text-muted line-clamp-2">{front.lead.body}</p>
            </button>
          )}
          <FrontPage world={world} news={news} open={open} openSection={(s) => set({ section: s, story: null })} />
        </>
      )}
    </div>
  );
}

function Masthead({ world, section, mine, set }: { world: GameWorld; section: NewsCategory | null; mine: boolean; set: Setter }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4">
      <nav className="tabstrip min-w-0 flex-1" aria-label="News sections">
        <button className="tab" aria-pressed={section === null} onClick={() => set({ section: null, story: null })}>Top stories</button>
        {SECTIONS.map((s) => (
          <button key={s.id} className="tab" aria-pressed={section === s.id} onClick={() => set({ section: s.id, story: null })}>
            {s.label}
          </button>
        ))}
      </nav>
      <label className="flex cursor-pointer select-none items-center gap-2 py-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={mine}
          onChange={(e) => set({ mine: e.target.checked ? "1" : null })}
          className="accent-[var(--color-accent)]"
        />
        Only {world.clubs[world.meta.userClubId]?.shortName} stories
      </label>
    </div>
  );
}

function LatestTicker({ world, news, open }: { world: GameWorld; news: NewsItem[]; open: (id: string) => void }) {
  const latest = news.slice(0, 10);
  if (latest.length === 0) return null;
  // The list is drawn twice so the scroll loops without a gap.
  const items = [...latest, ...latest];
  return (
    <div className="mb-6 flex h-11 items-center overflow-hidden bg-card">
      <span className="flex h-full shrink-0 items-center bg-accent px-4 font-display text-base font-bold text-on-accent">
        Latest
      </span>
      <div className="flex-1 overflow-hidden whitespace-nowrap">
        <div className="news-marquee">
          {items.map((n, i) => (
            <button key={`${n.id}-${i}`} onClick={() => open(n.id)} className="px-5 text-sm hover:text-accent" tabIndex={i < latest.length ? 0 : -1}>
              <span className="num mr-2 font-semibold" style={{ color: CAT_COLOUR[n.category] }}>{when(world, n.date)}</span>
              {n.headline}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Kicker({ world, n }: { world: GameWorld; n: NewsItem }) {
  return (
    <p className="flex items-center gap-3 text-sm font-semibold">
      <span style={{ color: CAT_COLOUR[n.category] }}>{LABEL[n.category]}</span>
      <span className="num text-dim">{when(world, n.date)}</span>
    </p>
  );
}

function Badges({ world, n, size }: { world: GameWorld; n: NewsItem; size: number }) {
  const clubs = n.clubIds.map((id) => world.clubs[id]).filter(Boolean).slice(0, 2);
  if (clubs.length === 0) return null;
  return (
    <div className="flex shrink-0 gap-2">
      {clubs.map((c) => <ClubBadge key={c.id} club={c} size={size} />)}
    </div>
  );
}

/** A story as a tile in the colours of the club it is about. */
function StoryTile({ world, n, open, size }: { world: GameWorld; n: NewsItem; open: (id: string) => void; size: "md" | "sm" }) {
  const c = firstClub(world, n);
  return (
    <button onClick={() => open(n.id)} className="block h-full w-full text-left">
      <Tile tone={c ? "club" : "surface"} club={c} className={`h-full ${size === "md" ? "tile-cut" : ""} hover:brightness-110`}>
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-3 text-xs font-semibold">
            <span className="px-1.5 py-0.5" style={{ background: "rgba(0,0,0,0.3)", color: "#fff" }}>{LABEL[n.category]}</span>
            <span className="num" style={{ color: "var(--slab-soft, var(--color-dim))" }}>{when(world, n.date)}</span>
          </p>
          <Badges world={world} n={n} size={size === "md" ? 36 : 24} />
        </div>
        <h3 className={`mt-2 leading-tight ${size === "md" ? "text-2xl sm:text-3xl" : "text-xl"}`}>{n.headline}</h3>
        <p className="mt-1 text-sm line-clamp-2" style={{ color: "var(--slab-soft, var(--color-muted))" }}>{n.body}</p>
      </Tile>
    </button>
  );
}

/** A headline as a strip: its section's colour down the left, the date on the right. */
function Strip({ world, n, open, section = true }: { world: GameWorld; n: NewsItem; open: (id: string) => void; section?: boolean }) {
  return (
    <li>
      <button onClick={() => open(n.id)} className="flex w-full items-stretch bg-card text-left hover:bg-card-hover">
        <span className="w-1.5 shrink-0" style={{ background: CAT_COLOUR[n.category] }} />
        <span className="grid min-w-0 flex-1 grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-0.5 px-3 py-2.5 sm:grid-cols-[auto_1fr_auto]">
          {section && <span className="text-xs font-bold sm:w-20" style={{ color: CAT_COLOUR[n.category] }}>{LABEL[n.category]}</span>}
          <span className={`min-w-0 leading-snug ${section ? "col-span-2 row-start-2 sm:col-span-1 sm:row-start-1" : ""}`}>{n.headline}</span>
          <span className="num shrink-0 text-right text-xs text-dim">{when(world, n.date)}</span>
        </span>
      </button>
    </li>
  );
}

function FrontPage({ world, news, open, openSection }: {
  world: GameWorld;
  news: NewsItem[];
  open: (id: string) => void;
  openSection: (s: NewsCategory) => void;
}) {
  const { lead, seconds, latest, big } = frontPage(world, news);
  if (!lead) return <Tile className="py-10 text-center"><p className="font-display text-xl">No stories here yet.</p></Tile>;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        {seconds.length > 0 && (
          <div className="grid gap-3 md:grid-cols-2">
            {seconds.map((n) => <StoryTile key={n.id} world={world} n={n} open={open} size="md" />)}
          </div>
        )}

        {latest.length > 0 && (
          <>
            <h2 className="mb-2 mt-6 text-2xl">Latest</h2>
            <ul className="grid gap-[3px]">
              {latest.map((n) => <Strip key={n.id} world={world} n={n} open={open} />)}
            </ul>
          </>
        )}

        <div className="mt-6 grid gap-3 md:grid-cols-2">
          {SECTIONS.map((s) => {
            const items = news.filter((n) => n.category === s.id).slice(0, 4);
            if (items.length === 0) return null;
            return (
              <section key={s.id} className="bg-card">
                <div className="flex items-center justify-between px-4 py-2.5" style={{ background: `color-mix(in oklab, ${CAT_COLOUR[s.id]} 28%, #121212)` }}>
                  <h3 className="text-xl">{s.label}</h3>
                  <button className="text-sm font-semibold underline underline-offset-2 hover:text-accent" onClick={() => openSection(s.id)}>More</button>
                </div>
                <ul className="grid gap-2 px-4 py-3">
                  {items.map((n) => (
                    <li key={n.id}>
                      <button onClick={() => open(n.id)} className="text-left leading-snug hover:text-accent">{n.headline}</button>
                      <p className="num text-xs text-dim">{when(world, n.date)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>

      <aside className="space-y-6">
        <MiniTable world={world} />
        {big.length > 0 && (
          <section>
            <h3 className="mb-2 text-2xl">Big stories</h3>
            <ol className="grid gap-[3px]">
              {big.map((n, i) => (
                <li key={n.id}>
                  <button onClick={() => open(n.id)} className="flex w-full items-start gap-3 bg-card px-3 py-3 text-left hover:bg-card-hover">
                    <span className="num w-7 text-4xl font-extrabold leading-none text-accent">{i + 1}</span>
                    <span className="leading-snug">{n.headline}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
    </div>
  );
}

function MiniTable({ world }: { world: GameWorld }) {
  const league = userLeague(world);
  const rows = leagueTable(world, league.id);
  if (rows.length === 0) return null;
  const userId = world.meta.userClubId;
  const userPos = rows.findIndex((r) => r.clubId === userId);
  const shown = [0, 1, 2, 3, 4, 5].filter((i) => i < rows.length);
  if (userPos >= 6) shown.push(userPos);
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-2xl">{league.shortName}</h3>
        <Link to="/table" className="link-accent text-sm">Full table</Link>
      </div>
      <Ladder world={world} leagueId={league.id} focusId={userId} rows={shown} />
    </section>
  );
}

function SectionPage({ world, news, title, open }: { world: GameWorld; news: NewsItem[]; title: string; open: (id: string) => void }) {
  if (news.length === 0) return <Tile className="py-10 text-center"><p className="font-display text-xl">No {title.toLowerCase()} stories yet.</p></Tile>;
  return (
    <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
      {news.map((n, i) => (
        <div key={n.id} className={i === 0 ? "md:col-span-2" : ""}>
          <StoryTile world={world} n={n} open={open} size={i === 0 ? "md" : "sm"} />
        </div>
      ))}
    </div>
  );
}

/** An article's headline above it. */
function ArticleHead({ world, story }: { world: GameWorld; story: NewsItem }) {
  return (
    <div className="mb-6 border-b border-line pb-6">
      <Kicker world={world} n={story} />
      <div className="mt-2 flex items-start justify-between gap-6">
        <h1 className="max-w-4xl text-4xl leading-[0.95] sm:text-6xl">{story.headline}</h1>
        <span className="hidden shrink-0 sm:block"><Badges world={world} n={story} size={72} /></span>
      </div>
      <p className="num mt-3 text-sm text-muted">{formatDate(story.date)}</p>
    </div>
  );
}

function Article({ world, story, open, back }: { world: GameWorld; story: NewsItem; open: (id: string) => void; back: () => void }) {
  const clubs = story.clubIds.map((id) => world.clubs[id]).filter(Boolean);
  const players = [...new Set(story.playerIds)].map((id) => world.players[id]).filter(Boolean).slice(0, 12);
  const related = world.news
    .filter((n) => n.id !== story.id && n.clubIds.some((id) => story.clubIds.includes(id)))
    .slice(0, 6);
  // Bodies are written as runs of sentences; break them into short paragraphs.
  const paragraphs = story.body.split(/(?<=\.)\s+(?=[A-Z])/);
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <article className="min-w-0">
        <button onClick={back} className="mb-4 text-sm font-semibold link-accent">Back to the news</button>
        <div className="max-w-[68ch] space-y-4 text-lg leading-relaxed">
          {paragraphs.map((para, i) => <p key={i} className={i === 0 ? "font-display text-2xl font-semibold leading-snug" : ""}>{para}</p>)}
        </div>
        {story.sourceUrl && (
          <p className="mt-6 text-sm">
            Source:{" "}
            <a href={story.sourceUrl} target="_blank" rel="noreferrer" className="link-accent">
              {story.sourceName ?? "external report"}
            </a>
          </p>
        )}
      </article>
      <aside className="space-y-6">
        {(clubs.length > 0 || players.length > 0) && (
          <section>
            <h3 className="mb-2 text-2xl">In this story</h3>
            <div className="grid gap-[3px]">
              {clubs.map((c) => (
                <Link key={c.id} to={`/club/${c.id}`} className="flex items-center gap-3 px-3 py-2.5 font-display text-lg font-bold uppercase" style={{ background: c.colors.primary, color: inkOn(c.colors.primary) }}>
                  <ClubBadge club={c} size={28} />{c.name}
                </Link>
              ))}
            </div>
            {players.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {players.map((p) => <Link key={p.id} to={`/player/${p.id}`} className="bg-card px-2 py-1 text-sm font-semibold hover:text-accent">{p.name}</Link>)}
              </div>
            )}
          </section>
        )}
        {related.length > 0 && (
          <section>
            <h3 className="mb-2 text-2xl">Related</h3>
            <ul className="grid gap-[3px]">
              {related.map((n) => <Strip key={n.id} world={world} n={n} open={open} section={false} />)}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
