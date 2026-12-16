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
import { POSITION_GROUP, type Player, type Position, type PositionGroup } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { ClubBadge, FitChip, PlayerLink, PosTag } from "../components/bits";
import { Chip, RatingBlock } from "../components/ClubTiles";
import { Slab, Tile } from "../components/kit";
import { systemFit } from "../../engine/managers";
import { money, POSITION_NAME } from "../lib/format";
import { fitStep } from "../lib/playerSearch";

type ScoutSort = "match" | "fit" | "ovr" | "pot" | "value";
import { playedLeagues } from "../../engine/world";
import { Tip } from "../components/Tip";

const EXAMPLES = [
  "fast left back under 23 under €25M",
  "players like Lamine Yamal under $30M",
  "cheap striker with 5+ goals",
  "tall centre-back in the premier league",
  "wonderkid",
  "creative midfielder from serie a",
];

const PAGE = 60;
const field = "rounded-[3px] border border-line-strong bg-raised px-3 py-2 font-display text-lg font-semibold";

export function ScoutScreen() {
  const world = useWorld();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get("q") ?? "");
  const query = params.get("q") ?? "";
  // The quick filters live in the address (?pos=&age=&value=), so Back from a player keeps them.
  // Absent: untouched, the search's own limit stands.
  const quick: QuickFilters = {
    pos: params.has("pos") ? (params.get("pos") as PositionGroup | "") : null,
    spot: params.has("spot") ? (params.get("spot") as Position | "") : null,
    age: params.get("age"), value: params.get("value"),
  };
  const mainOnly = params.get("main") === "1";
  const setQuick = (key: "pos" | "spot" | "age" | "value", v: string) => {
    const next = new URLSearchParams(params);
    next.set(key, v);
    // A new group clears the exact spot picked in the old one.
    if (key === "pos") next.set("spot", "");
    setParams(next, { replace: true });
  };
  const like = params.get("like");
  // Sixty at a time; a new search starts from the top again.
  const [shownRows, setShownRows] = useState(PAGE);
  const [lastSearch, setLastSearch] = useState(params.toString());
  if (lastSearch !== params.toString()) { setLastSearch(params.toString()); setShownRows(PAGE); }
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
    () => ({ ...applyQuick(base, quick), excludeClubId: world.meta.userClubId, ...(mainOnly ? { mainOnly } : {}) }),
    [base, quick.pos, quick.spot, quick.age, quick.value, mainOnly, world.meta.userClubId],
  );

  // On top of the search: lowest rating, potential and fit, and the order (fit first, then rating,
  // potential and value; a "players like" search keeps its closest matches first).
  const minOvr = Number(params.get("ovr") ?? 0) || 0, minPot = Number(params.get("pot") ?? 0) || 0;
  const minFit = params.has("fit") ? Number(params.get("fit")) : -1;
  const order = (params.get("sort") ?? (like ? "match" : "fit")) as ScoutSort;
  const setParam = (key: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(key, v); else next.delete(key);
    setParams(next, { replace: true });
  };
  const rows = useMemo(() => {
    const me = world.meta.userClubId;
    const out = scout(world, filters, 600)
      .map((r) => ({ ...r, fit: world.managers ? systemFit(world, r.player, me, false) : 0 }))
      .filter((r) => r.overall >= minOvr && r.player.potential >= minPot && (minFit <= -1 || r.fit >= minFit));
    // Main-position players first, then those who also play there.
    const main = (a: typeof out[number], b: typeof out[number]) => (a.match === "also" ? 1 : 0) - (b.match === "also" ? 1 : 0);
    const tail = (a: typeof out[number], b: typeof out[number]) => b.overall - a.overall || b.player.potential - a.player.potential || b.player.value - a.player.value;
    if (order === "fit") out.sort((a, b) => main(a, b) || fitStep(b.fit) - fitStep(a.fit) || tail(a, b));
    else if (order === "ovr") out.sort((a, b) => main(a, b) || tail(a, b));
    else if (order === "pot") out.sort((a, b) => main(a, b) || b.player.potential - a.player.potential || b.overall - a.overall);
    else if (order === "value") out.sort((a, b) => main(a, b) || a.player.value - b.player.value);
    return out;
  }, [world, filters, minOvr, minPot, minFit, order]);
  // Players found by name are narrowed by the quick filters too (own players and free agents stay in).
  const named = useMemo(() => {
    const only = { ...applyQuick({}, quick), ...(mainOnly ? { mainOnly } : {}) };
    return Object.keys(only).length ? nameHits.filter((p) => matches(world, p, only)) : nameHits;
  }, [nameHits, world, quick.pos, quick.spot, quick.age, quick.value, mainOnly]);
  const shortlist = (world.shortlist ?? []).map((id) => world.players[id]).filter(Boolean);
  const likePlayer = like ? world.players[like] : null;

  const group = quick.pos ?? shown.pos;
  const spot = group ? quick.spot ?? shown.spot : "";
  const spots = (Object.keys(POSITION_GROUP) as Position[]).filter((x) => POSITION_GROUP[x] === group);
  const submit = (text: string) => {
    setInput(text);
    const next = new URLSearchParams();
    if (text) next.set("q", text);
    setParams(next);
  };

  return (
    <div>
      <Tip id="scout">Tell the scout what you need: position, rating, potential, fit and price. Fit is how well a player suits your tactics.</Tip>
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
          <select value={group} onChange={(e) => setQuick("pos", e.target.value)} className={field}>
            <option value="">Any</option><option value="GK">Goalkeeper</option><option value="DEF">Defender</option><option value="MID">Midfielder</option><option value="ATT">Forward</option>
          </select>
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Exact position</span>
          <select value={spot} disabled={!group} onChange={(e) => setQuick("spot", e.target.value)} className={`${field} disabled:opacity-40`}>
            <option value="">{group ? "Any" : "Pick a position first"}</option>
            {spots.map((x) => <option key={x} value={x}>{POSITION_NAME[x]}</option>)}
          </select>
        </label>
        {group && (
          <button type="button" className={`search-toggle self-end mb-1${mainOnly ? " is-on" : ""}`} aria-pressed={mainOnly} onClick={() => setParam("main", mainOnly ? "" : "1")}
            title="Off: players who also play there (listed, or rated within 2 of their best there) are shown after the rest">Main position only</button>
        )}
        <label className="grid gap-1"><span className="text-sm text-muted">Max age</span>
          <input value={quick.age ?? shown.age} onChange={(e) => setQuick("age", e.target.value.replace(/\D/g, ""))} className={`${field} w-24`} inputMode="numeric" />
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Max value €M</span>
          <input value={quick.value ?? shown.value} onChange={(e) => setQuick("value", e.target.value.replace(/[^\d.]/g, ""))} className={`${field} w-28`} inputMode="decimal" />
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Min rating</span>
          <input value={minOvr || ""} placeholder="Any" onChange={(e) => setParam("ovr", e.target.value.replace(/\D/g, ""))} className={`${field} w-24`} inputMode="numeric" />
        </label>
        <label className="grid gap-1"><span className="text-sm text-muted">Min potential</span>
          <input value={minPot || ""} placeholder="Any" onChange={(e) => setParam("pot", e.target.value.replace(/\D/g, ""))} className={`${field} w-24`} inputMode="numeric" />
        </label>
        {world.managers && (
          <label className="grid gap-1"><span className="text-sm text-muted">Fit</span>
            <select value={minFit} onChange={(e) => setParam("fit", e.target.value === "-1" ? "" : e.target.value)} className={field}>
              <option value={-1}>Any</option><option value={-0.15}>OK or better</option><option value={0.15}>Good or better</option><option value={0.4}>Ideal</option>
            </select>
          </label>
        )}
        <label className="grid gap-1"><span className="text-sm text-muted">Order</span>
          <select value={order} onChange={(e) => setParam("sort", e.target.value)} className={field}>
            {like && <option value="match">Closest match</option>}
            {world.managers && <option value="fit">Fit, then rating</option>}
            <option value="ovr">Rating</option><option value="pot">Potential</option><option value="value">Cheapest</option>
          </select>
        </label>
      </div>

      {named.length > 0 && <NameMatches players={named} query={query} />}
      {onlyName && named.length === 0 && <Tile className="mb-6 py-6 text-center"><p className="font-display text-xl">Nobody by that name fits the filters</p></Tile>}

      {onlyName ? null : rows.length === 0 ? (
        <Tile className="py-8 text-center"><p className="font-display text-xl">No players match. Loosen a filter or raise the budget.</p></Tile>
      ) : (
        <>
          <ResultsTable rows={rows.slice(0, shownRows).map((r) => ({ player: r.player, age: r.age, ovr: r.overall, similarity: r.similarity, reasons: r.reasons, match: r.match, posRating: r.posRating }))} showMatch={!!(likePlayer || filters.similarTo)} />
          {rows.length > shownRows && (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <span className="text-muted">Showing {shownRows} of {rows.length}</span>
              <button className="btn text-sm" onClick={() => setShownRows((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shownRows)} more</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface Row { player: Player; age: number; ovr: number; similarity?: number; reasons?: string[]; match?: "main" | "also"; posRating?: number }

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
                <td className="font-display text-base font-bold">
                  <PlayerLink player={p} />
                  {r.match === "also" && <span className="ml-1.5 font-sans text-xs font-normal text-muted" title="Not his main position: listed there, or rated within 2 of his best there">Also plays here · <span className="num text-text">{r.posRating}</span></span>}
                </td>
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
