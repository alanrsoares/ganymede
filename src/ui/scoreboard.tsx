// The top edge: what the pilot is here to do in the middle, and what it is worth
// on the right. An autobattle has no pilot score, so its sides share the middle.
import { HudMeter, HudPanel } from "@ganymede/ui/components/hud";
import { memo } from "react";
import { useCountUp } from "./countUp";
import type { BossHudState, ObjectiveHud, RunHud, TeamHud } from "./hudState";
import { type Signal, useSignal } from "./signal";

const ChainBadge = ({ run }: { run: RunHud }) =>
  run.chain < 2 ? null : (
    <div className="mt-1 flex items-center justify-end gap-2">
      <span className="text-2xs text-frost tabular-nums">
        Chain {run.chain}
      </span>
      {/* A new multiplier is a new badge, so it lands with its pop again. */}
      {run.mult > 1 && (
        <span
          key={run.mult}
          className={`chain-badge chain-${run.mult} text-lg leading-none font-bold tabular-nums`}
        >
          ×{run.mult}
        </span>
      )}
      <span className="absolute inset-x-3 bottom-1 h-0.5 overflow-hidden rounded-full bg-white/10">
        <span
          className="block h-full origin-right bg-gold"
          style={{ transform: `scaleX(${run.chainLeft / 100})` }}
        />
      </span>
    </div>
  );

const Score = ({ run }: { run: RunHud }) => {
  const shown = useCountUp(run.score);
  const leads = run.best > 0 && run.score > run.best;
  return (
    <HudPanel className="hud-score pointer-events-none px-3 pt-1.5 pb-2.5 text-right">
      <p className="text-2xl leading-tight font-bold text-gold-ink tabular-nums">
        {shown.toLocaleString()}
      </p>
      {run.best > 0 && (
        <p
          className={`text-2xs tabular-nums ${leads ? "font-bold text-gold" : "text-frost"}`}
        >
          {leads ? "New best" : `Best ${run.best.toLocaleString()}`}
        </p>
      )}
      <ChainBadge run={run} />
    </HudPanel>
  );
};

export const RunScore = memo(function RunScore({
  run: source,
}: {
  run: Signal<RunHud | null>;
}) {
  const run = useSignal(source);
  // It goes between two stages, so the counter opens on the score so far.
  return run && <Score run={run} />;
});

const TeamChips = ({ teams }: { teams: readonly TeamHud[] }) => {
  const top = Math.max(1, ...teams.map((t) => t.score));
  return (
    <ul className="flex gap-1.5">
      {teams.map((t) => (
        <li
          key={t.name}
          aria-label={`${t.name}: ${t.ships} ships, ${t.score} points`}
          className={`relative flex items-center gap-x-2 overflow-hidden rounded px-2 py-1 whitespace-nowrap max-[900px]:flex-col ${t.ships === 0 ? "opacity-45" : ""}`}
          style={{ color: t.color }}
        >
          <span
            className="absolute inset-0 origin-left bg-current opacity-15"
            style={{ transform: `scaleX(${t.score / top})` }}
          />
          <span className="relative text-sm leading-tight font-bold tabular-nums">
            {t.score.toLocaleString()}
          </span>
          <span className="relative text-2xs tabular-nums opacity-80">
            {t.ships === 0
              ? "out"
              : `${t.ships} ${t.ships === 1 ? "ship" : "ships"}`}
          </span>
        </li>
      ))}
    </ul>
  );
};

const Progress = ({ value }: { value: number }) => (
  <HudMeter aria-label="Stage progress" value={value} className="mt-1.5 h-1">
    <div
      className="h-full origin-left bg-signal transition-transform duration-300"
      style={{ transform: `scaleX(${value / 100})` }}
    />
  </HudMeter>
);

export const Objective = memo(function Objective({
  objective,
  teams: teamSource,
}: {
  objective: Signal<ObjectiveHud | null>;
  teams: Signal<readonly TeamHud[] | null>;
}) {
  const o = useSignal(objective);
  const teams = useSignal(teamSource);
  if (!o) return null;
  return (
    <HudPanel className="hud-objective pointer-events-none px-3 py-1.5 text-center">
      {teams && <TeamChips teams={teams} />}
      {/* A radio order is too long to sit beside the title on a phone. */}
      <p className="flex flex-wrap items-baseline justify-center gap-x-2.5 whitespace-nowrap">
        {o.title && (
          <span className="truncate text-sm font-bold text-mint">
            {o.title}
          </span>
        )}
        {o.note && (
          <span className="text-xs text-balance whitespace-normal text-frost tabular-nums">
            {o.note}
          </span>
        )}
      </p>
      {/* A new stage is a new bar, so the last one does not run back. */}
      {o.progress !== null && <Progress key={o.title} value={o.progress} />}
    </HudPanel>
  );
});

const BossMeter = ({ b }: { b: BossHudState }) => {
  const share = Math.max(0, Math.min(1, b.hp / Math.max(1, b.maxHp)));
  return (
    <HudMeter
      aria-label={`${b.name} hull`}
      value={Math.round(share * 100)}
      className="h-2.5"
    >
      <div
        className={`h-full origin-left transition-transform duration-75 ${
          b.moulting
            ? "bg-frost/70"
            : "bg-linear-to-r from-[#ff4d5a] via-[#ff8c42] to-[#ffd166]"
        }`}
        style={{ transform: `scaleX(${share})` }}
      />
      {b.marks.map((m) => (
        <div
          key={m}
          className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-black"
          style={{ left: `${m * 100}%` }}
        />
      ))}
    </HudMeter>
  );
};

export const BossBar = memo(function BossBar({
  bossHud,
}: {
  bossHud: Signal<BossHudState | null>;
}) {
  const b = useSignal(bossHud);
  if (!b) return null;
  return (
    <HudPanel
      $accent="amber"
      className="hud-boss pointer-events-none px-3 py-2"
    >
      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm font-bold text-gold">
        <span>
          {b.name}
          {b.form && (
            <span className="ml-2 text-xs font-normal text-frost">
              {b.moulting ? "Changing" : b.form}
            </span>
          )}
        </span>
        <span className="text-xs text-frost tabular-nums">
          {b.phase + 1}/{b.phases}
        </span>
      </div>
      <BossMeter b={b} />
      {b.omen && (
        <p className="mt-1.5 text-center text-xs text-mint">{b.omen}</p>
      )}
    </HudPanel>
  );
});
