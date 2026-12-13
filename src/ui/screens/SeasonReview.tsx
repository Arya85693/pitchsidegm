/**
 * The end-of-season review for the user's club (engine/inbox.ts builds it): the record,
 * each competition, every match, the players' numbers and how their ratings moved in the
 * summer, and the season's transfers.
 */
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { bestPlayer, type ReviewMatch, type ReviewPlayer, type SeasonReview } from "../../engine/inbox";
import type { GameWorld } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, MatchRating, PageTitle, Panel, PosTag } from "../components/bits";
import { money } from "../lib/format";

export function SeasonReviewScreen() {
  const world = useWorld();
  const { season } = useParams();
  const reviews = world.reviews ?? [];
  const review = season ? reviews.find((r) => r.season === season.replace("-", "/")) : reviews[reviews.length - 1];

  if (!review) {
    return (
      <>
        <PageTitle kicker="Season review" title="No review yet" />
        <Panel><Empty>A review of your season appears here, and in your inbox, when the season ends.</Empty></Panel>
      </>
    );
  }
  const club = world.clubs[review.clubId];
  return (
    <>
      <PageTitle
        kicker="Season review"
        title={<>{club?.name ?? "Your club"} <span className="text-muted">{review.season}</span></>}
        right={
          reviews.length > 1 && (
            <div className="flex flex-wrap gap-1">
              {reviews.map((r) => (
                <Link
                  key={r.season}
                  to={`/review/${r.season.replace("/", "-")}`}
                  className={`btn ${r.season === review.season ? "btn-primary" : ""}`}
                >
                  {r.season}
                </Link>
              ))}
            </div>
          )
        }
      />
      <div className="grid gap-5">
        <Headline review={review} />
        <div className="grid gap-5 lg:grid-cols-2">
          <Competitions review={review} />
          <Highlights world={world} review={review} />
        </div>
        <Players review={review} />
        <Matches world={world} review={review} />
        <Transfers world={world} review={review} />
      </div>
    </>
  );
}

function record(ms: ReviewMatch[]) {
  return {
    w: ms.filter((m) => m.result === "W").length,
    d: ms.filter((m) => m.result === "D").length,
    l: ms.filter((m) => m.result === "L").length,
    gf: ms.reduce((n, m) => n + m.scored, 0),
    ga: ms.reduce((n, m) => n + m.conceded, 0),
  };
}

