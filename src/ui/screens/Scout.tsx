/**
 * Scouting: plain-English search, quick filters and similar players. The shortlist lives in
 * Transfers › Shortlist. The search sits in the banner; players come back in a table.
 */
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { seasonStartYear } from "../../engine/calendar";
import { parseQuery, searchByName } from "../../engine/scouting/query";
import { matches, type ScoutFilters } from "../../engine/scouting/filters";
import { applyQuick, quickDefaults, type QuickFilters } from "../../engine/scouting/quick";
import { scout } from "../../engine/scouting/search";
import { ageOn, overall } from "../../engine/ratings";
import type { Player, PositionGroup } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, FitChip, PlayerLink, PosTag } from "../components/bits";
import { Chip, RatingBlock } from "../components/ClubTiles";
import { Slab, Tile } from "../components/kit";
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

const field = "rounded-[3px] border border-line-strong bg-raised px-3 py-2 font-display text-lg font-semibold";

export function ScoutScreen() {
  const world = useWorld();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get("q") ?? "");
  const query = params.get("q") ?? "";
  // The quick filters live in the address (?pos=&age=&value=), so Back from a player keeps them.
  // Absent: untouched, the search's own limit stands.
  const quick: QuickFilters = { pos: params.has("pos") ? (params.get("pos") as PositionGroup | "") : null, age: params.get("age"), value: params.get("value") };
  const setQuick = (key: "pos" | "age" | "value", v: string) => {
    const next = new URLSearchParams(params);
    next.set(key, v);
    setParams(next, { replace: true });
  };
  const like = params.get("like");
  const club = world.clubs[world.meta.userClubId];

  const players = useMemo(() => Object.values(world.players), [world.players]);
  const parsed = useMemo(
    () => (query ? parseQuery(query, { leagues: playedLeagues(world), players, seasonEndYear: seasonStartYear(world.meta.season) + 1 }) : null),
    [query, world.leagues, world.meta.season, players],
  );

  // A name typed in the box ("Saka", "bruno fer") finds those players directly.
  const nameHits = useMemo(() => (query && !like ? searchByName(query, players) : []), [query, like, players]);
  // Just a name: show only the players it names, not every player in the game.
  const onlyName = nameHits.length > 0 && !!parsed && parsed.understood.length === 0;

  const base: ScoutFilters = useMemo(() => ({ ...(parsed?.filters ?? {}), ...(like ? { similarTo: like } : {}) }), [parsed, like]);
  const shown = quickDefaults(base);
  const filters: ScoutFilters = useMemo(
    () => ({ ...applyQuick(base, quick), excludeClubId: world.meta.userClubId }),
    [base, quick.pos, quick.age, quick.value, world.meta.userClubId],
  );

  const rows = useMemo(() => scout(world, filters, 60), [world, filters]);
  // Players found by name are narrowed by the quick filters too (own players and free agents stay in).
  const named = useMemo(() => {
    const only = applyQuick({}, quick);
    return Object.keys(only).length ? nameHits.filter((p) => matches(world, p, only)) : nameHits;
  }, [nameHits, world, quick.pos, quick.age, quick.value]);
  const shortlist = (world.shortlist ?? []).map((id) => world.players[id]).filter(Boolean);
  const likePlayer = like ? world.players[like] : null;

  const submit = (text: string) => {
    setInput(text);
    const next = new URLSearchParams();
    if (text) next.set("q", text);
    setParams(next);
  };

  return (
    <div>
      <Slab club={club} className="mb-6">
        <div className="px-6 pb-7 pt-6 sm:px-8">
          <div className="max-w-4xl">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-sm font-medium" style={{ color: "var(--slab-soft)" }}>Scouting</p>
                <h1 className="text-4xl uppercase leading-none tracking-wide sm:text-5xl">Find players</h1>
              </div>
              <Link to="/transfers?tab=shortlist" className="text-sm font-semibold hover:underline">Shortlist ({shortlist.length}) ›</Link>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(input.trim());
              }}
              className="mt-5 flex gap-2 rounded-[3px] bg-black/35 p-1.5"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='A name like "Saka", or "fast left back under 23 under €25M"'
                className="min-w-0 flex-1 bg-transparent px-3 py-2 text-lg text-white outline-none placeholder:text-white/55"
                aria-label="Scouting search"
              />
              <button className="btn btn-primary px-5">Search</button>
            </form>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXAMPLES.map((x) => (
                <button key={x} onClick={() => submit(x)} className="rounded-[3px] bg-black/25 px-2.5 py-1 text-xs font-semibold hover:bg-black/45">
                  {x}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Slab>

      {(parsed || likePlayer) && !onlyName && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Understood</span>
          {likePlayer && <Chip tone="accent">Similar to {likePlayer.name}</Chip>}
          {parsed?.understood.map((u) => <Chip key={u} tone="accent">{u}</Chip>)}
          {parsed && parsed.understood.length === 0 && !likePlayer && <span className="text-muted">No player by that name, and no position, age or budget. Try one of those.</span>}
          {parsed && parsed.leftover.length > 0 && <span className="text-dim">Ignored: {parsed.leftover.join(", ")}</span>}
        </div>
      )}

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="grid gap-1"><span className="text-sm text-muted">Position</span>
          <select value={quick.pos ?? shown.pos} onChange={(e) => setQuick("pos", e.target.value)} className={field}>
            <option value="">Any</option><option value="GK">Goalkeeper</option><option value="DEF">Defender</option><option value="MID">Midfielder</option><option value="ATT">Forward</option>
          </select>
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Max age</span>
          <input value={quick.age ?? shown.age} onChange={(e) => setQuick("age", e.target.value.replace(/\D/g, ""))} className={`${field} w-24`} inputMode="numeric" />
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Max value €M</span>
          <input value={quick.value ?? shown.value} onChange={(e) => setQuick("value", e.target.value.replace(/[^\d.]/g, ""))} className={`${field} w-28`} inputMode="decimal" />
        </label>
      </div>

      {named.length > 0 && <NameMatches players={named} query={query} />}
      {onlyName && named.length === 0 && <Tile className="mb-6 py-6 text-center"><p className="font-display text-xl">Nobody by that name fits the filters</p></Tile>}

      {onlyName ? null : rows.length === 0 ? (
        <Tile className="py-8 text-center"><p className="font-display text-xl">No players match. Loosen a filter or raise the budget.</p></Tile>
      ) : (
        <ResultsTable rows={rows.map((r) => ({ player: r.player, age: r.age, ovr: r.overall, similarity: r.similarity, reasons: r.reasons }))} showMatch={!!(likePlayer || filters.similarTo)} />
      )}
    </div>
  );
}

