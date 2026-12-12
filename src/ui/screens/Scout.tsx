/**
 * Scouting: plain-English search, quick filters, similar players and the shortlist.
 */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { seasonStartYear } from "../../engine/calendar";
import type { ScoutFilters } from "../../engine/scouting/filters";
import { parseQuery, searchByName } from "../../engine/scouting/query";
import { scout } from "../../engine/scouting/search";
import { ageOn, overall } from "../../engine/ratings";
import type { Player, PositionGroup } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, FitChip, PageTitle, PlayerLink, PosTag, Rating } from "../components/bits";
import { systemFit } from "../../engine/managers";
import { money } from "../lib/format";
import { playedLeagues } from "../../engine/world";

const EXAMPLES = [
  "fast left back under 23 under €25M",
  "players like Lamine Yamal under $30M",
  "cheap striker with 5+ goals",
  "tall centre-back in the premier league",
  "wonderkid",
  "creative midfielder from serie a",
];

export function ScoutScreen() {
  const world = useWorld();
  const { run } = useGame();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get("q") ?? "");
  const [tab, setTab] = useState<"search" | "shortlist">(params.get("tab") === "shortlist" ? "shortlist" : "search");
  const [group, setGroup] = useState<PositionGroup | "">("");
  const [maxAge, setMaxAge] = useState("");
  const [maxValue, setMaxValue] = useState("");
  const query = params.get("q") ?? "";
  const like = params.get("like");

  const players = useMemo(() => Object.values(world.players), [world.players]);
  const parsed = useMemo(
    () => (query ? parseQuery(query, { leagues: playedLeagues(world), players, seasonEndYear: seasonStartYear(world.meta.season) + 1 }) : null),
    [query, world.leagues, world.meta.season, players],
  );

  // A name typed in the box ("Saka", "bruno fer") finds those players directly.
  const nameHits = useMemo(() => (query && !like ? searchByName(query, players) : []), [query, like, players]);
  // Just a name: show only the players it names, not every player in the game.
  const onlyName = nameHits.length > 0 && !!parsed && parsed.understood.length === 0;

  const filters: ScoutFilters = useMemo(() => {
    const f: ScoutFilters = { ...(parsed?.filters ?? {}), excludeClubId: world.meta.userClubId };
    if (like) f.similarTo = like;
    if (group) f.groups = [group];
    if (maxAge) f.maxAge = Number(maxAge);
    if (maxValue) f.maxValue = Number(maxValue) * 1e6;
    return f;
  }, [parsed, like, group, maxAge, maxValue, world.meta.userClubId]);

  const rows = useMemo(() => (tab === "search" ? scout(world, filters, 60) : []), [world, filters, tab]);
  const shortlist = (world.shortlist ?? []).map((id) => world.players[id]).filter(Boolean);
  const likePlayer = like ? world.players[like] : null;

  const submit = (text: string) => {
    setInput(text);
    const next = new URLSearchParams();
    if (text) next.set("q", text);
    setParams(next);
    setTab("search");
  };

  return (
    <div>
      <PageTitle kicker="Scouting" title="Find players" />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(input.trim());
        }}
        className="card p-2 flex gap-2 mb-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='A name like "Saka", or "fast left back under 23 under €25M"'
          className="flex-1 bg-transparent px-3 py-2 text-lg outline-none placeholder:text-dim"
          aria-label="Scouting search"
        />
        <button className="btn btn-primary px-5">Search</button>
      </form>
      <div className="flex flex-wrap gap-2 mb-4">
        {EXAMPLES.map((x) => (
          <button key={x} onClick={() => submit(x)} className="text-xs rounded-full border border-line-strong px-3 py-1 text-muted hover:text-text hover:border-dim">
            {x}
          </button>
        ))}
      </div>

      {(parsed || likePlayer) && !onlyName && (
        <div className="flex flex-wrap items-center gap-2 mb-4 text-sm">
          <span className="label">Understood</span>
          {likePlayer && <Chip>Similar to {likePlayer.name}</Chip>}
          {parsed?.understood.map((u) => <Chip key={u}>{u}</Chip>)}
          {parsed && parsed.understood.length === 0 && !likePlayer && <span className="text-muted">No player by that name, and no position, age or budget. Try one of those.</span>}
          {parsed && parsed.leftover.length > 0 && <span className="text-dim">· ignored: {parsed.leftover.join(", ")}</span>}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div className="flex gap-1">
          <button className={`btn text-sm ${tab === "search" ? "btn-primary" : ""}`} onClick={() => setTab("search")}>Results</button>
          <button className={`btn text-sm ${tab === "shortlist" ? "btn-primary" : ""}`} onClick={() => setTab("shortlist")}>Shortlist ({shortlist.length})</button>
        </div>
        {tab === "search" && (
          <>
            <label className="text-sm"><span className="label block">Position</span>
              <select value={group} onChange={(e) => setGroup(e.target.value as PositionGroup | "")} className="rounded-md bg-raised border border-line-strong px-2 py-1.5">
                <option value="">Any</option><option value="GK">Goalkeeper</option><option value="DEF">Defender</option><option value="MID">Midfielder</option><option value="ATT">Forward</option>
              </select>
            </label>
            <label className="text-sm"><span className="label block">Max age</span>
              <input value={maxAge} onChange={(e) => setMaxAge(e.target.value.replace(/\D/g, ""))} className="w-20 rounded-md bg-raised border border-line-strong px-2 py-1.5" />
            </label>
            <label className="text-sm"><span className="label block">Max value €M</span>
              <input value={maxValue} onChange={(e) => setMaxValue(e.target.value.replace(/[^\d.]/g, ""))} className="w-24 rounded-md bg-raised border border-line-strong px-2 py-1.5" />
            </label>
          </>
        )}
      </div>

      {tab === "search" && nameHits.length > 0 && (
        <NameMatches players={nameHits} query={query} />
      )}

      {tab === "search" && onlyName ? null : tab === "shortlist" ? (
        shortlist.length === 0 ? <Empty>Your shortlist is empty. Use ☆ on a search result to add players.</Empty> : (
          <div className="card overflow-x-auto">
            <table className="table-broadcast text-sm">
              <thead><tr><th></th><th>Pos</th><th>Player</th><th>Club</th><th className="text-right">Ovr</th><th className="text-right">Pot</th><th className="text-right">Value</th></tr></thead>
              <tbody>
                {shortlist.map((p) => (
                  <tr key={p.id}>
                    <td><button className="text-accent" onClick={() => run({ type: "toggleShortlist", playerId: p.id })} title="Remove">★</button></td>
                    <td><PosTag pos={p.positions[0]} /></td>
                    <td><PlayerLink player={p} /></td>
                    <td>{p.clubId && <span className="flex items-center gap-2"><ClubBadge club={world.clubs[p.clubId]} size={18} />{world.clubs[p.clubId].shortName}</span>}</td>
                    <td className="text-right"><Rating value={ratingOf(p)} size="sm" /></td>
                    <td className="num text-right text-muted">{p.potential}</td>
                    <td className="num text-right">{money(p.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : rows.length === 0 ? (
        <Empty>No players match. Loosen a filter or raise the budget.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-broadcast text-sm min-w-[900px]">
            <thead>
              <tr>
                <th></th><th>Pos</th><th>Player</th><th>Club</th><th className="text-right">Age</th><th className="text-right">Ovr</th>
                <th className="text-right">Pot</th>{world.managers ? <th title="How well he suits your tactics (the scout's estimate)">Fit</th> : null}<th className="text-right">Value</th>{likePlayer || filters.similarTo ? <th className="text-right">Match</th> : null}<th>Why</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const starred = world.shortlist?.includes(r.player.id);
                return (
                  <tr key={r.player.id}>
                    <td>
                      <button className={starred ? "text-accent" : "text-dim hover:text-text"} onClick={() => run({ type: "toggleShortlist", playerId: r.player.id })} title={starred ? "Remove from shortlist" : "Add to shortlist"}>
                        {starred ? "★" : "☆"}
                      </button>
                    </td>
                    <td><PosTag pos={r.player.positions[0]} /></td>
                    <td><PlayerLink player={r.player} /></td>
                    <td>{r.player.clubId && <span className="flex items-center gap-2 whitespace-nowrap"><ClubBadge club={world.clubs[r.player.clubId]} size={18} />{world.clubs[r.player.clubId].shortName}</span>}</td>
                    <td className="num text-right">{r.age}</td>
                    <td className="text-right"><Rating value={r.overall} size="sm" /></td>
                    <td className="num text-right text-muted">{r.player.potential}</td>
                    {world.managers ? <td>{r.player.clubId === world.meta.userClubId ? null : <FitChip fit={systemFit(world, r.player, world.meta.userClubId, false)} />}</td> : null}
                    <td className="num text-right">{money(r.player.value)}</td>
                    {r.similarity !== undefined ? <td className="num text-right font-semibold text-accent">{r.similarity}%</td> : null}
                    <td className="text-muted text-xs max-w-[320px]">{r.reasons.join(" · ")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const ratingOf = overall;

/** Players found by name, including your own and free agents. */
function NameMatches({ players, query }: { players: Player[]; query: string }) {
  const world = useWorld();
  const { run } = useGame();
  return (
    <div className="card overflow-x-auto mb-5">
      <p className="label px-4 pt-3">Players named “{query}”</p>
      <table className="table-broadcast text-sm">
        <thead><tr><th></th><th>Pos</th><th>Player</th><th>Club</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Pot</th><th className="text-right">Value</th></tr></thead>
        <tbody>
          {players.map((p) => {
            const starred = world.shortlist?.includes(p.id);
            const club = p.clubId ? world.clubs[p.clubId] : null;
            return (
              <tr key={p.id}>
                <td>
                  {p.clubId !== world.meta.userClubId && (
                    <button className={starred ? "text-accent" : "text-dim hover:text-text"} onClick={() => run({ type: "toggleShortlist", playerId: p.id })} title={starred ? "Remove from shortlist" : "Add to shortlist"}>
                      {starred ? "★" : "☆"}
                    </button>
                  )}
                </td>
                <td><PosTag pos={p.positions[0]} /></td>
                <td className="whitespace-nowrap"><PlayerLink player={p} /></td>
                <td>{club ? <span className="flex items-center gap-2 whitespace-nowrap"><ClubBadge club={club} size={18} />{club.shortName}</span> : <span className="text-muted">Free agent</span>}</td>
                <td className="num text-right">{ageOn(p.birthDate, world.meta.date)}</td>
                <td className="text-right"><Rating value={ratingOf(p)} size="sm" /></td>
                <td className="num text-right text-muted">{p.potential}</td>
                <td className="num text-right">{money(p.value)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-accent-soft text-accent px-3 py-0.5 text-xs font-semibold">{children}</span>;
}