function Headline({ review }: { review: SeasonReview }) {
  const all = record(review.matches);
  const league = review.runs.find((r) => r.competitionId === review.leagueId);
  const trophies = review.runs.filter((r) => r.won);
  const tiles = [
    { label: review.leagueName || "League", value: league?.finish ?? "–", sub: `${review.points} points` },
    { label: "Record", value: `${all.w}-${all.d}-${all.l}`, sub: `${review.matches.length} matches` },
    { label: "Goals", value: `${all.gf}:${all.ga}`, sub: `${all.gf - all.ga >= 0 ? "+" : ""}${all.gf - all.ga} difference` },
    { label: "Clean sheets", value: String(review.matches.filter((m) => m.conceded === 0).length), sub: "all competitions" },
  ];
  return (
    <section className="card p-4 grid gap-4">
      {(trophies.length > 0 || review.move) && (
        <div className="flex flex-wrap gap-2">
          {trophies.map((t) => (
            <span key={t.competitionId} className="rounded bg-accent px-2 py-1 text-on-accent font-display uppercase tracking-wide text-sm">🏆 {t.name}</span>
          ))}
          {review.move && (
            <span className={`rounded px-2 py-1 font-display uppercase tracking-wide text-sm ${review.move === "promoted" ? "bg-pos text-bg" : "bg-neg text-bg"}`}>
              {review.move === "promoted" ? "Promoted" : "Relegated"}
            </span>
          )}
        </div>
      )}
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {tiles.map((t) => (
          <div key={t.label}>
            <dt className="label truncate">{t.label}</dt>
            <dd className="num text-3xl font-bold leading-tight">{t.value}</dd>
            <dd className="text-xs text-muted">{t.sub}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Competitions({ review }: { review: SeasonReview }) {
  const home = record(review.matches.filter((m) => m.home));
  const away = record(review.matches.filter((m) => !m.home));
  return (
    <Panel title="Competitions">
      <table className="w-full text-sm">
        <thead>
          <tr className="label text-left">
            <th className="pb-2 font-normal">Competition</th>
            <th className="pb-2 font-normal">Finish</th>
            <th className="pb-2 font-normal text-right">P</th>
            <th className="pb-2 font-normal text-right">W</th>
            <th className="pb-2 font-normal text-right">D</th>
            <th className="pb-2 font-normal text-right">L</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line num">
          {review.runs.map((r) => (
            <tr key={r.competitionId}>
              <td className="py-1.5 font-sans">{r.name}</td>
              <td className={`py-1.5 font-sans ${r.won ? "text-accent font-semibold" : ""}`}>{r.finish}</td>
              <td className="py-1.5 text-right">{r.played}</td>
              <td className="py-1.5 text-right">{r.w}</td>
              <td className="py-1.5 text-right">{r.d}</td>
              <td className="py-1.5 text-right">{r.l}</td>
            </tr>
          ))}
          <tr className="text-muted">
            <td className="py-1.5 font-sans">At home</td>
            <td className="py-1.5">{home.gf}:{home.ga}</td>
            <td className="py-1.5 text-right">{home.w + home.d + home.l}</td>
            <td className="py-1.5 text-right">{home.w}</td>
            <td className="py-1.5 text-right">{home.d}</td>
            <td className="py-1.5 text-right">{home.l}</td>
          </tr>
          <tr className="text-muted">
            <td className="py-1.5 font-sans">Away</td>
            <td className="py-1.5">{away.gf}:{away.ga}</td>
            <td className="py-1.5 text-right">{away.w + away.d + away.l}</td>
            <td className="py-1.5 text-right">{away.w}</td>
            <td className="py-1.5 text-right">{away.d}</td>
            <td className="py-1.5 text-right">{away.l}</td>
          </tr>
        </tbody>
      </table>
    </Panel>
  );
}

function Highlights({ world, review }: { world: GameWorld; review: SeasonReview }) {
  const ps = review.players;
  const top = (key: keyof ReviewPlayer) => [...ps].sort((a, b) => (b[key] as number) - (a[key] as number))[0];
  const best = bestPlayer(review);
  const scorer = top("goals");
  const maker = top("assists");
  const keeper = [...ps].filter((p) => p.position === "GK").sort((a, b) => b.cleanSheets - a.cleanSheets)[0];
  const margin = (m: ReviewMatch) => m.scored - m.conceded;
  const bigWin = [...review.matches].sort((a, b) => margin(b) - margin(a) || b.scored - a.scored)[0];
  const worst = [...review.matches].sort((a, b) => margin(a) - margin(b) || b.conceded - a.conceded)[0];
  let run = 0, bestRun = 0;
  for (const m of review.matches) {
    run = m.result === "L" ? 0 : run + 1;
    bestRun = Math.max(bestRun, run);
  }
  const vs = (m: ReviewMatch) => `${m.scored}-${m.conceded} ${m.home ? "v" : "at"} ${world.clubs[m.opponentId]?.shortName ?? "?"}`;
  const rows: [string, React.ReactNode][] = [
    ["Player of the season", best ? <><PlayerName id={best.playerId} name={best.name} /> <span className="text-muted">avg</span> <MatchRating value={best.avg} /></> : "–"],
    ["Top scorer", scorer && scorer.goals > 0 ? <><PlayerName id={scorer.playerId} name={scorer.name} /> <span className="num">{scorer.goals}</span></> : "–"],
    ["Most assists", maker && maker.assists > 0 ? <><PlayerName id={maker.playerId} name={maker.name} /> <span className="num">{maker.assists}</span></> : "–"],
    ["Clean sheets", keeper ? <><PlayerName id={keeper.playerId} name={keeper.name} /> <span className="num">{keeper.cleanSheets}</span></> : "–"],
    ["Biggest win", bigWin && margin(bigWin) > 0 ? <MatchLink m={bigWin} text={vs(bigWin)} /> : "–"],
    ["Heaviest defeat", worst && margin(worst) < 0 ? <MatchLink m={worst} text={vs(worst)} /> : "–"],
    ["Longest unbeaten run", <span className="num">{bestRun} {bestRun === 1 ? "match" : "matches"}</span>],
  ];
  return (
    <Panel title="Highlights">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="flex items-center gap-2 flex-wrap">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function PlayerName({ id, name }: { id: string; name: string }) {
  return <Link to={`/player/${id}`} className="hover:text-accent">{name}</Link>;
}

function MatchLink({ m, text }: { m: ReviewMatch; text: string }) {
  return <span className="num">{text} <span className="text-muted font-sans">({m.comp})</span></span>;
}

type SortKey = "minutes" | "apps" | "goals" | "assists" | "cleanSheets" | "yellow" | "red" | "avg" | "change";

function Players({ review }: { review: SeasonReview }) {
  const [sort, setSort] = useState<SortKey>("minutes");
  const change = (p: ReviewPlayer) => (p.after === undefined ? -99 : p.after - p.before);
  const rows = useMemo(
    () => [...review.players].sort((a, b) => (sort === "change" ? change(b) - change(a) : (b[sort] as number) - (a[sort] as number))),
    [review.players, sort],
  );
  const cols: { key: SortKey; label: string; title: string }[] = [
    { key: "apps", label: "Apps", title: "Appearances (starts)" },
    { key: "minutes", label: "Mins", title: "Minutes" },
    { key: "goals", label: "G", title: "Goals" },
    { key: "assists", label: "A", title: "Assists" },
    { key: "cleanSheets", label: "CS", title: "Clean sheets" },
    { key: "yellow", label: "YC", title: "Yellow cards" },
    { key: "red", label: "RC", title: "Red cards" },
    { key: "avg", label: "Avg", title: "Average match rating" },
    { key: "change", label: "Rating", title: "Overall at the end of the season and after the summer" },
  ];
  return (
    <Panel title="Players" action={<span className="label">All competitions</span>}>
      <div className="overflow-x-auto -mx-4 px-4">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="label text-left">
              <th className="pb-2 font-normal">Player</th>
              {cols.map((c) => (
                <th key={c.key} className="pb-2 font-normal text-right" title={c.title}>
                  <button className={`uppercase ${sort === c.key ? "text-accent" : "hover:text-text"}`} onClick={() => setSort(c.key)}>{c.label}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line num">
            {rows.map((p) => {
              const d = p.after === undefined ? null : p.after - p.before;
              return (
                <tr key={p.playerId}>
                  <td className="py-1.5 font-sans whitespace-nowrap">
                    <span className="inline-flex items-center gap-2"><PosTag pos={p.position} /><PlayerName id={p.playerId} name={p.name} /></span>
                  </td>
                  <td className="py-1.5 text-right">{p.apps} <span className="text-muted">({p.starts})</span></td>
                  <td className="py-1.5 text-right">{p.minutes}</td>
                  <td className="py-1.5 text-right">{p.goals}</td>
                  <td className="py-1.5 text-right">{p.assists}</td>
                  <td className="py-1.5 text-right">{p.position === "GK" ? p.cleanSheets : ""}</td>
                  <td className="py-1.5 text-right">{p.yellow || ""}</td>
                  <td className="py-1.5 text-right">{p.red || ""}</td>
                  <td className="py-1.5 text-right"><MatchRating value={p.avg} /></td>
                  <td className="py-1.5 text-right whitespace-nowrap">
                    {p.before}
                    {d !== null && (
                      <span className={d > 0 ? "text-pos" : d < 0 ? "text-neg" : "text-muted"}> → {p.after}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Matches({ world, review }: { world: GameWorld; review: SeasonReview }) {
  const [comp, setComp] = useState<string | null>(null);
  const shown = comp ? review.matches.filter((m) => m.competitionId === comp) : review.matches;
  return (
    <Panel
      title="Every match"
      action={
        <select className="rounded-md bg-raised border border-line-strong px-2 py-1.5 text-sm" value={comp ?? ""} onChange={(e) => setComp(e.target.value || null)}>
          <option value="">All competitions</option>
          {review.runs.map((r) => <option key={r.competitionId} value={r.competitionId}>{r.name}</option>)}
        </select>
      }
    >
      <ul className="divide-y divide-line">
        {shown.map((m) => {
          const opp = world.clubs[m.opponentId];
          const tone = m.result === "W" ? "bg-pos text-bg" : m.result === "L" ? "bg-neg text-bg" : "bg-line-strong text-text";
          return (
            <li key={m.fixtureId} className="py-2 grid grid-cols-[4.5rem_1fr_auto] sm:grid-cols-[5.5rem_10rem_1fr_auto] items-center gap-x-3 gap-y-0.5 text-sm">
              <span className="num text-muted">{formatDay(m.date).replace(/ \d{4}$/, "")}</span>
              <span className="hidden sm:block text-xs text-muted truncate" title={`${m.comp}, ${m.stage}`}>{m.comp} · {m.stage}</span>
              <span className="min-w-0 flex items-center gap-2">
                <span className="text-muted text-xs w-5">{m.home ? "H" : "A"}</span>
                {opp && <ClubBadge club={opp} size={18} />}
                <span className="truncate">{opp?.name ?? m.opponentId}</span>
              </span>
              <span className="flex items-center gap-2 justify-end">
                <span className="num font-semibold">
                  {m.scored}-{m.conceded}
                  {m.penalties && <span className="text-xs text-muted"> ({m.penalties[0]}-{m.penalties[1]} pens)</span>}
                </span>
                <span className={`num inline-flex h-5 w-5 items-center justify-center rounded-sm text-[11px] font-bold ${tone}`}>{m.result}</span>
              </span>
              {m.scorers.length > 0 && (
                <span className="col-span-3 sm:col-start-3 sm:col-span-2 text-xs text-muted">⚽ {m.scorers.join(", ")}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Transfers({ world, review }: { world: GameWorld; review: SeasonReview }) {
  if (review.signings.length === 0 && review.sales.length === 0) return null;
  const names = (ids: string[]) => ids.map((id) => world.players[id]).filter(Boolean);
  return (
    <Panel title="Transfers">
      <div className="grid gap-4 sm:grid-cols-2 text-sm">
        <div>
          <p className="label">In · {money(review.spent)}</p>
          <ul className="mt-1 space-y-0.5">
            {names(review.signings).map((p) => <li key={p.id}><PlayerName id={p.id} name={p.name} /></li>)}
          </ul>
        </div>
        <div>
          <p className="label">Out · {money(review.received)}</p>
          <ul className="mt-1 space-y-0.5">
            {names(review.sales).map((p) => <li key={p.id}><PlayerName id={p.id} name={p.name} /></li>)}
          </ul>
        </div>
      </div>
    </Panel>
  );
}
