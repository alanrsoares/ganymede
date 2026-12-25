// Declarative chrome (HUD, control panel, scoreboard) built with React,
// styled with Tailwind utilities. The canvas + render loop stay imperative in
// main.ts; this module only owns the reactive DOM around them. HUD lines are
// Signals the loop writes each frame — each memoized leaf subscribes to
// exactly the field(s) it renders, so a per-frame `score.val =` re-renders
// only that leaf (matching the granularity of the original VanJS bound
// nodes, ported 1:1 from ui.ts).

import { HudButton, HudPanel, HudWell } from "@ganymede/ui/components/hud";
import {
  type CSSProperties,
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { hullSilhouettePath } from "~/hull/silhouette";
import { BTN } from "~/runtime/gamepad";
import { createStatusVisibility } from "~/ui/hud";
import {
  type GuideRow,
  HelpRow,
  inputMode,
  padGuide,
  usePrompt,
} from "~/ui/padPrompts";
import { type Signal, signal, useSignal } from "~/ui/signal";
import type { LightCycle } from "~/world";
import { carriesMissiles } from "~/world/tuning";
import { rgbCss } from "./shipStats";

// Sonic-Wings-style life stock: a row of little hull-silhouette icons in the
// pilot's colour, one per remaining life, with a "×N" overflow past MAX.
const MAX_LIFE_ICONS = 6;
// Fallback silhouette (a delta) when there's no pilot to read a hull from.
const FALLBACK_HULL = "M12 2 L21 21 L12 16.5 L3 21 Z";

const ShipIcon = ({ color, hull }: { color: string; hull: string }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
    <path
      d={hull}
      fill={color}
      style={{ filter: `drop-shadow(0 0 2px ${color})` }}
    />
  </svg>
);

const LivesStrip = memo(function LivesStrip({
  lives,
  ship,
  compact = false,
}: {
  lives: Signal<number | null>;
  ship: Signal<LightCycle | null>;
  compact?: boolean;
}) {
  const livesVal = useSignal(lives);
  const shipVal = useSignal(ship);
  const n = livesVal ?? 0;
  const color = shipVal ? rgbCss(shipVal.color) : "#3fd8ff";
  const hull = shipVal ? hullSilhouettePath(shipVal.archetype) : FALLBACK_HULL;
  return (
    <div
      className={`${compact ? "" : "mt-1.5 "}items-center gap-1 ${livesVal == null || n <= 0 ? "hidden" : "flex"}`}
    >
      <div className="flex items-center gap-1">
        {Array.from({ length: Math.min(n, MAX_LIFE_ICONS) }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length lives strip, icon position is the identity
          <ShipIcon key={i} color={color} hull={hull} />
        ))}
        {n > MAX_LIFE_ICONS ? (
          <span
            className="ml-0.5 text-[11px] font-semibold tabular-nums"
            style={{ color }}
          >
            ×{n}
          </span>
        ) : null}
      </div>
    </div>
  );
});

export interface UiConfig {
  /** Teams for the scoreboard: display name + CSS color. */
  teams: readonly { name: string; css: string }[];
  onTempo: (v: number) => void; // sim generations per second
  onReinforce: (v: number) => void; // reinforcement spawn rate
}

export interface BossHudState {
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase: number;
  readonly phases: number;
  /** Name of the body it wears, if its forms are named. */
  readonly form?: string;
  /** Shares of the bar at which it changes body. */
  readonly marks: readonly number[];
  /** Changing now, and past harm until it is done. */
  readonly moulting: boolean;
  /** What the change reveals, shown while it changes. */
  readonly omen?: string;
}

export interface ScrollHudState {
  readonly breakCharge: number;
  readonly chain: number;
  readonly mult: number;
}

/** Reactive handles the render loop writes into. */
export interface Ui {
  status: Signal<string>;
  statusOn: Signal<boolean>;
  score: Signal<Readonly<Record<string, number>>>;
  counts: Signal<Readonly<Record<string, number>>>; // living ships per team
  hpOn: Signal<boolean>;
  // Player control model (#29): true flies the direct/positional stick, false
  // Ganymede's inertial thrust. A HUD toggle rather than a config choice — the
  // question is which one *feels* right, and that needs an A/B mid-flight.
  directOn: Signal<boolean>;
  banner: Signal<string>; // center win/draw banner ("" = hidden)
  activeTeamCount: Signal<number>; // scoreboard shows only the first N teams
  hudTitle: Signal<string>; // HUD heading — "Autobattle" / "Arcade"
  arcadeLives: Signal<number | null>; // life stock strip (null = not arcade)
  bossHud: Signal<BossHudState | null>; // stage boss HP bar (null = no boss)
  scrollHud: Signal<ScrollHudState | null>; // Break gauge + Chain badge (scroll)
  showError: (message: string) => void;
  controlledShip: Signal<LightCycle | null>;
  // Hide/show the persistent chrome (HUD, scoreboard, controls) — used to keep
  // the welcome splash clean. Errors stay visible regardless.
  setChromeHidden: (hidden: boolean) => void;
  // Hide the sim-tuning knobs (tempo/reinforce). In arcade these are fixed by
  // the wave phase, so the player doesn't get to tune them.
  setSimKnobsHidden: (hidden: boolean) => void;
  // Hide the team scoreboard. A scroll stage is one pilot against a script —
  // its "teams" are only there because every ship needs a colour — so ranking
  // them is chrome that says nothing.
  setScoreHidden: (hidden: boolean) => void;
}

