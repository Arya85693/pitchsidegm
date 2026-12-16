/**
 * Training: the intensity, the three levels to pick from, and each player's individual work (an
 * attribute focus and a new position to learn) as one row per player, by position.
 * The engine side is training.ts.
 */
import { formatDate } from "../../engine/calendar";
import { POSITION_NAME } from "../lib/format";
import {
  FOCUS, INTENSITY_LABEL, TRAINING_TUNING, learnDays, learnEta, learnProgress, learnable,
  type TrainingFocus, type TrainingIntensity, type TrainingPlan,
} from "../../engine/training";
import type { Player, Position } from "../../engine/types";
import { useGame, useWorld } from "../../game/GameContext";
import { byGroup, GroupHeading, PageHead, PlayerLine } from "../components/SquadKit";
import { age, ovr, squad, userClub } from "../lib/select";
import { Tip } from "../components/Tip";

const INTENSITY_TEXT: Record<TrainingIntensity, string> = {
  light: "Fewer knocks in training and fresher legs on matchday. Young players come on a bit slower; older ones age more gently.",
  normal: "The usual week.",
  hard: "Young players who take it seriously come on faster. More training injuries, slower recovery between games, and the over-30s feel it.",
};

const pct = (x: number) => Math.round(x * 100);

export function TrainingScreen() {
  const world = useWorld();
  const { run, busy } = useGame();
  const club = userClub(world);
  const intensity = world.training?.intensity ?? "normal";
  const plans = world.training?.plans ?? {};
  const players = squad(world, club.id);
  const focused = players.filter((p) => (plans[p.id]?.focus ?? "balanced") !== "balanced").length;
  const learning = players.filter((p) => plans[p.id]?.learn).length;
  const id = world.notice?.playerId;
  const notice = world.notice && id && players.some((p) => p.id === id) && !world.notice.ok ? world.notice : null;
  const t = TRAINING_TUNING;

  const setPlan = (p: Player, plan: TrainingPlan, change: Partial<{ focus: TrainingFocus; learn: Position | null }>) =>
    run({ type: "trainingPlan", playerId: p.id, focus: change.focus ?? plan.focus, learn: change.learn !== undefined ? change.learn : plan.learn ?? null });

  const effects: [string, string][] = intensity === "normal" ? [] : [
    ["Training injuries", `${pct(t.injury[intensity]) - 100 > 0 ? "+" : ""}${pct(t.injury[intensity]) - 100}%`],
    ["Recovery", `${pct(t.recovery[intensity]) - 100 > 0 ? "+" : ""}${pct(t.recovery[intensity]) - 100}%`],
    ["Growth, 23 and under", intensity === "hard" ? `up to +${pct(t.hardGrowth)}%` : `${pct(t.lightGrowth) - 100}%`],
    ["Decline, 30 and over", intensity === "hard" ? `+${pct(t.hardDecline) - 100}%` : `${pct(t.lightDecline) - 100}%`],
  ];

  return (
    <div>
      <Tip id="training">Intensity is for the whole squad; focus and new positions are set player by player. Most of the change shows over the summer.</Tip>
      <PageHead title="Training" facts={[
        ["Intensity", INTENSITY_LABEL[intensity]],
        ["With a focus", `${focused} of ${players.length}`],
        ["Learning a position", learning],
      ]} />

      <section>
        <h2 className="mb-3 text-2xl">How hard they work</h2>
        <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="Training intensity">
          {(["light", "normal", "hard"] as const).map((level) => {
            const on = intensity === level;
            return (
              <button key={level} role="radio" aria-checked={on} disabled={busy}
                onClick={() => run({ type: "trainingIntensity", intensity: level })}
                className={`tile text-left transition-colors ${on ? "tile-cut" : "hover:bg-card-hover"}`}
                style={on ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : { background: "var(--color-card)" }}>
                <span className="block font-display text-3xl font-bold uppercase leading-none">{INTENSITY_LABEL[level]}</span>
                <span className={`mt-2 block text-sm ${on ? "" : "text-muted"}`}>{INTENSITY_TEXT[level]}</span>
              </button>
            );
          })}
        </div>
        {effects.length > 0 && (
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {effects.map(([label, v]) => <span key={label}><span className="text-muted">{label}</span> <span className="num font-bold">{v}</span></span>)}
          </p>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-2xl">Each player's work</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          A focus decides where his growth goes, not how much. A new position takes about {t.learnDays} days within the same line, longer across lines.
        </p>
        {notice && <p className="mt-3 border-l-4 border-neg pl-3 font-semibold text-neg">{notice.text}</p>}
        {byGroup(players).map((g) => (
          <div key={g.id} className="mt-5">
            <GroupHeading label={g.label} colour={g.colour} count={g.players.length} />
            <ul className="rule-list">
              {g.players.map((p) => {
                const plan: TrainingPlan = plans[p.id] ?? { focus: "balanced" };
                const gk = p.positions[0] === "GK";
                const options = learnable(p);
                const injured = !!p.injury && p.injury.until > world.meta.date;
                const eta = learnEta(world, p, plan);
                const done = learnProgress(world, p, plan);
                return (
                  <PlayerLine key={p.id} player={p} rating={ovr(p)} sub={
                    plan.learn && eta
                      ? <>Learning {plan.learn}: <span className="num">{pct(done)}%</span>, {injured ? "paused while injured" : `around ${formatDate(eta)}`}</>
                      : `${age(world, p)} years`
                  }>
                    <label className="w-40">
                      <span className="sr-only">Focus for {p.name}</span>
                      <select aria-label={`Focus for ${p.name}`} disabled={busy} value={plan.focus} className="field"
                        onChange={(e) => setPlan(p, plan, { focus: e.target.value as TrainingFocus })}>
                        {(Object.keys(FOCUS) as TrainingFocus[]).filter((f) => f !== "goalkeeping" || gk).map((f) => (
                          <option key={f} value={f}>{FOCUS[f].label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="w-56">
                      <span className="sr-only">New position for {p.name}</span>
                      {gk ? <span className="field text-dim">No new position</span> : (
                        <select aria-label={`New position for ${p.name}`} disabled={busy} value={plan.learn ?? ""} className="field"
                          onChange={(e) => setPlan(p, plan, { learn: (e.target.value || null) as Position | null })}>
                          <option value="">No new position</option>
                          {options.map((pos) => (
                            <option key={pos} value={pos}>Learn {pos}, {POSITION_NAME[pos]} ({learnDays(world, p, pos)} days)</option>
                          ))}
                        </select>
                      )}
                    </label>
                  </PlayerLine>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}
