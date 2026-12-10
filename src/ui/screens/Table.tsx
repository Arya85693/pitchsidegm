/**
 * League tables for all five leagues, with European and relegation zones.
 */
import { Link, useParams } from "react-router-dom";
import { PYRAMID } from "../../engine/pyramid";
import { useWorld } from "../../game/GameContext";
import { ClubLink, FormDots, PageTitle } from "../components/bits";
import { clubForm, table, userLeague } from "../lib/select";

export function TableScreen() {
  const world = useWorld();
  const { leagueId } = useParams();
  const league = world.leagues.find((l) => l.id === leagueId) ?? userLeague(world);
  const rows = table(world, league.id);

  const pyramid = PYRAMID[league.country];
  const hasSecondTier = world.leagues.some((l) => l.country === league.country && l.tier === 2);
  const zone = (pos: number) => {
    if (league.tier === 2 && pyramid) {
      if (pos <= pyramid.autoUp) return { color: "#4CC38A", label: "Promotion" };
      const po = pyramid.playoff;
      if (po.kind === "second-tier" && po.positions.includes(pos)) return { color: "#B794F4", label: "Promotion play-off" };
      if (po.kind === "cross" && po.secondTierPosition === pos) return { color: "#B794F4", label: "Promotion play-off" };
      return null;
    }
    if (hasSecondTier && pyramid?.playoff.kind === "cross" && pyramid.playoff.topTierPosition === pos) return { color: "#B794F4", label: "Relegation play-off" };
    if (league.europe.ucl.includes(pos)) return { color: "#4CC38A", label: "Champions League" };
    if (league.europe.uel.includes(pos)) return { color: "#FF6B2C", label: "Europa League" };
    if (league.europe.uecl.includes(pos)) return { color: "#F2B84B", label: "Conference League" };
    if (league.relegation.includes(pos)) return { color: "#F0605D", label: "Relegation" };
    return null;
  };

  return (
    <div>
      <PageTitle kicker={world.meta.season} title={league.name} />
      <div className="flex flex-wrap gap-2 mb-4">
        {world.leagues.map((l) => (
          <Link key={l.id} to={`/table/${l.id}`} className={`btn text-sm ${l.id === league.id ? "btn-primary" : ""}`}>
            {l.shortName}
          </Link>
        ))}
      </div>
      <div className="card overflow-x-auto">
        <table className="table-broadcast min-w-[720px]">
          <thead>
            <tr>
              <th className="w-10">#</th><th>Club</th>
              <th className="text-right">P</th><th className="text-right">W</th><th className="text-right">D</th><th className="text-right">L</th>
              <th className="text-right">GF</th><th className="text-right">GA</th><th className="text-right">GD</th>
              <th className="text-right">Pts</th><th className="pl-6">Form</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const z = zone(i + 1);
              const mine = r.clubId === world.meta.userClubId;
              const adj = world.clubs[r.clubId].pointsAdjustment;
              return (
                <tr key={r.clubId} className={mine ? "bg-accent-soft" : ""}>
                  <td className="num font-semibold" style={{ boxShadow: z ? `inset 3px 0 0 ${z.color}` : undefined }} title={z?.label}>
                    {i + 1}
                  </td>
                  <td><ClubLink club={world.clubs[r.clubId]} /></td>
                  <td className="num text-right">{r.played}</td>
                  <td className="num text-right">{r.won}</td>
                  <td className="num text-right">{r.drawn}</td>
                  <td className="num text-right">{r.lost}</td>
                  <td className="num text-right">{r.goalsFor}</td>
                  <td className="num text-right">{r.goalsAgainst}</td>
                  <td className="num text-right">{r.goalsFor - r.goalsAgainst}</td>
                  <td className="num text-right font-bold text-lg">
                    {r.points}
                    {adj !== 0 && <span className="text-neg text-xs align-top ml-0.5" title={`Includes a ${adj} point adjustment`}>*</span>}
                  </td>
                  <td className="pl-6"><FormDots results={clubForm(world, r.clubId)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted">
        {(league.tier === 2
          ? [["#4CC38A", "Promotion"], ["#B794F4", "Promotion play-off"]]
          : [["#4CC38A", "Champions League"], ["#FF6B2C", "Europa League"], ["#F2B84B", "Conference League"],
             ...(hasSecondTier && pyramid?.playoff.kind === "cross" ? [["#B794F4", "Relegation play-off"]] : []), ["#F0605D", "Relegation"]]
        ).map(([c, l]) => (
          <span key={l} className="flex items-center gap-1.5"><span className="h-3 w-1" style={{ background: c }} />{l}</span>
        ))}
        <span>* points adjustment applied</span>
      </div>
    </div>
  );
}
