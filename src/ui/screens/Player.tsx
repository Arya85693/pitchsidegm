/**
 * Player profile: a banner in his club's colours with his rating and shirt; every attribute
 * coloured by value in Football Manager's groups and his best positions on a small pitch; one band
 * of figures (value, contract, fitness); then tabs: contract and transfer, talking to him, and his
 * career (the season's numbers, past seasons and his progression). Academy prospects get a scouts' potential range instead.
 */
import { lastAgeFor } from "../../engine/academy";
import { potentialRange, RealTag } from "./Academy";
import { settlingNote } from "../../engine/settling";
import { fitLabel, fitReason, systemFit } from "../../engine/managers";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { formatDay } from "../../engine/calendar";
import { overallAt } from "../../engine/ratings";
import { ATTRIBUTE_KEYS, type Attributes, type Player, type Position } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import type { ReactNode } from "react";
import { ClubBadge, Empty, StatusTag } from "../components/bits";
import { TransferPanel } from "../components/TransferPanel";
import { TalkTile } from "../components/TalkTiles";
import { Slab, Tabs, Tile, useTab } from "../components/kit";
import { AttrNum, attrColour } from "../components/SquadKit";
import { KitShirt } from "../components/KitShirt";
import { Flag } from "../components/Flag";
import { money, POSITION_NAME, wage } from "../lib/format";
import { themeVars } from "../lib/theme";
import { age, ovr, seasonTotals } from "../lib/select";

const LABELS: Record<keyof Attributes, string> = {
  pace: "Pace", finishing: "Finishing", longShots: "Long shots", passing: "Passing", vision: "Vision",
  crossing: "Crossing", dribbling: "Dribbling", tackling: "Tackling", positioning: "Positioning",
  aerial: "Aerial", strength: "Strength", stamina: "Stamina", goalkeeping: "Goalkeeping",
};

const FREE_CLUB = { colors: { primary: "#2B3138", secondary: "#8A949E" }, badgeUrl: null, abbrev: "FA", name: "Free agent" };

/** Attributes in Football Manager's groups. */
const ATTR_GROUPS: { label: string; keys: (keyof Attributes)[] }[] = [
  { label: "Attacking", keys: ["finishing", "longShots", "dribbling", "crossing"] },
  { label: "Playmaking", keys: ["passing", "vision"] },
  { label: "Defending", keys: ["tackling", "positioning", "aerial"] },
  { label: "Physical", keys: ["pace", "strength", "stamina"] },
];

/** Where each position sits on the mini pitch (x across, y from the opponents' goal down). */
const SPOT: Record<string, [number, number]> = {
  ST: [50, 13], LW: [16, 22], RW: [84, 22], AM: [50, 33], LM: [14, 48], RM: [86, 48], CM: [50, 50],
  DM: [50, 64], LB: [15, 76], RB: [85, 76], CB: [50, 80], GK: [50, 93],
};

type PlayerTab = "contract" | "talk" | "career";

/** One figure in a band: what it is above, the number, and a small note under it. */
function Fact({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="num text-2xl font-bold leading-tight">{children}</dd>
      {sub && <dd className="text-xs text-muted">{sub}</dd>}
    </div>
  );
}

