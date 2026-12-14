/**
 * One dropdown for every competition: the leagues grouped by country, then this season's cups, European
 * competitions and play-offs. Competitions that are not running this season (a Live save joins
 * the cups from the next season) are listed but cannot be picked.
 */
import { useNavigate } from "react-router-dom";
import { CUP_NAMES, type CompWorld } from "../../engine/competitions";
import { EUROPE_COMPS, SUPER_CUP } from "../../engine/europe";
import { playedLeagues } from "../../engine/world";
import { useWorld } from "../../game/GameContext";
import { COUNTRY_NAME } from "../lib/format";

export function CompetitionPicker({ value }: { value: string }) {
  const world = useWorld() as CompWorld;
  const navigate = useNavigate();
  const running = (world.competitions ?? []).filter((c) => c.season === world.meta.season);
  const leagues = playedLeagues(world);
  const countries = [...new Set(leagues.map((l) => l.country))].sort((a, b) => (COUNTRY_NAME[a] ?? a).localeCompare(COUNTRY_NAME[b] ?? b));
  // Cups and Europe the game plays, listed even when they have not started yet.
  const known = [
    ...countries.filter((c) => CUP_NAMES[c]).map((c) => ({ id: `${c.toLowerCase()}-cup`, name: CUP_NAMES[c].name })),
    ...EUROPE_COMPS.map((c) => ({ id: c.id, name: c.name })),
    { id: SUPER_CUP.id, name: SUPER_CUP.name },
  ];
  const waiting = known.filter((k) => !running.some((c) => c.id === k.id || c.name === k.name));

  return (
    <label className="inline-flex items-center gap-2 mb-4 text-sm">
      <span className="label">Competition</span>
      <select
        value={value}
        onChange={(e) => navigate(e.target.value)}
        className="rounded-md bg-raised border border-line-strong px-2 py-1.5 min-w-56"
      >
        {countries.map((c) => (
          <optgroup key={c} label={COUNTRY_NAME[c] ?? c}>
            {leagues.filter((l) => l.country === c).map((l) => (
              <option key={l.id} value={`/table/${l.id}`}>{l.name}</option>
            ))}
          </optgroup>
        ))}
        {running.length > 0 && (
          <optgroup label="Cups and Europe">
            {running.map((c) => (
              <option key={c.id} value={`/competitions/${c.id}`}>
                {c.name}{c.clubIds.includes(world.meta.userClubId) ? " •" : ""}
              </option>
            ))}
          </optgroup>
        )}
        {waiting.length > 0 && (
          <optgroup label="From next season">
            {waiting.map((k) => (
              <option key={k.id} value="" disabled>{k.name}</option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}
