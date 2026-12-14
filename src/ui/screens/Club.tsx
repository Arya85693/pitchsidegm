/**
 * Club profile: overview, squad, recent results.
 */
import { Link, useParams } from "react-router-dom";
import { useWorld } from "../../game/GameContext";
import { ClubBadge, Empty, FormDots, Panel, PlayerLink, PosTag, Rating } from "../components/bits";
import { money } from "../lib/format";
import { age, clubForm, ovr, squad, table, teamStrength } from "../lib/select";
import { clubBand, clubWash, themeVars } from "../lib/theme";
import { AcademyPanel } from "./Academy";
import { ManagerPanel } from "./Managers";
import { formatDay } from "../../engine/calendar";
import { RIVALRIES } from "../../engine/transfers/rivals";
import type { Club } from "../../engine/types";
import type { GameWorld } from "../../engine/world";
import { targetLine, targetWords } from "../lib/board";

export function ClubScreen() {
  const world = useWorld();
  const { clubId } = useParams();
  const club = clubId ? world.clubs[clubId] : undefined;
  if (!club) return <Empty>Club not found.</Empty>;
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const players = squad(world, club.id);
  // A club from outside the game's leagues plays only in Europe: no table, no manager on record.
  const guest = !!league?.external;
  const position = league && !guest ? table(world, league.id).findIndex((r) => r.clubId === club.id) + 1 : 0;
  const squadValue = players.reduce((s, p) => s + p.value, 0);
  const wages = players.reduce((s, p) => s + p.contract.wage, 0);
  const results = world.fixtures.filter((f) => f.result && (f.homeId === club.id || f.awayId === club.id)).slice(-6).reverse();

  return (
    // The club's own colours on its page: the accent, a band and a wash behind the header.
    <div style={themeVars(club.colors)}>
      <div className="card mb-5 overflow-hidden" style={{ backgroundImage: clubWash(club.colors) }}>
        <div className="h-2" style={{ background: clubBand(club.colors) }} />
        <div className="flex flex-wrap items-center gap-5 p-5">
          <ClubBadge club={club} size={88} />
          <div className="min-w-0">
            <p className="label">{guest ? `${club.country} · European football only` : league?.name}</p>
            <h1 className="text-5xl leading-none">{club.name}</h1>
            <p className="text-muted mt-1">
              {club.stadium ?? "Stadium unknown"}
              {club.capacity ? ` · ${club.capacity.toLocaleString()} seats` : ""}
              {club.id === world.meta.userClubId ? " · Manager: You" : club.managerName ? ` · Manager: ${club.managerName}` : world.managers && !guest ? " · Caretaker in charge" : ""}
            </p>
          </div>
          <dl className="ml-auto grid grid-cols-2 sm:grid-cols-4 gap-x-8 gap-y-1 text-right">
            <Stat label="Position" value={position ? `${position}` : "–"} />
            <Stat label="Strength" value={String(teamStrength(world, club.id))} />
            <Stat label="Squad value" value={money(squadValue)} />
            <Stat label="Weekly wages" value={money(wages)} />
          </dl>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel title="Squad" className="lg:col-span-2">
          <table className="table-broadcast text-sm">
            <thead><tr><th>Pos</th><th>Player</th><th className="text-right">Age</th><th className="text-right">Ovr</th><th className="text-right">Pot</th><th className="text-right">Value</th></tr></thead>
            <tbody>
              {players.map((p) => (
                <tr key={p.id}>
                  <td><PosTag pos={p.positions[0]} /></td>
                  <td><PlayerLink player={p} /></td>
                  <td className="num text-right">{age(world, p)}</td>
                  <td className="text-right"><Rating value={ovr(p)} size="sm" /></td>
                  <td className="num text-right text-muted">{p.potential}</td>
                  <td className="num text-right">{money(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <div className="grid gap-5 content-start">
          {!guest && <ManagerPanel club={club} />}
          {!guest && <BoardAndFans club={club} />}
          {!guest && <Rivals club={club} />}
          {!guest && <Honours club={club} />}
          {!guest && <ManagerHistory club={club} />}
          <Panel title="Form"><FormDots results={clubForm(world, club.id, 6)} /></Panel>
          <Panel title="Recent results">
            {results.length === 0 ? <Empty>No matches yet.</Empty> : (
              <ul className="space-y-1.5 text-sm">
                {results.map((f) => (
                  <li key={f.id}>
                    <Link to={world.results[f.id] ? `/match/${f.id}` : "#"} className="flex justify-between hover:text-accent">
                      <span className="truncate">{world.clubs[f.homeId].shortName} v {world.clubs[f.awayId].shortName}</span>
                      <span className="num font-semibold">{f.result!.homeGoals}-{f.result!.awayGoals}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <AcademyPanel club={club} />
          <Panel title="Tactics">
            <p className="num text-2xl font-bold">{club.tactics.formation}</p>
            <p className="text-sm text-muted capitalize">{club.tactics.mentality} · {club.tactics.pressing} press · {club.tactics.tempo} tempo</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

/** The board's target and patience, and the fans' mood. */
function BoardAndFans({ club }: { club: Club }) {
  const world = useWorld();
  const league = world.leagues.find((l) => l.id === club.leagueId);
  const target = club.board?.expected;
  const patience = club.board?.patience ?? 1;
  const fans = club.fans;
  return (
    <Panel title="Board and fans">
      <dl className="grid gap-2 text-sm">
        {target && league ? (
          <div><dt className="label">The board wants</dt><dd className="font-semibold">{targetLine(target, league)}</dd><dd className="text-xs text-muted">{targetWords(target, league)[0]}</dd></div>
        ) : null}
        <div>
          <dt className="label">The board's patience</dt>
          <dd>{patience > 1.2 ? "Quick to change manager" : patience < 0.8 ? "More patient than most" : "About average"}</dd>
          <dd className="text-xs text-muted">From its real record of managerial changes since 2010.</dd>
        </div>
        <div><dt className="label">The fans</dt><dd>{fans ? `${fans.label} (${fans.mood}/100)` : "Content"}</dd>
          {fans?.events[0] && <dd className="text-xs text-muted">{fans.events[0].text}</dd>}
        </div>
      </dl>
    </Panel>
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
    <Panel title="Rivals">
      <ul className="grid gap-2 text-sm">
        {rivals.map((r) => {
          const derbies = world.fixtures.filter((f) => f.result && ((f.homeId === club.id && f.awayId === r.id) || (f.awayId === club.id && f.homeId === r.id)));
          return (
            <li key={r.id}>
              <div className="flex items-center justify-between gap-2">
                <Link to={`/club/${r.id}`} className="flex items-center gap-2 hover:text-accent"><ClubBadge club={world.clubs[r.id]} size={20} />{world.clubs[r.id].name}</Link>
                <span className="text-xs text-muted">{RIVAL_WORDS[r.tier]}</span>
              </div>
              {derbies.length > 0 && (
                <p className="text-xs text-muted mt-0.5">This season: {derbies.map((f) => `${world.clubs[f.homeId].shortName} ${f.result!.homeGoals}-${f.result!.awayGoals} ${world.clubs[f.awayId].shortName}`).join(" · ")}</p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">Derby results move the fans more than other games, and the board feels a derby defeat.</p>
    </Panel>
  );
}

/** What it has won since the save began (and promotions, relegations). */
function Honours({ club }: { club: Club }) {
  const world = useWorld();
  const items = honours(world, club);
  return (
    <Panel title="Honours in this save">
      {items.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <ul className="grid gap-1 text-sm">
          {items.map((h, i) => <li key={i} className="flex justify-between gap-3"><span>{h.what}</span><span className="num text-muted">{h.season}</span></li>)}
        </ul>
      )}
    </Panel>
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
  if (!moves.length) return null;
  const name = (id: string | null) => (id && world.managers?.[id]?.name) || "—";
  const how: Record<string, string> = { sacked: "Sacked", poached: "Left for another club", retired: "Retired", contract: "Contract not renewed", appointed: "Appointed" };
  return (
    <Panel title="Managers">
      <ul className="grid gap-1.5 text-sm">
        {moves.map((m, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>{m.inId ? <Link to={`/manager/${m.inId}`} className="hover:text-accent">{name(m.inId)}</Link> : m.outId ? <Link to={`/manager/${m.outId}`} className="hover:text-accent">{name(m.outId)}</Link> : "—"} <span className="text-muted">· {how[m.how] ?? m.how}{m.position ? ` (${m.position}${["th", "st", "nd", "rd"][m.position % 10 > 3 || [11, 12, 13].includes(m.position % 100) ? 0 : m.position % 10]})` : ""}</span></span>
            <span className="num text-xs text-muted">{formatDay(m.date)}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="num text-2xl font-bold">{value}</dd>
    </div>
  );
}

