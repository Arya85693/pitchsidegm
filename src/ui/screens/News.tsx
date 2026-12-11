/**
 * News centre, laid out like a sports news site:
 *   - a masthead with section tabs and a "My club" switch
 *   - a scrolling "Latest" ticker
 *   - the front page: a lead story, two second stories, a latest-news column, a sidebar
 *     with the league table and the biggest stories, and a strip per section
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
import { ClubBadge, ClubLink, Empty, PlayerLink } from "../components/bits";
import { userLeague } from "../lib/select";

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

  return (
    <div>
      <Masthead world={world} section={section} mine={mine} set={set} />
      <LatestTicker world={world} news={news} open={open} />
      {world.news.length === 0 ? (
        <Empty>No news yet. Play a few days and the stories will start coming in.</Empty>
      ) : story ? (
        <Article world={world} story={story} open={open} back={() => set({ story: null })} />
      ) : section ? (
        <SectionPage world={world} news={news.filter((n) => n.category === section)} title={LABEL[section]} open={open} />
      ) : (
        <FrontPage world={world} news={news} open={open} openSection={(s) => set({ section: s, story: null })} />
      )}
    </div>
  );
}

function Masthead({ world, section, mine, set }: { world: GameWorld; section: NewsCategory | null; mine: boolean; set: Setter }) {
  const tab = (active: boolean) =>
    `px-3 py-2 font-display uppercase tracking-wider text-sm border-b-2 whitespace-nowrap transition-colors ${
      active ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
    }`;
  return (
    <header className="mb-3">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="label">{formatDate(world.meta.date)} · {world.meta.season}</p>
          <h1 className="text-5xl leading-none mt-1">
            Pitchside <span className="text-accent">Sport</span>
          </h1>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted cursor-pointer select-none">
          <input
            type="checkbox"
            checked={mine}
            onChange={(e) => set({ mine: e.target.checked ? "1" : null })}
            className="accent-[var(--color-accent)]"
          />
          Only {world.clubs[world.meta.userClubId]?.shortName} stories
        </label>
      </div>
      <nav className="mt-3 flex gap-1 overflow-x-auto border-b border-line" aria-label="News sections">
        <button className={tab(section === null)} onClick={() => set({ section: null, story: null })}>Top stories</button>
        {SECTIONS.map((s) => (
          <button key={s.id} className={tab(section === s.id)} onClick={() => set({ section: s.id, story: null })}>
            {s.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function LatestTicker({ world, news, open }: { world: GameWorld; news: NewsItem[]; open: (id: string) => void }) {
  const latest = news.slice(0, 10);
  if (latest.length === 0) return null;
  // The list is drawn twice so the scroll loops without a gap.
  const items = [...latest, ...latest];
  return (
    <div className="card mb-5 flex items-center overflow-hidden h-10">
      <span className="shrink-0 h-full flex items-center bg-accent text-[#1a0d05] font-display font-bold uppercase text-xs tracking-wider px-3">
        Latest
      </span>
      <div className="overflow-hidden whitespace-nowrap flex-1">
        <div className="news-marquee">
          {items.map((n, i) => (
            <button key={`${n.id}-${i}`} onClick={() => open(n.id)} className="px-5 text-sm hover:text-accent" tabIndex={i < latest.length ? 0 : -1}>
              <span className="text-dim num mr-2">{when(world, n.date)}</span>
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
    <p className="label">
      <span className={n.category === "real-world" ? "text-warn" : "text-accent"}>{LABEL[n.category]}</span>
      {" · "}
      {when(world, n.date)}
    </p>
  );
}

function Badges({ world, n, size }: { world: GameWorld; n: NewsItem; size: number }) {
  const clubs = n.clubIds.map((id) => world.clubs[id]).filter(Boolean).slice(0, 2);
  if (clubs.length === 0) return null;
  return (
    <div className="flex gap-2 shrink-0">
      {clubs.map((c) => <ClubBadge key={c.id} club={c} size={size} />)}
    </div>
  );
}

function FrontPage({ world, news, open, openSection }: {
  world: GameWorld;
  news: NewsItem[];
  open: (id: string) => void;
  openSection: (s: NewsCategory) => void;
}) {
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

  if (!lead) return <Empty>No stories here yet.</Empty>;
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <div className="min-w-0">
        <button onClick={() => open(lead.id)} className="card p-6 w-full text-left border-l-4 border-l-accent hover:bg-card-hover">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <Kicker world={world} n={lead} />
              <h2 className="text-4xl mt-1 leading-tight">{lead.headline}</h2>
            </div>
            <Badges world={world} n={lead} size={56} />
          </div>
          <p className="mt-3 text-muted text-lg line-clamp-3">{lead.body}</p>
        </button>

        {seconds.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2 mt-4">
            {seconds.map((n) => (
              <button key={n.id} onClick={() => open(n.id)} className="card p-4 text-left hover:bg-card-hover">
                <div className="flex items-start justify-between gap-3">
                  <Kicker world={world} n={n} />
                  <Badges world={world} n={n} size={28} />
                </div>
                <h3 className="text-2xl mt-1 leading-snug">{n.headline}</h3>
                <p className="mt-1 text-sm text-muted line-clamp-2">{n.body}</p>
              </button>
            ))}
          </div>
        )}

        {latest.length > 0 && (
          <>
            <h2 className="text-2xl mt-6 mb-2">Latest</h2>
            <ul className="card divide-y divide-line">
              {latest.map((n) => (
                <li key={n.id}>
                  <button onClick={() => open(n.id)} className="w-full text-left px-4 py-3 flex gap-3 items-baseline hover:bg-card-hover">
                    <span className="label w-24 shrink-0">{LABEL[n.category]}</span>
                    <span className="flex-1 min-w-0">{n.headline}</span>
                    <span className="text-dim text-xs num shrink-0">{when(world, n.date)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="grid gap-4 md:grid-cols-2 mt-6">
          {SECTIONS.map((s) => {
            const items = news.filter((n) => n.category === s.id).slice(0, 4);
            if (items.length === 0) return null;
            return (
              <section key={s.id} className="card p-4">
                <div className="flex items-center justify-between border-b border-line pb-2 mb-2">
                  <h3 className="text-xl">{s.label}</h3>
                  <button className="text-xs link-accent" onClick={() => openSection(s.id)}>More</button>
                </div>
                <ul className="space-y-2">
                  {items.map((n) => (
                    <li key={n.id}>
                      <button onClick={() => open(n.id)} className="text-left hover:text-accent leading-snug">{n.headline}</button>
                      <p className="text-dim text-xs num">{when(world, n.date)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>

      <aside className="space-y-4">
        <MiniTable world={world} />
        {big.length > 0 && (
          <section className="card p-4">
            <h3 className="text-xl border-b border-line pb-2 mb-2">Big stories</h3>
            <ol className="space-y-3">
              {big.map((n, i) => (
                <li key={n.id} className="flex gap-3">
                  <span className="num text-3xl text-accent leading-none w-6">{i + 1}</span>
                  <button onClick={() => open(n.id)} className="text-left hover:text-accent leading-snug">{n.headline}</button>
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
  const shown = rows.slice(0, 6);
  if (userPos >= 6) shown.push(rows[userPos]);
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between border-b border-line pb-2 mb-1">
        <h3 className="text-xl">{league.shortName}</h3>
        <Link to="/table" className="text-xs link-accent">Full table</Link>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="label">
            <th className="text-left font-normal py-1">#</th>
            <th className="text-left font-normal py-1">Club</th>
            <th className="text-right font-normal py-1">P</th>
            <th className="text-right font-normal py-1">Pts</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.clubId} className={r.clubId === userId ? "text-accent" : ""}>
              <td className="num py-1 w-6 text-muted">{rows.indexOf(r) + 1}</td>
              <td className="py-1"><ClubLink club={world.clubs[r.clubId]} short /></td>
              <td className="num py-1 text-right text-muted">{r.played}</td>
              <td className="num py-1 text-right font-semibold w-8">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SectionPage({ world, news, title, open }: { world: GameWorld; news: NewsItem[]; title: string; open: (id: string) => void }) {
  if (news.length === 0) return <Empty>No {title.toLowerCase()} stories yet.</Empty>;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {news.map((n) => (
        <button key={n.id} onClick={() => open(n.id)} className="card p-4 text-left hover:bg-card-hover">
          <div className="flex items-start justify-between gap-3">
            <Kicker world={world} n={n} />
            <Badges world={world} n={n} size={24} />
          </div>
          <h3 className="text-xl mt-1 leading-snug">{n.headline}</h3>
          <p className="mt-1 text-sm text-muted line-clamp-2">{n.body}</p>
        </button>
      ))}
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
    <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
      <article className="card p-6 min-w-0">
        <button onClick={back} className="text-sm link-accent mb-4">← Back to the news</button>
        <Kicker world={world} n={story} />
        <h1 className="text-4xl md:text-5xl mt-2 leading-tight">{story.headline}</h1>
        <p className="text-dim text-sm mt-2">{formatDate(story.date)}</p>
        <div className="mt-5 text-lg leading-relaxed space-y-3">
          {paragraphs.map((para, i) => <p key={i}>{para}</p>)}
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
      <aside className="space-y-4">
        {(clubs.length > 0 || players.length > 0) && (
          <section className="card p-4 space-y-2">
            <h3 className="text-xl border-b border-line pb-2">In this story</h3>
            {clubs.map((c) => <div key={c.id}><ClubLink club={c} /></div>)}
            {players.map((p) => <div key={p.id} className="text-sm"><PlayerLink player={p} /></div>)}
          </section>
        )}
        {related.length > 0 && (
          <section className="card p-4">
            <h3 className="text-xl border-b border-line pb-2 mb-2">Related</h3>
            <ul className="space-y-2">
              {related.map((n) => (
                <li key={n.id}>
                  <button onClick={() => open(n.id)} className="text-left hover:text-accent leading-snug">{n.headline}</button>
                  <p className="text-dim text-xs num">{when(world, n.date)}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