const HUD_LIVE = "text-[11px] tabular-nums text-[#a9e8d6]";
const CYAN = "#3fd8ff"; // --color-signal, for the alpha suffixes below

interface KnobRange {
  min: number;
  max: number;
  step: number;
  value: number;
}

const HudTitle = memo(function HudTitle({ title }: { title: Signal<string> }) {
  const val = useSignal(title);
  return (
    <div className="flex items-center gap-2">
      <span
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-signal shadow-[0_0_8px_#3fd8ff]"
        aria-hidden="true"
      />
      <h1 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-mint">
        {val}
      </h1>
    </div>
  );
});

const HudStatus = memo(function HudStatus({
  status,
}: {
  status: Signal<string>;
}) {
  const val = useSignal(status);
  return (
    <HudWell className="mt-1.5 px-2 py-1">
      <p className={HUD_LIVE}>{val}</p>
    </HudWell>
  );
});

export const Hud = ({
  title,
  status,
  statusOn,
  arcadeLives,
  controlledShip,
}: {
  title: Signal<string>;
  status: Signal<string>;
  statusOn: Signal<boolean>;
  arcadeLives: Signal<number | null>;
  controlledShip: Signal<LightCycle | null>;
}) => {
  const shown = useSignal(statusOn);
  const lives = useSignal(arcadeLives);
  const hasLives = lives != null && lives > 0;
  if (!shown && !hasLives) return null;
  if (!shown) {
    return (
      <HudPanel className="hud-status pointer-events-none absolute right-4 top-3 px-2.5 py-1.5 [text-shadow:0_0_8px_#04070a]">
        <LivesStrip lives={arcadeLives} ship={controlledShip} compact />
      </HudPanel>
    );
  }
  return (
    <HudPanel className="hud-status pointer-events-none absolute right-4 top-3 max-w-[430px] px-3 py-2 text-left [text-shadow:0_0_8px_#04070a]">
      <div className="flex items-center justify-between gap-2">
        <HudTitle title={title} />
        <HudButton
          aria-label="Hide status readout"
          title="Hide status readout"
          className="pointer-events-auto px-1.5 py-0.5 text-[10px] leading-none"
          onClick={() => {
            statusOn.val = false;
          }}
        >
          ×
        </HudButton>
      </div>
      <HudStatus status={status} />
      <LivesStrip lives={arcadeLives} ship={controlledShip} />
    </HudPanel>
  );
};

/** Room for the reference panels to start open without covering the field. */
const roomy = (): boolean =>
  !window.matchMedia("(max-width: 900px), (max-height: 560px)").matches;

const GRID = "grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-1.5";

// A labelled range with a live value readout. `shown` is purely local render
// state (the readout text) — never written from outside, so it stays a plain
// useState instead of a Signal.
const Knob = ({
  id,
  text,
  attrs,
  on,
  format,
  accent,
}: {
  id: string;
  text: string;
  attrs: KnobRange;
  on: (v: number) => void;
  format: (v: number) => string;
  accent: string;
}) => {
  const [shown, setShown] = useState(() => format(attrs.value));
  return (
    <>
      <label
        htmlFor={id}
        className="justify-self-end tracking-[0.04em] opacity-[0.85]"
      >
        {text}
      </label>
      <input
        id={id}
        type="range"
        min={attrs.min}
        max={attrs.max}
        step={attrs.step}
        defaultValue={attrs.value}
        aria-valuetext={shown}
        className="w-[128px] cursor-pointer rounded-full outline-none [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-deep"
        style={
          {
            accentColor: accent,
            "--tw-ring-color": accent,
          } as CSSProperties
        }
        onInput={(e) => {
          const v = Number((e.target as HTMLInputElement).value);
          setShown(format(v));
          on(v);
        }}
      />
      <span className="min-w-[56px] rounded border border-signal/15 bg-black/55 px-1.5 py-0.5 text-right text-[10px] tabular-nums text-signal shadow-[inset_0_1px_4px_rgba(0,0,0,0.7)]">
        {shown}
      </span>
    </>
  );
};

// A labelled on/off switch sharing the knob grid (label | switch | status).
// Reads exactly one field (`state`), so a hpOn.val flip re-renders only this
// leaf.
const Toggle = memo(function Toggle({
  id,
  text,
  state,
  accent,
}: {
  id: string;
  text: string;
  state: Signal<boolean>;
  accent: string;
}) {
  const val = useSignal(state);
  return (
    <>
      <label
        htmlFor={id}
        className="justify-self-end tracking-[0.04em] opacity-[0.85]"
      >
        {text}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={val}
        className={`flex w-[128px] cursor-pointer items-center justify-center gap-1.5 rounded border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] [touch-action:manipulation] transition-[background,border-color,color,box-shadow,transform] active:translate-y-px ${
          val
            ? "border-signal/65 bg-[radial-gradient(circle_at_50%_40%,rgba(63,216,255,0.28),rgba(8,26,36,0.92))] text-mint shadow-[0_0_12px_rgba(63,216,255,0.2),inset_0_1px_0_rgba(200,248,255,0.25)]"
            : "border-signal/20 bg-gradient-to-b from-[#132530]/85 to-[#08131a]/95 text-frost/70 shadow-[0_2px_4px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)]"
        }`}
        onClick={() => {
          state.val = !state.val;
        }}
      >
        <span
          className="inline-block h-1.5 w-1.5 rounded-full transition-[background,box-shadow]"
          style={
            val
              ? { background: accent, boxShadow: `0 0 7px ${accent}` }
              : { background: "rgba(143, 230, 255, 0.22)" }
          }
          aria-hidden="true"
        />
        <span>{val ? "shown" : "hidden"}</span>
      </button>
      <span className="min-w-[56px] rounded border border-signal/15 bg-black/55 px-1.5 py-0.5 text-right text-[10px] uppercase tabular-nums text-frost/75 shadow-[inset_0_1px_4px_rgba(0,0,0,0.7)]">
        {val ? "on" : "off"}
      </span>
    </>
  );
});

// Score-gain feedback: a "+N" that pops on a team's row when it scores. The
// sim hands us a fresh score object each tick, so this effect fires per tick
// (not per frame); each bump self-clears after the pop animation. Mirrors the
// van.derive original 1:1, just subscribing to the score Signal instead of
// being tracked automatically.
type ScoreBump = Signal<Readonly<Record<string, number>>>;

// Clear one team's bump after the scorePop animation window (van's setTimeout 1:1).
const scheduleBumpClear = (bump: ScoreBump, name: string) => {
  setTimeout(() => {
    const b = { ...bump.val };
    delete b[name];
    bump.val = b;
  }, 1000);
};

// One score-notification pass: diff vs previous, stamp positive deltas, schedule clears.
const applyScoreBump = (
  score: ScoreBump,
  teams: readonly { name: string }[],
  prevScore: Record<string, number>,
  bump: ScoreBump,
): Record<string, number> => {
  const s = score.val;
  const next = { ...bump.val };
  let changed = false;
  for (const t of teams) {
    const delta = (s[t.name] ?? 0) - (prevScore[t.name] ?? 0);
    if (delta > 0) {
      next[t.name] = delta;
      changed = true;
      scheduleBumpClear(bump, t.name);
    }
  }
  if (changed) bump.val = next;
  return { ...s };
};

const useScoreBump = (
  score: ScoreBump,
  teams: readonly { name: string }[],
): ScoreBump => {
  const bump = useMemo(() => signal<Readonly<Record<string, number>>>({}), []);
  const prevScoreRef = useRef<Record<string, number>>({});
  useEffect(
    () =>
      score.subscribe(() => {
        prevScoreRef.current = applyScoreBump(
          score,
          teams,
          prevScoreRef.current,
          bump,
        );
      }),
    [score, teams, bump],
  );
  return bump;
};

// The scorePop keyframe animation is shared by the scoreboard bump and the
// win/draw banner; inject it once as a global stylesheet rule.
const injectScorePopStyle = () => {
  const popStyle = document.createElement("style");
  popStyle.textContent =
    "@keyframes scorePop{0%{opacity:0;transform:translateY(4px) scale(.8)}15%{opacity:1;transform:translateY(0) scale(1.15)}100%{opacity:0;transform:translateY(-12px) scale(1)}}";
  document.head.appendChild(popStyle);
};

// Sim-tuning knobs (tempo/reinforce). Hidden in arcade — there the stage/wave
// sets tempo and spawns, so the player never tunes them. Reads exactly one
// field (`simKnobsHidden`).
const SimKnobs = memo(function SimKnobs({
  cfg,
  simKnobsHidden,
}: {
  cfg: UiConfig;
  simKnobsHidden: Signal<boolean>;
}) {
  const hidden = useSignal(simKnobsHidden);
  return (
    <div className={hidden ? "hidden" : GRID}>
      <Knob
        id="k-tempo"
        text="tempo"
        attrs={{ min: 10, max: 90, step: 1, value: 45 }}
        on={cfg.onTempo}
        format={(v) => `${v} gen/s`}
        accent={CYAN}
      />
      <Knob
        id="k-reinforce"
        text="reinforce"
        attrs={{ min: 0, max: 10, step: 1, value: 3 }}
        on={cfg.onReinforce}
        format={(v) => (v === 0 ? "off" : `${v}/rate`)}
        accent={CYAN}
      />
    </div>
  );
});

const Controls = ({
  cfg,
  hpOn,
  directOn,
  simKnobsHidden,
}: {
  cfg: UiConfig;
  hpOn: Signal<boolean>;
  directOn: Signal<boolean>;
  simKnobsHidden: Signal<boolean>;
}) => {
  const [controlsOpen, setControlsOpen] = useState(roomy);
  return (
    <HudPanel className="hud-controls absolute bottom-4 left-4 bg-deep/75 px-3.5 py-3 text-[11px] text-frost [touch-action:manipulation]">
      <div
        className={`flex items-center justify-between gap-3 ${controlsOpen ? "mb-2" : ""}`}
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mint">
          controls
        </span>
        <HudButton
          className="px-1.5 py-0.5 text-[10px]"
          aria-expanded={controlsOpen}
          aria-controls="controls-body"
          onClick={() => setControlsOpen((o) => !o)}
        >
          {controlsOpen ? "▾" : "▸"}
        </HudButton>
      </div>
      <div
        id="controls-body"
        className={controlsOpen ? "flex flex-col gap-y-1.5" : "hidden"}
      >
        <SimKnobs cfg={cfg} simKnobsHidden={simKnobsHidden} />
        <div className={GRID}>
          <Toggle id="k-hp" text="hp bars" state={hpOn} accent={CYAN} />
          <Toggle
            id="k-direct"
            text="direct stick"
            state={directOn}
            accent={CYAN}
          />
        </div>
      </div>
    </HudPanel>
  );
};

const ErrorBox = memo(function ErrorBox({ error }: { error: Signal<string> }) {
  const val = useSignal(error);
  return (
    <div
      className={`absolute inset-0 place-items-center p-6 text-center text-[14px] text-[#f0a0a0] ${
        val ? "grid" : "hidden"
      }`}
    >
      {val}
    </div>
  );
});

type Team = { name: string; css: string };

// Team-tinted fill that grows with the team's share of the leader's score, so
// the row itself reads as a bar — relative standings without a separate gauge.
const RowFill = ({ css, frac }: { css: string; frac: number }) => (
  <div
    className="pointer-events-none absolute inset-y-0 left-0 rounded"
    style={{
      width: `${(frac * 100).toFixed(1)}%`,
      background: `linear-gradient(90deg,${css}33,${css}08)`,
    }}
  />
);

// Left cluster: rank · dot · name · living-ship count (count turns red at 0).
const RowLeft = ({
  t,
  rank,
  n,
  dead,
}: {
  t: Team;
  rank: number;
  n: number;
  dead: boolean;
}) => (
  <span className="relative flex items-center gap-1.5">
    <span className="w-3 text-right text-[9px] tabular-nums opacity-40">
      {rank + 1}
    </span>
    <span
      className="inline-block h-2.5 w-2.5 rounded-full"
      style={{ background: t.css, boxShadow: `0 0 6px ${t.css}` }}
    />
    <span className="uppercase tracking-[0.12em]" style={{ color: t.css }}>
      {t.name}
    </span>
    <span
      className={`tabular-nums text-[9px] ${dead ? "text-[#ff8a8a] opacity-90" : "opacity-55"}`}
    >
      ×{n}
    </span>
  </span>
);

// Right cluster: floating "+N" bump when a team just scored, plus the total
// (leader's total is brighter and larger).
const RowRight = ({
  val,
  bump,
  leader,
}: {
  val: number;
  bump: number | undefined;
  leader: boolean;
}) => (
  <span className="relative flex items-center gap-1.5">
    {bump ? (
      <span
        className="tabular-nums font-bold text-[#7fe6a2]"
        style={{
          animation: "scorePop 1s ease-out forwards",
          textShadow: "0 0 6px #2c7d5f",
        }}
      >
        +{bump}
      </span>
    ) : null}
    <span
      className={`tabular-nums font-bold ${leader ? "text-[13px] text-[#ffe9a6] [text-shadow:0_0_8px_#ffb83f66]" : "text-gold-ink"}`}
    >
      {val}
    </span>
  </span>
);

// A single scoreboard row, doubling as a relative-score bar. Leader (rank 0
// with points) gets a colour edge accent; eliminated teams (0 ships) dim out.
const TeamRow = ({
  t,
  s,
  b,
  c,
  rank,
  maxScore,
}: {
  t: Team;
  s: Readonly<Record<string, number>>;
  b: Readonly<Record<string, number>>;
  c: Readonly<Record<string, number>>;
  rank: number;
  maxScore: number;
}) => {
  const n = c[t.name] ?? 0;
  const val = s[t.name] ?? 0;
  const dead = n === 0;
  const leader = rank === 0 && val > 0;
  return (
    <div
      className={`relative flex items-center justify-between gap-3 overflow-hidden rounded px-1.5 py-1 ${dead ? "opacity-40" : ""}`}
      style={leader ? { boxShadow: `inset 2px 0 0 ${t.css}` } : undefined}
    >
      <RowFill css={t.css} frac={maxScore > 0 ? val / maxScore : 0} />
      <RowLeft t={t} rank={rank} n={n} dead={dead} />
      <RowRight val={val} bump={b[t.name]} leader={leader} />
    </div>
  );
};

// Per-team scoreboard rows, sorted by score (leader on top), scoped to the
// active teams (first N — the match may run fewer than the full roster). Van
// bundled score/bump/counts/activeTeamCount into a single derive here (the
// same bound node), so this leaf reads all four — no special-casing.
const ScoreRows = memo(function ScoreRows({
  teams,
  score,
  bump,
  counts,
  activeTeamCount,
}: {
  teams: readonly Team[];
  score: Signal<Readonly<Record<string, number>>>;
  bump: Signal<Readonly<Record<string, number>>>;
  counts: Signal<Readonly<Record<string, number>>>;
  activeTeamCount: Signal<number>;
}) {
  const s = useSignal(score);
  const b = useSignal(bump);
  const c = useSignal(counts);
  const activeCount = useSignal(activeTeamCount);
  const ranked = teams
    .slice(0, activeCount)
    .sort((a, b2) => (s[b2.name] ?? 0) - (s[a.name] ?? 0));
  const maxScore = ranked.reduce((m, t) => Math.max(m, s[t.name] ?? 0), 0);
  return (
    <div className="flex flex-col gap-1">
      {ranked.map((t, i) => (
        <TeamRow
          key={t.name}
          t={t}
          s={s}
          b={b}
          c={c}
          rank={i}
          maxScore={maxScore}
        />
      ))}
    </div>
  );
});

const ScoreBox = ({
  cfg,
  score,
  bump,
  counts,
  activeTeamCount,
}: {
  cfg: UiConfig;
  score: Signal<Readonly<Record<string, number>>>;
  bump: Signal<Readonly<Record<string, number>>>;
  counts: Signal<Readonly<Record<string, number>>>;
  activeTeamCount: Signal<number>;
}) => {
  const [scoreOpen, setScoreOpen] = useState(true);
  return (
    <HudPanel className="hud-score absolute left-1/2 top-3 min-w-[216px] -translate-x-1/2 bg-deep/70 px-2.5 py-2 text-[11px] [text-shadow:0_0_8px_#04070a]">
      <div
        className={`flex items-center justify-between gap-3 ${scoreOpen ? "mb-1" : ""}`}
      >
        <span className="text-[9px] font-semibold uppercase tracking-[0.32em] text-[#7fc4b1]">
          scoreboard
        </span>
        <HudButton
          aria-label="Toggle scoreboard"
          className="px-2 py-1 text-[10px] leading-none"
          aria-expanded={scoreOpen}
          onClick={() => setScoreOpen((o) => !o)}
        >
          {scoreOpen ? "▾" : "▸"}
        </HudButton>
      </div>
      {scoreOpen ? (
        <HudWell className="p-1">
          <ScoreRows
            teams={cfg.teams}
            score={score}
            bump={bump}
            counts={counts}
            activeTeamCount={activeTeamCount}
          />
        </HudWell>
      ) : (
        <div />
      )}
    </HudPanel>
  );
};

// Center win/draw banner, shown when `banner` is non-empty.
const Banner = memo(function Banner({ banner }: { banner: Signal<string> }) {
  const val = useSignal(banner);
  const [title, ...story] = val.split("\n");
  return (
    <div
      className={`pointer-events-none absolute inset-x-0 top-1/3 z-40 text-center font-mono ${
        val ? "block" : "hidden"
      }`}
    >
      <span
        className="inline-block rounded-xl border border-signal/40 bg-deep/80 px-8 py-4 text-[28px] font-bold uppercase tracking-[0.2em] text-mint [text-shadow:0_0_16px_#3fd8ff] backdrop-blur-[4px]"
        style={{ animation: "scorePop 0.5s ease-out" }}
      >
        {title}
        {story.map((line) => (
          <span
            key={line}
            className="mt-2 block text-[14px] font-normal normal-case tracking-[0.04em]"
          >
            {line}
          </span>
        ))}
      </span>
    </div>
  );
});

const ManualHeader = ({
  s,
  open,
  onToggle,
}: {
  s: LightCycle;
  open: boolean;
  onToggle: () => void;
}) => {
  const archetypeLabel = s.archetype.toUpperCase();
  const levelLabel = `L${s.level}`;
  return (
    <div className="flex justify-between items-center gap-3 border-b border-gold/20 pb-1">
      <span className="font-bold text-[12px] uppercase text-[#ffc66d]">
        🎮 CONTROL: {archetypeLabel} {levelLabel}
      </span>
      {/* The panel itself is click-through so it never eats a canvas click;
          the collapse toggle is the one part that has to take the pointer. */}
      <HudButton
        className="px-1.5 py-0.5 text-[10px]"
        style={{ pointerEvents: "auto" }}
        onClick={onToggle}
        aria-label={open ? "Collapse pilot controls" : "Expand pilot controls"}
        aria-expanded={open}
      >
        {open ? "▾" : "▸"}
      </HudButton>
    </div>
  );
};

const ManualStats = ({ s }: { s: LightCycle }) => {
  const hpPercent = Math.round((s.hp / s.maxHp) * 100);
  const shieldPercent =
    s.maxShield > 0 ? Math.round((s.shield / s.maxShield) * 100) : 0;
  const fuelPercent = Math.round((s.fuel / s.maxFuel) * 100);
  const ammoMines = s.mines;
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] opacity-90">
      <span>
        HULL: {s.hp.toFixed(1)}/{s.maxHp} ({hpPercent}%)
      </span>
      <span>
        SHIELD: {s.shield.toFixed(1)}/{s.maxShield} ({shieldPercent}%)
      </span>
      <span>
        FUEL: {Math.round(s.fuel)}/{s.maxFuel} ({fuelPercent}%)
      </span>
      <span>
        MINES: {ammoMines}/{s.maxMines}
      </span>
    </div>
  );
};

