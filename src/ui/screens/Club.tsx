/**
 * Club profile: a banner in the club's colours with its place, strength, squad value and wages;
 * then the overview (manager, board and fans, form, tactics, rivals, academy), the squad as
 * player tiles by line, and its history in this save.
 */
import { Link, useParams } from "react-router-dom";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty } from "../components/bits";
import { Chip, ClubCard, RatingBlock, clubEdge, ordinal } from "../components/ClubTiles";
import { Figure, Slab, Tabs, Tile, useTab } from "../components/kit";
import { money } from "../lib/format";
import { age, clubForm, group, ovr, squad, table, teamStrength } from "../lib/select";
import { themeVars } from "../lib/theme";
import { AcademyPanel } from "./Academy";
import { ManagerPanel } from "./Managers";
import { formatDay } from "../../engine/calendar";
import { RIVALRIES } from "../../engine/transfers/rivals";
import type { Club, Player, PositionGroup } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { targetLine, targetWords } from "../lib/board";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "squad", label: "Squad" },
  { id: "history", label: "History" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function ClubScreen() {
  const world = useWorld();
  const { clubId } = useParams();
  const [tab, setTab] = useTab(TABS.map((t) => t.id) as Tab[]);
  const club = clubId ? world.clubs[clubId] : undefined;
  if (!club) return <Empty>Club not found.</Empty>;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const players = squad(world, club.id);
  // A club from outside the game's leagues plays only in Europe: no table, no manager on record.
  const guest = !!league?.external;
  const position = league && !guest ? table(world, league.id).findIndex((r) => r.clubId === club.id) + 1 : 0;
  const squadValue = players.reduce((s, p) => s + p.value, 0);
  const wages = players.reduce((s, p) => s + p.contract.wage, 0);
  const manager = club.id === world.meta.userClubId ? "You" : club.managerName ?? (world.managers && !guest ? "Caretaker in charge" : null);

  return (
    // The club's own colours on its page: the accent too.
    <div style={themeVars(club.colors)}>
      <Slab club={club} className="mb-6">
        <div className="flex flex-wrap items-center gap-4 px-6 pt-5 sm:px-8">
          <ClubBadge club={club} size={56} />
          <div className="min-w-0">
            <p className="text-sm font-medium" style={{ color: "var(--slab-soft)" }}>{guest ? `${club.country}, European football only` : league?.name}</p>
            <h1 className="text-3xl uppercase leading-none tracking-wide sm:text-5xl">{club.name}</h1>
            <p className="mt-1 text-sm" style={{ color: "var(--slab-soft)" }}>
              {club.stadium ?? "Stadium unknown"}
              {club.capacity ? `, ${club.capacity.toLocaleString()} seats` : ""}
              {manager ? <> <span aria-hidden>|</span> Manager: {manager}</> : null}
            </p>
          </div>
        </div>
        <div className="slab-split grid grid-cols-2 pb-5 pt-2 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="col-span-2 px-6 py-2 sm:px-8 md:col-span-1">
            <Figure size="lg" label={guest ? "League" : "League position"} value={position ? ordinal(position) : "–"} sub={league && !guest ? `of ${league.clubIds.length}` : undefined} />
          </div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Strength" value={teamStrength(world, club.id)} sub="Best eleven, average" /></div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Squad value" value={money(squadValue)} sub={`${players.length} players`} /></div>
          <div className="px-6 py-2 sm:px-8"><Figure size="sm" label="Weekly wages" value={money(wages)} /></div>
        </div>
      </Slab>

      <Tabs label={club.name} tabs={TABS} value={tab} onChange={setTab} />
      <div className="pt-6" role="tabpanel">
        {tab === "overview" && <Overview world={world} club={club} guest={guest} />}
        {tab === "squad" && <SquadTiles world={world} players={players} />}
        {tab === "history" && <History world={world} club={club} guest={guest} />}
      </div>
    </div>
  );
}

const RESULT_TONE = { W: "var(--color-pos)", D: "var(--color-line-strong)", L: "var(--color-neg)" } as const;

function Overview({ world, club, guest }: { world: GameWorld; club: Club; guest: boolean }) {
  const form = clubForm(world, club.id, 6);
  const results = world.fixtures.filter((f) => f.result && (f.homeId === club.id || f.awayId === club.id)).slice(-6).reverse();
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {!guest && <div className="lg:col-span-2"><ManagerPanel club={club} /></div>}
      <Tile tone="raised" className="tile-cut">
        <p className="text-sm text-muted">Tactics</p>
        <p className="num mt-1 text-6xl font-extrabold leading-none">{club.tactics.formation}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Chip>{cap(club.tactics.mentality)}</Chip>
          <Chip>{cap(club.tactics.pressing)} press</Chip>
          <Chip>{cap(club.tactics.tempo)} tempo</Chip>
        </div>
      </Tile>
      {!guest && <BoardAndFans club={club} />}
      <Tile className={guest ? "lg:col-span-2" : ""}>
        <p className="text-sm text-muted">Form</p>
        {form.length === 0 ? <p className="mt-2 font-display text-xl">No matches yet</p> : (
          <div className="mt-2 flex gap-1.5" aria-label={`Form: ${form.join(" ")}`}>
            {form.map((r, i) => (
              <span key={i} className="num grid h-11 w-11 place-items-center rounded-[3px] text-xl font-extrabold" style={{ background: RESULT_TONE[r], color: r === "D" ? "var(--color-text)" : "#0B1410" }}>{r}</span>
            ))}
          </div>
        )}
        {results.length > 0 && (
          <ul className="mt-4 grid gap-1">
            {results.map((f) => {
              const home = world.clubs[f.homeId];
              const away = world.clubs[f.awayId];
              return (
                <li key={f.id}>
                  <Link to={world.results[f.id] ? `/match/${f.id}` : "#"} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-[3px] bg-white/[0.03] px-2 py-1.5 text-sm hover:bg-card-hover">
                    <span className="flex items-center justify-end gap-1.5 truncate text-right">{home.shortName}<ClubBadge club={home} size={16} /></span>
                    <span className="num min-w-12 text-center text-base font-bold">{f.result!.homeGoals}-{f.result!.awayGoals}</span>
                    <span className="flex items-center gap-1.5 truncate"><ClubBadge club={away} size={16} />{away.shortName}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Tile>
      {!guest && <Rivals club={club} />}
      <div className="lg:col-span-3"><AcademyPanel club={club} /></div>
    </div>
  );
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const TONE_COLOUR = { high: "pos", mid: "surface", low: "neg" } as const;

/** The board's target and patience, and the fans' mood. */
function BoardAndFans({ club }: { club: Club }) {
  const world = useWorld();
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const target = club.board?.expected;
  const patience = club.board?.patience ?? 1;
  const fans = club.fans;
  const mood = fans?.mood ?? 50;
  const words = target && league ? targetWords(target, league) : null;
  return (
    <>
      <Tile tone={words ? TONE_COLOUR[words[1]] : "surface"}>
        <p className="text-sm opacity-75">The board wants</p>
        <p className="mt-1 font-display text-3xl font-bold leading-tight">{target && league ? targetLine(target, league) : "No target set"}</p>
        {words && <p className="mt-1 text-sm opacity-75">{words[0]}</p>}
        <p className="mt-4 text-sm opacity-75">Patience</p>
        <p className="font-display text-xl font-bold">{patience > 1.2 ? "Quick to change manager" : patience < 0.8 ? "More patient than most" : "About average"}</p>
        <p className="text-xs opacity-60">From its real record of managerial changes since 2010</p>
      </Tile>
      <Tile tone={mood >= 65 ? "pos" : mood < 40 ? "neg" : "surface"}>
        <p className="text-sm opacity-75">The fans</p>
        <p className="mt-1 flex items-baseline gap-3">
          <span className="num text-6xl font-extrabold leading-none">{mood}</span>
          <span className="font-display text-2xl font-bold">{fans?.label ?? "Content"}</span>
        </p>
        <span className="mt-3 block h-1.5 bg-black/30"><span className="block h-full bg-white/80" style={{ width: `${mood}%` }} /></span>
        {fans?.events[0] && <p className="mt-3 text-sm opacity-80">{fans.events[0].text}</p>}
      </Tile>
    </>
  );
}

const RIVAL_WORDS = { 1: "Fiercest rivals", 2: "Bitter rivals", 3: "Rivals" } as const;

/** Its rivals in the game, and this season's derbies. */
function Rivals({ club }: { club: Club }) {
  const world = useWorld();
  const rivals = RIVALRIES.filter((r) => r.a === club.id || r.b === club.id)
    .map((r) => ({ id: r.a === club.id ? r.b : r.a, tier: r.tier }))
    .filter((r) => world.clubs[r.id])
    .sort((a, b) => a.tier - b.tier);
  if (!rivals.length) return null;
  return (
    <section className="lg:col-span-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl">Rivals</h2>
        <p className="text-sm text-muted">Derby results move the fans more than other games, and the board feels a derby defeat.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rivals.map((r) => {
          const rc = world.clubs[r.id];
          const derbies = world.fixtures.filter((f) => f.result && ((f.homeId === club.id && f.awayId === r.id) || (f.awayId === club.id && f.homeId === r.id)));
          return (
            <Link key={r.id} to={`/club/${r.id}`} className="block hover:brightness-110">
              <ClubCard club={rc} right={<Chip tone="dark">{RIVAL_WORDS[r.tier]}</Chip>}>
                {derbies.length > 0 ? (
                  <ul className="grid gap-1 text-sm">
                    {derbies.map((f) => (
                      <li key={f.id} className="num">{world.clubs[f.homeId].shortName} <b>{f.result!.homeGoals}-{f.result!.awayGoals}</b> {world.clubs[f.awayId].shortName}</li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted">No derby yet this season</p>}
              </ClubCard>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

const GROUPS: [PositionGroup, string][] = [["GK", "Goalkeepers"], ["DEF", "Defenders"], ["MID", "Midfielders"], ["ATT", "Forwards"]];

/** The squad as tiles, line by line, best first. */
function SquadTiles({ world, players }: { world: GameWorld; players: Player[] }) {
  return (
    <div className="space-y-6">
      {GROUPS.map(([g, label]) => {
        const list = players.filter((p) => group(p) === g).sort((a, b) => ovr(b) - ovr(a));
        if (!list.length) return null;
        return (
          <section key={g}>
            <h2 className="mb-2 text-2xl">{label} <span className="num text-lg text-muted">{list.length}</span></h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {list.map((p) => (
                <li key={p.id}>
                  <Link to={`/player/${p.id}`} className="flex items-center gap-3 rounded-[3px] bg-card p-2.5 hover:bg-card-hover">
                    <RatingBlock value={ovr(p)} label="Ovr" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-lg font-bold leading-tight">{p.name}</span>
                      <span className="num block text-sm text-muted">{p.positions[0]} <span aria-hidden>|</span> {age(world, p)} yrs <span aria-hidden>|</span> pot {p.potential}</span>
                    </span>
                    <span className="num text-right text-sm font-semibold">{money(p.value)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function History({ world, club, guest }: { world: GameWorld; club: Club; guest: boolean }) {
  if (guest) return <Tile className="py-8 text-center"><p className="font-display text-xl">Plays only in Europe in this game: no history kept</p></Tile>;
  const items = honours(world, club);
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-2 text-2xl">Honours in this save</h2>
        {items.length === 0 ? (
          <Tile className="py-8 text-center"><p className="font-display text-xl">Nothing yet</p></Tile>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((h, i) => (
              <li key={i}>
                <Tile tone={h.what === "Relegated" ? "neg" : h.what === "Promoted" ? "surface" : "club"} club={club} className="tile-cut h-full">
                  <p className="num text-sm opacity-75">{h.season}</p>
                  <p className="mt-1 font-display text-2xl font-bold leading-tight">{h.what}</p>
                </Tile>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ManagerHistory club={club} />
    </div>
  );
}

function honours(world: GameWorld, club: Club): { season: string; what: string }[] {
  const out: { season: string; what: string }[] = [];
  for (const h of [...world.history].reverse()) {
    for (const [lid, cid] of Object.entries(h.champions)) if (cid === club.id) out.push({ season: h.season, what: `${world.leagues.find((l) => l.id === lid)?.name ?? "League"} champions` });
    for (const [compId, cid] of Object.entries(h.cups ?? {})) if (cid === club.id) out.push({ season: h.season, what: `Won the ${world.competitions?.find((c) => c.id === compId)?.name ?? "cup"}` });
    for (const m of h.moves ?? []) if (m.clubId === club.id) out.push({ season: h.season, what: m.how === "relegated" ? "Relegated" : "Promoted" });
  }
  return out;
}

/** Its managers since the save began: who came, who went and how. */
function ManagerHistory({ club }: { club: Club }) {
  const world = useWorld();
  const moves = (world.managerMoves ?? []).filter((m) => m.clubId === club.id).slice(-6).reverse();
  const name = (id: string | null) => (id && world.managers?.[id]?.name) || "—";
  const how: Record<string, string> = { sacked: "Sacked", poached: "Left for another club", retired: "Retired", contract: "Contract not renewed", appointed: "Appointed" };
  return (
    <section>
      <h2 className="mb-2 text-2xl">Managers in this save</h2>
      {!moves.length ? (
        <Tile className="py-8 text-center"><p className="font-display text-xl">No changes yet</p></Tile>
      ) : (
        <ul className="grid gap-2">
          {moves.map((m, i) => {
            const id = m.inId ?? m.outId;
            return (
              <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-[3px] bg-card px-4 py-3" style={clubEdge(club.colors)}>
                <span className="num w-28 text-sm text-muted">{formatDay(m.date)}</span>
                <span className="font-display text-xl font-bold">{id ? <Link to={`/manager/${id}`} className="hover:text-accent">{name(id)}</Link> : "—"}</span>
                <Chip tone={m.how === "sacked" ? "neg" : m.how === "appointed" ? "pos" : "plain"}>{how[m.how] ?? m.how}</Chip>
                {m.position ? <span className="num ml-auto text-sm text-muted">{ordinal(m.position)} at the time</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
