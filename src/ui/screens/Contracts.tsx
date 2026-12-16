/**
 * Contracts: whose deal runs out this summer and next, with what he earns and how much he
 * matters, so renewals happen before he can talk to other clubs. Each name opens his
 * renewal screen (screens/Deal.tsx), laid out like buying a player.
 */
import { Link } from "react-router-dom";
import { seasonStartYear } from "../../engine/calendar";
import type { Player } from "../../engine/types";
import { useWorld } from "../../game/GameContext";
import { PosTag } from "../components/bits";
import { KitShirt } from "../components/KitShirt";
import { PageHead, RatingBlock } from "../components/SquadKit";
import { wage } from "../lib/format";
import { age, ovr, squad, userClub } from "../lib/select";
import { Tip } from "../components/Tip";

export function ContractsScreen() {
  const world = useWorld();
  const club = userClub(world);
  const end = seasonStartYear(world.meta.season) + 1;
  const players = squad(world, club.id).filter((p) => !p.retired && !p.loanFrom);
  const byValue = (a: Player, b: Player) => ovr(b) - ovr(a) || b.contract.wage - a.contract.wage;
  const groups: [string, Player[]][] = [
    [`Ends this summer (June ${end})`, players.filter((p) => p.contract.expires <= end).sort(byValue)],
    [`Ends in June ${end + 1}`, players.filter((p) => p.contract.expires === end + 1).sort(byValue)],
  ];
  const later = players.filter((p) => p.contract.expires > end + 1).length;

  return (
    <div>
      <Tip id="contracts">Grouped by when each deal ends. Renew a player before his contract runs out, or he leaves for nothing.</Tip>
      <PageHead title="Contracts" facts={[
        ["Ending this summer", groups[0][1].length],
        ["Ending next summer", groups[1][1].length],
        ["Signed beyond that", later],
      ]} />
      {groups.map(([title, list], gi) => (
        <section key={title} className="mb-8">
          <h2 className="mb-2 text-2xl">{title}</h2>
          {list.length === 0 ? (
            <p className="text-muted">{gi === 0 ? "Nobody: every deal runs past this summer." : "Nobody."}</p>
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {list.map((p) => (
                <li key={p.id}>
                  <Link to={`/transfers/renew/${p.id}`} className="flex items-center gap-3 px-2 py-2.5 hover:bg-card-hover">
                    <RatingBlock value={ovr(p)} size="sm" />
                    <KitShirt player={p} club={club} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-lg font-bold leading-tight">{p.name}</span>
                      <span className="flex items-center gap-2 text-sm text-muted"><PosTag pos={p.positions[0]} />{age(world, p)} years</span>
                    </span>
                    <span className="hidden text-right sm:block">
                      <span className="num block text-lg font-semibold">{wage(p.contract.wage)}</span>
                      <span className="text-xs text-muted">now</span>
                    </span>
                    <span className={`num w-24 text-right text-sm font-semibold ${gi === 0 ? "text-warn" : "text-muted"}`}>June {p.contract.expires}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