const fuelStatus = (s: LightCycle, need: number): string =>
  s.fuel > need ? `Ready (${need} fuel)` : "Need fuel";

interface ActionSpec {
  label: string;
  /** Keyboard key, and the same action on a pad (runtime/gamepad.ts). */
  keyLabel: string;
  pad: readonly number[];
  status: (s: LightCycle) => string;
}

const ACTIONS: readonly ActionSpec[] = [
  {
    label: "Fire",
    keyLabel: "Space",
    pad: [BTN.RT],
    status: (s) =>
      s.fireCooldown <= 0
        ? "Ready"
        : `Reloading (${Math.ceil(s.fireCooldown)}g)`,
  },
  {
    label: "Mine",
    keyLabel: "2",
    pad: [BTN.LT, BTN.A],
    status: (s) => (s.mines > 0 ? `Ready (${s.mines})` : "Empty"),
  },
  {
    label: "Missile",
    keyLabel: "3",
    pad: [BTN.X],
    status: (s) =>
      s.level >= 3 || carriesMissiles(s.archetype)
        ? fuelStatus(s, 150)
        : "Unlocks at L3",
  },
  {
    label: "Boost",
    keyLabel: "4",
    pad: [BTN.B],
    status: (s) => fuelStatus(s, 200),
  },
  {
    label: "Shield",
    keyLabel: "5",
    pad: [BTN.LT, BTN.B],
    status: (s) => fuelStatus(s, 300),
  },
  {
    label: "Cloak",
    keyLabel: "6",
    pad: [BTN.LT, BTN.X],
    status: (s) => fuelStatus(s, 400),
  },
  {
    label: "Field",
    keyLabel: "7",
    pad: [BTN.LT, BTN.Y],
    status: (s) => fuelStatus(s, 300),
  },
];

