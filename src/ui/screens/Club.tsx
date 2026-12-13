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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="label">{label}</dt>
      <dd className="num text-2xl font-bold">{value}</dd>
    </div>
  );
}

