// The HUD: DOM chrome over the canvas. The loop writes signals (hudState.ts) and
// each part below subscribes to exactly the one it shows, so a change of score
// renders the score and nothing else.

import { HudButton, HudPanel } from "@ganymede/ui/components/hud";
import { Slider } from "@ganymede/ui/components/slider";
import { memo, type ReactNode, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { LightCycle } from "~/world";
import { DEFAULT_CONFIG } from "~/world/tuning";
import { Cockpit } from "./cockpit";
import {
  type Callout,
  CalloutLine,
  CoachLine,
  CruiseLine,
  EpilogueLine,
  FeatToast,
  SpokenLine,
} from "./events";
import type { Feat } from "./feats";
import { Dawn, FirstLight, SkipButton } from "./firstLight";
import { createHudPref } from "./hud";
import type {
  BattleStart,
  BossHudState,
  CockpitHud,
  ObjectiveHud,
  RunHud,
  TeamHud,
} from "./hudState";
import type { LineId } from "./lines";
import { BossBar, Objective, RunScore } from "./scoreboard";
import { type Signal, signal, useSignal } from "./signal";

export interface UiConfig {
  onTempo: (v: number) => void; // sim generations per second
  onReinforce: (v: number) => void; // reinforcement spawn rate
}

const createUiSignals = () => ({
  /** Score and objective. The cockpit always shows. */
  statusOn: createHudPref("status"),
  hpOn: createHudPref("hp"),
  shakeOn: createHudPref("shake"),
  /** The pad, or the phone. */
  vibrateOn: createHudPref("vibrate"),
  safeColoursOn: createHudPref("safe-colours", undefined, false),
  // Player control model (#29): true flies the direct/positional stick, false
  // Ganymede's inertial thrust. Each format opens on its own.
  directOn: signal(false),
  banner: signal(""), // center win/draw banner ("" = hidden)
  /** The line of the ending on screen now. */
  epilogue: signal<LineId | "">(""),
  /** Centered monologue line during an enemy-free cruise. */
  cruise: signal(""),
  /** Ends chapter 0 and goes on, while it plays. */
  skip: signal<(() => void) | null>(null),
  /** How far the light of its door fills the screen, 0..1. */
  light: signal(0),
  /** The line that somebody says in flight. */
  spoken: signal(""),
  cockpit: signal<CockpitHud | null>(null),
  run: signal<RunHud | null>(null),
  objective: signal<ObjectiveHud | null>(null),
  teams: signal<readonly TeamHud[] | null>(null),
  bossHud: signal<BossHudState | null>(null),
  callout: signal<Callout | null>(null),
  feat: signal<Feat | null>(null),
  hint: signal(""),
  controlledShip: signal<LightCycle | null>(null),
  /** Keeps the title screen clean. Errors stay in view. */
  chromeHidden: signal(true),
  error: signal(""),
});

/** Reactive handles the render loop writes into. */
export type Ui = Omit<ReturnType<typeof createUiSignals>, "error"> & {
  showError: (message: string) => void;
};

/** The sliders of one match, opened on the values it started with. */
const Knobs = ({ cfg, start }: { cfg: UiConfig; start: BattleStart }) => {
  const [tempo, setTempo] = useState(start.tempo);
  const [rate, setRate] = useState(start.reinforce);
  return (
    <div id="battle-knobs" className="flex flex-col gap-1 px-1">
      <Slider
        label="Speed"
        value={tempo}
        min={10}
        max={90}
        step={1}
        format={(v) => `${Math.round((v / DEFAULT_CONFIG.tempo) * 100)}%`}
        onValueChange={(v) => {
          setTempo(v);
          cfg.onTempo(v);
        }}
      />
      <Slider
        label="Reinforcements"
        value={rate}
        min={0}
        max={10}
        step={1}
        format={(v) => (v === 0 ? "off" : String(v))}
        onValueChange={(v) => {
          setRate(v);
          cfg.onReinforce(v);
        }}
      />
    </div>
  );
};

/** Live rates of an autobattle. A run sets its own, so it does not show them. */
const BattleKnobs = memo(function BattleKnobs({
  cfg,
  teams,
  objective,
}: {
  cfg: UiConfig;
  teams: Signal<readonly TeamHud[] | null>;
  objective: Signal<ObjectiveHud | null>;
}) {
  const shown = useSignal(teams) !== null;
  const [open, setOpen] = useState(false);
  // A decided match has no objective, so hold on to what the last one said.
  const live = useSignal(objective)?.knobs;
  const last = useRef(live);
  last.current = live ?? last.current;
  const start = last.current;
  if (!shown || !start) return null;
  return (
    <HudPanel className="hud-controls flex w-56 flex-col gap-3 p-2">
      <HudButton
        aria-expanded={open}
        aria-controls="battle-knobs"
        className="px-2 py-1.5 text-2xs"
        onClick={() => setOpen((o) => !o)}
      >
        Battle
      </HudButton>
      {/* Kept while closed, so a moved slider stays where it was left. */}
      <div hidden={!open}>
        <Knobs key={start.match} cfg={cfg} start={start} />
      </div>
    </HudPanel>
  );
});

const ErrorBox = memo(function ErrorBox({ error }: { error: Signal<string> }) {
  const val = useSignal(error);
  if (!val) return null;
  return (
    <div
      role="alert"
      className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-[#f0a0a0]"
    >
      {val}
    </div>
  );
});

// Center win/draw banner, shown when `banner` is non-empty.
const Banner = memo(function Banner({ banner }: { banner: Signal<string> }) {
  const val = useSignal(banner);
  if (!val) return null;
  return (
    <div className="pointer-events-none hud-banner fixed inset-x-0 top-1/3 z-40 px-4 text-center font-mono">
      <div className="banner inline-block rounded-xl border border-signal/40 bg-deep/80 px-8 py-4 text-[clamp(1.125rem,3vw,1.75rem)] font-bold tracking-[0.12em] text-mint uppercase backdrop-blur-[4px] [@media(max-height:500px)]:px-4 [@media(max-height:500px)]:py-2">
        {val}
      </div>
    </div>
  );
});

const Gate = memo(function Gate({
  shown,
  children,
}: {
  shown: Signal<boolean>;
  children: ReactNode;
}) {
  return useSignal(shown) ? children : null;
});

const Hud = ({
  cfg,
  s,
}: {
  cfg: UiConfig;
  s: ReturnType<typeof createUiSignals>;
}) =>
  useSignal(s.chromeHidden) ? null : (
    <>
      <Gate shown={s.statusOn}>
        <Objective objective={s.objective} teams={s.teams} />
        <RunScore run={s.run} />
      </Gate>
      <BossBar bossHud={s.bossHud} />
      <Cockpit cockpit={s.cockpit} />
      <BattleKnobs cfg={cfg} teams={s.teams} objective={s.objective} />
      <CoachLine hint={s.hint} />
      {/* Before the callout, which hangs from it. */}
      <Banner banner={s.banner} />
      <CalloutLine callout={s.callout} />
      <FirstLight light={s.light} line={s.epilogue} />
      <Dawn skip={s.skip} />
      <SkipButton skip={s.skip} />
      <CruiseLine line={s.cruise} />
      <EpilogueLine line={s.epilogue} />
      <SpokenLine line={s.spoken} />
      <FeatToast feat={s.feat} />
    </>
  );

export const mountUi = (cfg: UiConfig): Ui => {
  const signals = createUiSignals();
  const container = document.createElement("div");
  document.body.appendChild(container);
  createRoot(container).render(
    <>
      <Hud cfg={cfg} s={signals} />
      <ErrorBox error={signals.error} />
    </>,
  );
  const { error, ...ports } = signals;
  return {
    ...ports,
    showError: (message) => {
      error.val = message;
    },
  };
};