const ActionRow = ({ spec, s }: { spec: ActionSpec; s: LightCycle }) => (
  <div className="flex justify-between items-center">
    <span className="text-[#ffd866]">
      [{usePrompt(spec.keyLabel, ...spec.pad)}] {spec.label}
    </span>
    <span className="opacity-75">{spec.status(s)}</span>
  </div>
);

const ManualActions = ({ s }: { s: LightCycle }) => {
  const release = usePrompt("", BTN.R3);
  return (
    <div className="mt-1 flex flex-col gap-1 border-t border-gold/10 pt-1.5">
      <div className="text-[9px] uppercase tracking-wider text-gold/60 font-semibold">
        actions
      </div>
      {ACTIONS.map((spec) => (
        <ActionRow key={spec.label} spec={spec} s={s} />
      ))}
      <div className="text-[9px] italic opacity-60 text-center mt-1.5">
        {release
          ? `Left stick to steer. ${release} releases control in autobattle.`
          : "WASD / arrows to steer. Click empty space to release control."}
      </div>
    </div>
  );
};

// The settings button and the controls tab share the bottom row, so this panel
// sits above both.
// Manual control HUD panel shown when a ship is under player control. Reads
// exactly one field (`controlledShip`) — van's original derive read the same
// single state.
const ManualPanel = memo(function ManualPanel({
  controlledShip,
}: {
  controlledShip: Signal<LightCycle | null>;
}) {
  const s = useSignal(controlledShip);
  // Collapsed, the panel is just its title bar: the stats and the ability list
  // are reference material, and on a scroll stage they sit over the corridor
  // the pilot is flying into.
  const [open, setOpen] = useState(roomy);
  return (
    <HudPanel
      $accent="amber"
      className={`hud-manual absolute bottom-[4.5rem] right-4 bg-deep/85 px-4 py-3 text-[11px] text-gold-ink transition-opacity duration-200 ${s ? "opacity-100 block" : "opacity-0 hidden"}`}
      style={{
        width: open ? 270 : undefined,
        boxShadow: "0 0 15px rgba(255, 184, 63, 0.15)",
        pointerEvents: "none",
      }}
    >
      {s ? (
        <div className="flex flex-col gap-1.5">
          <ManualHeader s={s} open={open} onToggle={() => setOpen((o) => !o)} />
          {open ? (
            <>
              <ManualStats s={s} />
              <ManualActions s={s} />
            </>
          ) : null}
        </div>
      ) : (
        <div />
      )}
    </HudPanel>
  );
});