interface Row { player: Player; age: number; ovr: number; similarity?: number; reasons?: string[] }

/** Players in a table: the one place a table reads best. Rating and potential on coloured blocks. */
function ResultsTable({ rows, showMatch = false, showWhy = true }: { rows: Row[]; showMatch?: boolean; showWhy?: boolean }) {
  const world = useWorld();
  const { run } = useGame();
  return (
    <div className="overflow-x-auto rounded-[3px] bg-card">
      <table className="table-fm min-w-[880px] text-sm">
        <thead>
          <tr>
            <th className="w-8"><span className="sr-only">Shortlist</span></th><th>Pos</th><th>Player</th><th>Club</th><th className="r">Age</th><th className="r">Ovr</th>
            <th className="r">Pot</th>{world.managers ? <th title="How well he suits your tactics (the scout's estimate)">Fit</th> : null}<th className="r">Value</th>{showMatch ? <th className="r">Match</th> : null}{showWhy ? <th>Why</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = r.player;
            const starred = world.shortlist?.includes(p.id);
            const own = p.clubId === world.meta.userClubId;
            const club = p.clubId ? world.clubs[p.clubId] : null;
            return (
              <tr key={p.id} data-scout-result>
                <td>
                  {!own && (
                    <button className={`text-lg leading-none ${starred ? "text-accent" : "text-dim hover:text-text"}`} onClick={() => run({ type: "toggleShortlist", playerId: p.id })}
                      aria-label={starred ? `Remove ${p.name} from shortlist` : `Add ${p.name} to shortlist`} title={starred ? "Remove from shortlist" : "Add to shortlist"}>
                      {starred ? "★" : "☆"}
                    </button>
                  )}
                </td>
                <td><PosTag pos={p.positions[0]} /></td>
                <td className="font-display text-base font-bold"><PlayerLink player={p} /></td>
                <td>{club ? <span className="flex items-center gap-2"><ClubBadge club={club} size={18} />{club.shortName}</span> : <span className="text-muted">Free agent</span>}</td>
                <td className="num r">{r.age}</td>
                <td className="r"><RatingBlock value={r.ovr} size="sm" /></td>
                <td className="num r text-muted">{p.potential}</td>
                {world.managers ? <td>{own ? null : <FitChip fit={systemFit(world, p, world.meta.userClubId, false)} />}</td> : null}
                <td className="num r font-semibold">{money(p.value)}</td>
                {showMatch ? <td className="num r font-bold text-accent">{r.similarity !== undefined ? `${r.similarity}%` : ""}</td> : null}
                {showWhy ? <td className="max-w-[320px] whitespace-normal text-xs text-muted">{(r.reasons ?? []).join(", ")}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const ratingOf = overall;

/** Players found by name, including your own and free agents. */
function NameMatches({ players, query }: { players: Player[]; query: string }) {
  const world = useWorld();
  return (
    <section className="mb-8">
      <h2 className="mb-2 text-2xl">Players named “{query}”</h2>
      <ResultsTable rows={players.map((p) => ({ player: p, age: ageOn(p.birthDate, world.meta.date), ovr: ratingOf(p) }))} showWhy={false} />
    </section>
  );
}