export function PlayerScreen() {
  const world = useWorld();
  const { run } = useGame();
  const { playerId } = useParams();
  const [tab, setTab] = useTab<PlayerTab>(["contract", "talk", "career"]);
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const prospect = !!playerId && !world.players[playerId] && !!world.prospects?.[playerId];
  const p = playerId ? world.players[playerId] ?? world.prospects?.[playerId] : undefined;
  if (!p) return <Empty>Player not found.</Empty>;
  const starred = world.shortlist?.includes(p.id);
  const club = p.clubId ? world.clubs[p.clubId] : null;
  const totals = seasonTotals(p, world.meta.season);
  const isGk = p.positions[0] === "GK";
  // Every attribute the game uses; a keeper's own one leads for keepers and comes last for the rest.
  const keeping = { label: "Goalkeeping", keys: ["goalkeeping"] as (keyof Attributes)[] };
  const groups = isGk ? [keeping, ...ATTR_GROUPS] : [...ATTR_GROUPS, keeping];
  const seasons = [...new Set(p.stats.map((s) => s.season))].sort().reverse();
  const leagueApps = p.stats.filter((s) => s.season === world.meta.season && s.clubId === p.clubId && s.competitionId === club?.leagueId).reduce((n, s) => n + s.apps, 0);
  const settling = settlingNote(p, world.meta.date, leagueApps);
  const injured = p.injury && p.injury.until > world.meta.date;
  const potential = prospect && club ? potentialRange(p, age(world, p), lastAgeFor(club)) : p.potential;
  const notes: { tone: "neg" | "warn" | "surface"; text: ReactNode }[] = [];
  if (injured) notes.push({ tone: "neg", text: <><span className="font-semibold">Injured: </span>{p.injury!.description}. Expected back {formatDay(p.injury!.until)}.</> });
  if (p.loanFrom && p.loan) notes.push({ tone: "surface", text: <>On loan from <Link to={`/club/${p.loanFrom}`} className="font-semibold hover:text-accent">{world.clubs[p.loanFrom].name}</Link> until {formatDay(p.loan.until)}</> });
  if (prospect) notes.push({ tone: "surface", text: <>Academy prospect{p.realYouth ? <RealTag /> : null}, not yet in the first team</> });
  if (settling) notes.push({ tone: "surface", text: settling });
  if (!p.retired && p.retirePlan?.retire && p.retirePlan.season === world.meta.season) notes.push({ tone: "warn", text: <span className="font-semibold">Retires at the end of the season</span> });
  if (p.retired) notes.push({ tone: "neg", text: <span className="font-semibold">{p.leftFor === "abroad" ? `Moved abroad in ${p.retired}` : `Retired in ${p.retired}`}</span> });

  const tabs = [
    { id: "contract", label: "Contract and transfer" },
    ...(club?.id === world.meta.userClubId && !p.loanFrom && !p.retired && !prospect ? [{ id: "talk", label: "Talk to him" }] : []),
    { id: "career", label: "Career" },
  ] as { id: PlayerTab; label: string }[];
  // A link to "#talk" (the dressing room) opens the talk.
  const shown: PlayerTab = !params.get("tab") && hash === "#talk" && tabs.some((t) => t.id === "talk") ? "talk" : tabs.some((t) => t.id === tab) ? tab : "contract";

  return (
    // The club's colours on the player's page, as on the club's own.
    <div style={club ? themeVars(club.colors) : undefined}>
      <Slab club={club ?? FREE_CLUB} className="mb-5">
        <div className="grid gap-6 px-6 pb-9 pt-6 sm:px-8 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
          <div className="flex items-center gap-5">
            <div className="text-center leading-none">
              <p className="num text-8xl font-extrabold tracking-tight">{ovr(p)}</p>
              <p className="mt-1 text-sm font-semibold" style={{ color: "var(--slab-soft)" }}>Overall</p>
              <p className="num mt-3 text-3xl font-extrabold">{potential}</p>
              <p className="text-sm font-semibold" style={{ color: "var(--slab-soft)" }}>{prospect ? "Potential range" : "Potential"}</p>
            </div>
            <KitShirt player={p} club={club} size={128} className="drop-shadow-lg" />
          </div>
          <div className="min-w-0">
            <p className="flex flex-wrap gap-1.5">
              {p.positions.map((x) => <span key={x} className="num rounded-sm bg-black/25 px-2 py-0.5 text-sm font-bold">{x}</span>)}
              {p.captain && <span className="rounded-sm bg-black/25 px-2 py-0.5 text-sm font-bold">Captain</span>}
              {p.academy && !prospect && <span className="rounded-sm bg-black/25 px-2 py-0.5 text-sm font-bold">Academy graduate</span>}
            </p>
            <h1 className="mt-2 break-words text-5xl uppercase leading-[0.9] sm:text-6xl">{p.name}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-base">
              <Flag code={p.nationality} name={p.nationalityName} height={16} />
              <span>{p.nationalityName}</span>
              <span>{age(world, p)} years</span>
              {p.height ? <span>{p.height} cm</span> : null}
              {p.shirtNumber ? <span className="num">#{p.shirtNumber}</span> : null}
            </p>
            {club ? (
              <Link to={`/club/${club.id}`} className="mt-2 inline-flex items-center gap-2 font-display text-xl font-bold hover:underline">
                <ClubBadge club={club} size={26} />{club.name}
              </Link>
            ) : <p className="mt-2 font-display text-xl font-bold">Free agent</p>}
            {(p.loanFrom || p.transferStatus !== "none") && !p.retired && <p className="mt-2"><StatusTag player={p} withReason /></p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to={`/scout?like=${p.id}`} className="btn text-sm">Find similar</Link>
              {p.clubId !== world.meta.userClubId && !p.retired && !prospect && (
                <button className={`btn text-sm ${starred ? "btn-primary" : ""}`} onClick={() => run({ type: "toggleShortlist", playerId: p.id })}>
                  {starred ? "★ Shortlisted" : "☆ Shortlist"}
                </button>
              )}
            </div>
          </div>
        </div>
      </Slab>

      {notes.length > 0 && (
        <ul className="mb-5 space-y-1.5">
          {notes.map((n, i) => (
            <li key={i} className={`border-l-4 pl-3 text-sm ${n.tone === "neg" ? "border-neg" : n.tone === "warn" ? "border-warn" : "border-line-strong"}`}>{n.text}</li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <Tile className="lg:col-span-2">
          <h2 className="mb-3 text-2xl">Attributes</h2>
          <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-5">
            {groups.map((g) => (
              <div key={g.label}>
                <h3 className="mb-1 text-lg text-muted">{g.label}</h3>
                {g.keys.map((k) => (
                  <div key={k} className="attr-cell">
                    <span>{LABELS[k]}</span>
                    <AttrNum value={p.attrs[k]} className="text-2xl leading-none" />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">
            {p.realYouth
              ? "A real academy player. His ratings are estimated from his age, his academy and how highly the press rates him."
              : p.generated
              ? "Academy player created by the game."
              : "Starting attributes were calculated from this player's real per-90 statistics, not copied from any game."}
          </p>
        </Tile>

        <Tile>
          <h2 className="mb-3 text-2xl">Best positions</h2>
          <BestPositions player={p} />
        </Tile>
      </div>

      <dl className="fact-band mt-5 border-y border-line">
        {prospect ? (
          <Fact label="Contract">Academy</Fact>
        ) : p.retired ? (
          <Fact label="Career">Over</Fact>
        ) : (
          <>
            <Fact label="Market value">{money(p.value)}</Fact>
            <Fact label="Wage">{wage(p.contract.wage)}</Fact>
            <Fact label="Contract ends">June {p.contract.expires}</Fact>
            <Fact label="At the club since">{p.joined.slice(0, 4)}</Fact>
          </>
        )}
        <Fact label="Condition"><span style={{ color: attrColour(p.condition) }}>{p.condition}%</span></Fact>
        <Fact label="Morale"><span style={{ color: attrColour(p.morale) }}>{Math.round(p.morale)}</span></Fact>
        {p.sharpness !== undefined && <Fact label="Match sharpness"><span className="text-warn">{Math.floor(p.sharpness)}%</span></Fact>}
        {p.away && p.away.until > world.meta.date && <Fact label={p.away.holiday ? "On holiday until" : `With ${world.intl?.nations[p.away.nation]?.name ?? p.away.nation} until`}><span className="text-warn">{formatDay(p.away.until)}</span></Fact>}
        {p.intl && <Fact label="Caps, goals"><Link to="/international" className="hover:underline">{p.intl.caps}, {p.intl.goals}</Link></Fact>}
      </dl>

      <div className="mt-4 space-y-1.5 text-sm">
        {world.managers && p.clubId && (
          <p>
            <span className="text-muted">{p.clubId === world.meta.userClubId ? "Fit with your tactics" : "Fit at his club"}:</span>{" "}
            <span className="font-semibold">{fitLabel(systemFit(world, p))}</span>
            <span className="text-muted">. {fitReason(world, p)}</span>
          </p>
        )}
        {world.managers && p.clubId !== world.meta.userClubId && (
          <p title="The scout's estimate; how he gets on with you only shows once he plays">
            <span className="text-muted">Fit with your tactics:</span> <span className="font-semibold">{fitLabel(systemFit(world, p, world.meta.userClubId, false))}</span>
          </p>
        )}
        <p>
          <span className="text-muted">Scout:</span> {scoutNote(p)}{" "}
          {personalityTags(p).map((t) => <span key={t} className="ml-1 rounded-sm bg-raised px-1.5 py-0.5 text-xs font-semibold">{t}</span>)}
        </p>
        {p.intl?.honours?.length ? <p><span className="text-muted">With his country:</span> won {p.intl.honours.join(", ")}</p> : null}
      </div>

      <div className="mt-6">
        <Tabs label="Player" tabs={tabs} value={shown} onChange={setTab} />
        <div className="pt-6" role="tabpanel">
          {shown === "contract" && (
            prospect ? <p className="text-muted">No professional contract yet: promote him from the Academy screen.</p>
            : p.retired ? <p className="text-muted">No longer playing in the five leagues this game covers.</p>
            : <div className="rule-list max-w-4xl"><TransferPanel player={p} /></div>
          )}
          {shown === "talk" && <TalkTile player={p} />}
          {shown === "career" && (
            <>
              <section>
                <div className="mb-2 flex items-baseline justify-between gap-3">
                  <h2 className="text-xl">Season {world.meta.season}</h2>
                  {prospect && <span className="text-sm text-muted">Youth matches aren't simulated</span>}
                </div>
                <dl className="fact-band border-y border-line">
                  <Fact label="Appearances" sub={`${totals.starts} starts, ${totals.minutes} min`}>{totals.apps}</Fact>
                  {isGk ? (
                    <>
                      <Fact label="Clean sheets">{totals.cleanSheets}</Fact>
                      <Fact label="Saves">{totals.saves}</Fact>
                    </>
                  ) : (
                    <>
                      <Fact label="Goals" sub={`xG ${totals.xg}`}>{totals.goals}</Fact>
                      <Fact label="Assists" sub={`${totals.keyPasses} key passes`}>{totals.assists}</Fact>
                      <Fact label="Shots" sub={`${totals.shotsOnTarget} on target`}>{totals.shots}</Fact>
                      <Fact label="Tackles + int.">{totals.tackles + totals.interceptions}</Fact>
                    </>
                  )}
                  <Fact label="Average rating" sub={<span className="inline-flex items-center gap-2"><span className="inline-block h-3 w-2 rounded-[1px] bg-warn" />{totals.yellow}<span className="inline-block h-3 w-2 rounded-[1px] bg-neg" />{totals.red}</span>}>
                    {totals.apps ? totals.avgRating.toFixed(2) : "–"}
                  </Fact>
                </dl>
              </section>
              {seasons.length > 1 && (
                <section className="mt-8">
                  <h2 className="mb-2 text-xl">Past seasons</h2>
                  <ul className="rule-list max-w-xl">
                    {seasons.map((ss) => {
                      const t = seasonTotals(p, ss);
                      return (
                        <li key={ss} className="flex items-baseline gap-6 py-2 text-sm">
                          <span className="num w-20 font-bold text-muted">{ss}</span>
                          <span><span className="num text-lg font-bold">{t.apps}</span> <span className="text-muted">apps</span></span>
                          <span><span className="num text-lg font-bold">{t.goals}</span> <span className="text-muted">goals</span></span>
                          <span><span className="num text-lg font-bold">{t.assists}</span> <span className="text-muted">assists</span></span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {((p.history && p.history.length > 0) || prospect) && <Progression player={p} current={ovr(p)} season={world.meta.season} hidePotential={prospect} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** His rating at every position, on a small pitch: the six best coloured by how good. */
function BestPositions({ player: p }: { player: Player }) {
  const best = bestPositions(p);
  return (
    <div className="mini-pitch mx-auto max-w-[210px]" role="list" aria-label="Best positions">
      {best.map(({ pos, r }) => (
        <span key={pos} role="listitem" className="mini-pitch-spot" style={{ left: `${SPOT[pos][0]}%`, top: `${SPOT[pos][1]}%`, background: attrColour(r) }} title={`${POSITION_NAME[pos as Position]}: ${r}`}>
          <span className="text-center">
            <span className="block text-lg">{r}</span>
            <small className="block">{pos}</small>
          </span>
        </span>
      ))}
    </div>
  );
}

/** Overall and potential at the end of every season played in this save, plus today. */
function Progression({ player, current, season, hidePotential = false }: { player: Player; current: number; season: string; hidePotential?: boolean }) {
  const world = useWorld();
  const rows = [...(player.history ?? []), ...(player.retired ? [] : [{ season, clubId: player.clubId, overall: current, potential: player.potential, value: player.value }])];
  const w = 560;
  const h = 120;
  const lo = Math.min(...rows.map((r) => r.overall)) - 3;
  const hi = Math.max(...rows.map((r) => (hidePotential ? r.overall + 6 : r.potential))) + 3;
  const x = (i: number) => (rows.length === 1 ? w / 2 : 24 + (i * (w - 48)) / (rows.length - 1));
  const y = (v: number) => h - 16 - ((v - lo) / Math.max(1, hi - lo)) * (h - 32);
  const line = (key: "overall" | "potential") => rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(" ");
  return (
    <section className="mt-8">
      <h2 className="mb-3 text-xl">Career progression</h2>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Overall and potential by season">
          {!hidePotential && <path d={line("potential")} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={2} strokeDasharray="4 4" />}
          <path d={line("overall")} fill="none" stroke="var(--color-accent)" strokeWidth={2.5} />
          {rows.map((r, i) => (
            <g key={r.season}>
              <circle cx={x(i)} cy={y(r.overall)} r={3.5} fill="var(--color-accent)" />
              <text x={x(i)} y={y(r.overall) - 8} textAnchor="middle" className="num" fontSize={11} fill="currentColor">{r.overall}</text>
            </g>
          ))}
        </svg>
        <ul className="rule-list">
          {[...rows].reverse().map((r) => (
            <li key={r.season} className="flex items-baseline gap-4 py-2 text-sm">
              <span className="num w-28 font-bold text-muted">{r.season}{r.season === season && !player.retired ? " (now)" : ""}</span>
              <span className="min-w-0 flex-1 truncate">{r.clubId ? world.clubs[r.clubId]?.shortName ?? "–" : "Free agent"}</span>
              <AttrNum value={r.overall} className="text-xl leading-none" />
              {!hidePotential && <span className="num w-14 text-muted">pot {r.potential}</span>}
              {!hidePotential && <span className="num w-16 text-right">{money(r.value)}</span>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** What the coaching staff can tell about a player's character, without exact numbers. */
function personalityTags(p: Player): string[] {
  const { loyalty, ambition, professionalism } = p.personality;
  const tags: string[] = [];
  if (professionalism >= 16) tags.push("Model professional");
  else if (professionalism <= 5) tags.push("Lax in training");
  if (loyalty >= 16) tags.push("Fiercely loyal");
  else if (loyalty <= 5) tags.push("Mercenary streak");
  if (ambition >= 16) tags.push("Hungry for trophies");
  else if (ambition <= 5) tags.push("Content where they are");
  if (!tags.length) tags.push("Steady character");
  return tags;
}

function bestPositions(p: Player) {
  const all = ["GK", "CB", "RB", "LB", "DM", "CM", "AM", "RM", "LM", "RW", "LW", "ST"] as const;
  return all
    .map((pos) => ({ pos, r: overallAt(p.attrs, pos) }))
    .sort((a, b) => b.r - a.r)
    .slice(0, 6);
}

/** A short plain-English summary from the player's top and bottom attributes. */
function scoutNote(p: Player): string {
  const keys = ATTRIBUTE_KEYS.filter((k) => k !== "goalkeeping" || p.positions[0] === "GK");
  const sorted = [...keys].sort((a, b) => p.attrs[b] - p.attrs[a]);
  const top = sorted.slice(0, 2).map((k) => LABELS[k].toLowerCase());
  const weak = sorted[sorted.length - 1];
  const growth = p.potential - ovr(p);
  const parts = [`Stands out for ${top[0]} and ${top[1]}.`];
  if (p.attrs[weak] < 55) parts.push(`${LABELS[weak]} is a weakness.`);
  if (growth >= 8) parts.push("Plenty of room to grow.");
  else if (growth <= 1) parts.push("At or near their peak.");
  return parts.join(" ");
}