const HelpSection = ({ title, rows }: { title: string; rows: GuideRow[] }) => (
  <div className="flex flex-col gap-1">
    <div className="text-[9px] uppercase tracking-wider text-signal/60 font-semibold border-b border-signal/10 pb-0.5 mb-0.5">
      {title}
    </div>
    {rows.map((r) => (
      <HelpRow key={r.action} {...r} />
    ))}
  </div>
);

const KeyGuide = () => (
  <>
    <HelpSection
      title="Flight"
      rows={[
        { keys: "WASD / arrows", action: "Steer" },
        { keys: "Space", action: "Fire" },
        { keys: "Shift", action: "Focus (slow + laser)" },
        { keys: "R", action: "Break / Nova special" },
        { keys: "1 - 7", action: "Weapons & abilities" },
        { keys: "I", action: "Inertial / direct stick" },
      ]}
    />
    <HelpSection
      title="General"
      rows={[
        { keys: "C", action: "Open codex" },
        { keys: "H", action: "HP bars" },
        { keys: "Z / X", action: "Launch reinforcements" },
      ]}
    />
    <HelpSection
      title="Mouse"
      rows={[
        { keys: "Click ship", action: "Take control" },
        { keys: "Click empty space", action: "Drop ship / release control" },
        { keys: "Shift + click", action: "Set rally point" },
      ]}
    />
  </>
);

const ControlsInfoPanel = () => {
  const [open, setOpen] = useState(false);
  const mode = useSignal(inputMode);

  return (
    <HudPanel
      className="hud-guide absolute top-12 left-4 bg-deep/75 px-3 py-2 text-[11px]"
      style={{ boxShadow: "0 0 15px rgba(63, 216, 255, 0.1)", zIndex: 10 }}
    >
      <div className="flex items-center justify-between gap-4">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mint">
          {mode === "keys" ? "⌨️" : "🎮"} CONTROLS
        </span>
        <HudButton
          className="px-1.5 py-0.5 text-[10px]"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? "▾" : "▸"}
        </HudButton>
      </div>
      <div
        className={`${open ? "flex" : "hidden"} flex-col gap-3 mt-2 border-t border-signal/20 pt-2`}
        style={{ width: 230 }}
      >
        {mode === "keys" ? (
          <KeyGuide />
        ) : (
          <HelpSection title="Controller" rows={padGuide(mode)} />
        )}
      </div>
    </HudPanel>
  );
};

// Hide/show the persistent chrome as one gated subtree. A plain block wrapper
// around absolutely-positioned children occupies no visible space of its own
// (they're out of flow), so this is a no-op on layout when shown and matches
// the original's per-element `style.display = "none"` when hidden. Reads
// exactly one field (`chromeHidden`).
const ChromeGate = memo(function ChromeGate({
  hidden: hiddenSignal,
  children,
}: {
  hidden: Signal<boolean>;
  children: ReactNode;
}) {
  const hidden = useSignal(hiddenSignal);
  return <div style={hidden ? { display: "none" } : undefined}>{children}</div>;
});

const BossBar = memo(function BossBar({
  bossHud,
}: {
  bossHud: Signal<BossHudState | null>;
}) {
  const b = useSignal(bossHud);
  if (!b) return null;
  const pct = Math.max(0, Math.min(100, (b.hp / Math.max(1, b.maxHp)) * 100));
  return (
    <HudPanel
      $accent="amber"
      className="hud-boss pointer-events-none fixed left-1/2 top-3 z-20 w-[min(360px,calc(100vw-32px))] -translate-x-1/2 px-3 py-2"
    >
      <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-gold">
        <span>
          {b.name}
          {b.form && (
            <span className="ml-2 font-normal text-frost">
              {b.moulting ? "Changing" : b.form}
            </span>
          )}
        </span>
        <span className="tabular-nums text-frost">
          P{b.phase + 1}/{b.phases}
        </span>
      </div>
      <div className="relative h-2 w-full overflow-hidden rounded-sm bg-black/70 ring-1 ring-gold/30">
        <div
          className={`h-full transition-[width] duration-75 ${
            b.moulting
              ? "bg-frost/70"
              : "bg-gradient-to-r from-[#ff4d5a] via-[#ff8c42] to-[#ffd166]"
          }`}
          style={{ width: `${pct}%` }}
        />
        {b.marks.map((m) => (
          <div
            key={m}
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-black"
            style={{ left: `${m * 100}%` }}
          />
        ))}
      </div>
      {b.omen && (
        <p className="mt-1.5 mb-0 text-center text-[11px]! leading-snug! text-mint">
          {b.omen}
        </p>
      )}
    </HudPanel>
  );
});

const ScrollGauge = memo(function ScrollGauge({
  scrollHud,
}: {
  scrollHud: Signal<ScrollHudState | null>;
}) {
  const g = useSignal(scrollHud);
  const breakKey = usePrompt("R", BTN.Y);
  if (!g) return null;
  const ready = g.breakCharge >= 100;
  return (
    <HudPanel
      $accent={ready ? "amber" : "cyan"}
      className="hud-break pointer-events-none fixed bottom-14 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap px-3 py-1.5 text-[10px] uppercase tracking-[0.12em]"
    >
      <div className="flex items-center gap-2">
        <span className={ready ? "font-semibold text-gold" : "text-frost"}>
          {ready ? `BREAK READY [${breakKey}]` : "BREAK"}
        </span>
        <div className="h-1.5 w-16 overflow-hidden rounded-sm bg-black/70 ring-1 ring-signal/25">
          <div
            className={
              ready
                ? "h-full bg-gold shadow-[0_0_8px_#ffd166]"
                : "h-full bg-signal"
            }
            style={{ width: `${Math.min(100, Math.max(0, g.breakCharge))}%` }}
          />
        </div>
      </div>
      {g.chain > 0 && (
        <span className="tabular-nums font-semibold text-mint">
          CHAIN {g.chain} <span className="text-gold">×{g.mult}</span>
        </span>
      )}
    </HudPanel>
  );
});

const View = ({
  cfg,
  status,
  statusOn,
  score,
  error,
  hpOn,
  directOn,
  banner,
  counts,
  activeTeamCount,
  hudTitle,
  arcadeLives,
  bossHud,
  scrollHud,
  controlledShip,
  chromeHidden,
  simKnobsHidden,
  scoreHidden,
}: {
  cfg: UiConfig;
  status: Signal<string>;
  statusOn: Signal<boolean>;
  score: Signal<Readonly<Record<string, number>>>;
  error: Signal<string>;
  hpOn: Signal<boolean>;
  directOn: Signal<boolean>;
  banner: Signal<string>;
  counts: Signal<Readonly<Record<string, number>>>;
  activeTeamCount: Signal<number>;
  hudTitle: Signal<string>;
  arcadeLives: Signal<number | null>;
  bossHud: Signal<BossHudState | null>;
  scrollHud: Signal<ScrollHudState | null>;
  controlledShip: Signal<LightCycle | null>;
  chromeHidden: Signal<boolean>;
  simKnobsHidden: Signal<boolean>;
  scoreHidden: Signal<boolean>;
}) => {
  const bump = useScoreBump(score, cfg.teams);
  return (
    <>
      <ChromeGate hidden={chromeHidden}>
        <ScrollGauge scrollHud={scrollHud} />
        <BossBar bossHud={bossHud} />
        <Hud
          title={hudTitle}
          status={status}
          statusOn={statusOn}
          arcadeLives={arcadeLives}
          controlledShip={controlledShip}
        />
        <Controls
          cfg={cfg}
          hpOn={hpOn}
          directOn={directOn}
          simKnobsHidden={simKnobsHidden}
        />
        {/* A scroll stage has no teams to rank — one pilot flying against
            whatever the script sends — so the board goes away there. */}
        <ChromeGate hidden={scoreHidden}>
          <ScoreBox
            cfg={cfg}
            score={score}
            bump={bump}
            counts={counts}
            activeTeamCount={activeTeamCount}
          />
        </ChromeGate>
        <Banner banner={banner} />
        <ManualPanel controlledShip={controlledShip} />
        <ControlsInfoPanel />
      </ChromeGate>
      <ErrorBox error={error} />
    </>
  );
};

// Every reactive handle the HUD owns, made in one place so `mountUi` stays what
// it says it is: create the signals, render the tree, hand back the ports.
const createUiSignals = (cfg: UiConfig) => ({
  status: signal(""),
  statusOn: createStatusVisibility(),
  score: signal<Readonly<Record<string, number>>>({}),
  error: signal(""),
  hpOn: signal(true),
  directOn: signal(false),
  banner: signal(""),
  counts: signal<Readonly<Record<string, number>>>({}),
  activeTeamCount: signal(cfg.teams.length),
  hudTitle: signal("Autobattle"),
  arcadeLives: signal<number | null>(null),
  bossHud: signal<BossHudState | null>(null),
  scrollHud: signal<ScrollHudState | null>(null),
  controlledShip: signal<LightCycle | null>(null),
  chromeHidden: signal(false),
  simKnobsHidden: signal(false),
  scoreHidden: signal(false),
});

export const mountUi = (cfg: UiConfig): Ui => {
  const signals = createUiSignals(cfg);

  injectScorePopStyle();

  const container = document.createElement("div");
  document.body.appendChild(container);
  createRoot(container).render(<View cfg={cfg} {...signals} />);

  // The four the loop drives through setters instead of raw signals.
  const { error, chromeHidden, simKnobsHidden, scoreHidden, ...ports } =
    signals;
  return {
    ...ports,
    showError: (message) => {
      error.val = message;
    },
    setChromeHidden: (hidden) => {
      chromeHidden.val = hidden;
    },
    setSimKnobsHidden: (hidden) => {
      simKnobsHidden.val = hidden;
    },
    setScoreHidden: (hidden) => {
      scoreHidden.val = hidden;
    },
  };
};
