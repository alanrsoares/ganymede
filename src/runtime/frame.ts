// Per-frame runtime helpers: the mutable loop/sim state, the fixed-timestep
// stepping + staggered deploy, match/run end handling, and the render + HUD
// sync. Pure glue between the immutable World and the imperative renderer/DOM.

import { kv } from "~/drydock/env";
import { withFleeing } from "~/render/fleeing";
import type { CameraView, Renderer } from "~/render/gpu";
import type { Overlay } from "~/render/overlay";
import { HORNS_MEET } from "~/render/overlay/structures";
import { inSeenColours } from "~/render/palette";
import type { Passage } from "~/render/passage";
import { fieldViewport } from "~/render/view";
import { chapterOn } from "~/story/relay";
import { keepZero, STAGE_ZERO, touchesDoor } from "~/story/zero";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { bestScore } from "~/ui/highscores";
import {
  matchWinner,
  readBossHud,
  readCockpit,
  readCruise,
  readObjective,
  readRunHud,
  readTeams,
} from "~/ui/hudState";
import {
  DOOR_WORDS,
  endingOf,
  type LineId,
  lastOf,
  type Told,
} from "~/ui/lines";
import type { Setup } from "~/ui/setup";
import type { Signal } from "~/ui/signal";
import type { Ui } from "~/ui/ui";
import {
  ARENA,
  BURST_EXPLOSION,
  initArcadeWorld,
  initWorld,
  type MatchConfig,
  type Msg,
  nextStage,
  type PathId,
  setOrbitPhase,
  syncField,
  type World,
} from "~/world";
import { BOSS_BURST_GENS, BREAK_MAX_CHARGE } from "~/world/tuning";
import { chapterWorld } from "./chapter";
import { updateGridDimensions } from "./input";
import { lastFlight } from "./lastFlight";
import { type Memory, memoryAfter, memoryOf, NO_MEMORY } from "./marks";
import type { Crossing } from "./passage";
import type { Recorder } from "./replay";
import type { SavedRun } from "./savedRun";
import { type Wreck, wreckBody } from "./wreck";

// Staggered launch muster: a new match starts with an empty arena and deploys
// its fleet one ship at a time, this many seconds apart, from the bases.
export const DEPLOY_INTERVAL_S = 0.17;

// The mutable runtime state shared between the UI handlers and the render loop:
// the current immutable world plus the two live-tunable rates. A starter swaps
// the whole world; ticks swap it each frame via `dispatch`.
export interface Sim {
  world: World;
  /** What the run remembers of its pilot. */
  memory: Memory;
  simRate: number;
  reinforceRate: number;
}

// Mutable state carried between successive loop frames, threaded through the
// per-frame helpers below.
export interface LoopState {
  gen: number;
  resetScheduled: boolean;
  /** What comes next once a run or a match is over (see stepWait). */
  wait: { ms: number; readonly run: () => void } | null;
  /** The way down to the next stage. It holds its last picture for the page. */
  passage: Crossing | null;
  /** How far the gate has shut round the pilot who stays, 0..1. */
  shut: number | null;
  /** How far the light of the ship that stays has gone out, 0..1. */
  dark: number | null;
  shake: number;
  flash: number;
  hitstopUntil: number;
  /** Slow motion: until when, and what share of real time passes. */
  slowUntil: number;
  slowRate: number;
  /** When a pending growth offer may open, so a cleared wave lands first. */
  offerAt: number;
  /** The score to beat, read when the run starts. */
  best: number;
  lastBoomId: number;
  prevAge: number;
  prevBreakCharge: number;
  prevBossPhase: number;
  prevBossActive: boolean;
  deployRemaining: number; // launch-fleet ships still to muster in
  deployTimer: number; // seconds until the next muster spawn
  pan: number; // see panTo
}

export const initLoopState = (): LoopState => ({
  gen: 0,
  resetScheduled: false,
  wait: null,
  passage: null,
  shut: null,
  dark: null,
  shake: 0,
  flash: 0,
  hitstopUntil: 0,
  slowUntil: 0,
  slowRate: 1,
  offerAt: 0,
  best: 0,
  lastBoomId: 0,
  prevAge: 0,
  prevBreakCharge: 0,
  prevBossPhase: 0,
  prevBossActive: false,
  deployRemaining: 0,
  deployTimer: 0,
  pan: 0.5,
});

// Advance the fixed-timestep sim by however many ticks have accumulated, and
// fire the periodic reinforcement spawn.
export const stepSimulation = (
  advanceSim: (dt: number) => number,
  dispatch: (msg: Msg) => void,
  dt: number,
  now: number,
  reinforceRate: number,
  state: LoopState,
  /** The most steps that one tick takes. */
  most = Number.POSITIVE_INFINITY,
) => {
  if (now < state.hitstopUntil) return;
  const due = advanceSim(now < state.slowUntil ? dt * state.slowRate : dt);
  for (let left = due; left > 0; left -= most) {
    const steps = Math.min(left, most);
    dispatch({ kind: "tick", steps, now });
    state.gen += steps;
    if (reinforceRate > 0) {
      const spawnInterval = Math.floor(600 / reinforceRate);
      if (state.gen % spawnInterval < steps) dispatch({ kind: "replenish" });
    }
  }
};

// Carry the HUD's control-model toggle into the sim (#29). The signal is the
// player-facing source of truth, but the model has to live on the World to stay
// deterministic, so this reconciles the two each frame — which also survives a
// reset or a fresh match, where the new world starts back on inertial.
export const syncControlModel = (
  dispatch: (msg: Msg) => void,
  world: World,
  direct: boolean,
) => {
  const model = direct ? "direct" : "inertial";
  if (world.controlModel !== model) dispatch({ kind: "controlModel", model });
};

// Deploy the launch fleet a ship at a time — each `replenish` mans the emptiest
// live base, so a fresh match musters in staggered from the bases instead of
// the whole fleet popping in at once.
export const stepDeploy = (
  dispatch: (msg: Msg) => void,
  dt: number,
  state: LoopState,
) => {
  if (state.deployRemaining <= 0) return;
  state.deployTimer -= dt;
  if (state.deployTimer > 0) return;
  dispatch({ kind: "replenish" });
  state.deployRemaining -= 1;
  state.deployTimer = DEPLOY_INTERVAL_S;
};

/** Counts down to what comes next. Only a running match calls it, so a pause
 * holds the count, and a new launch drops it (see endWait). */
export const stepWait = (state: LoopState, dt: number): void => {
  const { wait } = state;
  if (!wait) return;
  wait.ms -= dt * 1000;
  if (wait.ms > 0) return;
  state.wait = null;
  wait.run();
};

/** Lets go of an end that was still to be shown. */
export const endWait = (state: LoopState): void => {
  state.resetScheduled = false;
  state.wait = null;
  state.passage = null;
  state.shut = null;
  state.dark = null;
};

// Match end: show the winner banner once, then reopen the setup screen so the
// player can tweak and launch a fresh match. `resetScheduled` latches until the
// next starter clears it, so this fires exactly once per match.
export const handleMatchEnd = (
  world: World,
  ui: Ui,
  state: LoopState,
  setup: Setup,
) => {
  const winner = matchWinner(world);
  if (winner && !state.resetScheduled) {
    state.resetScheduled = true;
    ui.banner.val =
      winner === "draw"
        ? "Nobody holds the light"
        : `${winner} holds the light`;
    state.wait = {
      ms: 3600,
      run: () => {
        ui.banner.val = "";
        setup.show();
      },
    };
  }
};

/** The last blast plays out before the results cover it. */
const RESULTS_DELAY_MS = 1500;
/** In the story CONTROL ends its sentence before the pilot has the last word. */
const LAST_WORDS_DELAY_MS = 4000;
/** As long as the animation of .hud-epilogue, and longer than any of its clips. */
export const EPILOGUE_LINE_MS = 5400;

/** "I am staying." */
const STAYS: readonly LineId[] = ["end-3", "relay-end-3"];
/** Its horns meet as the clip says so. */
const SHUT_MS = 4400;
const DARK_MS = 3600;

/** Shuts the gate a little more. True on the step that its horns meet. */
export const stepShut = (state: LoopState, dt: number): boolean => {
  const { shut } = state;
  if (shut === null) return false;
  state.shut = Math.min(1, shut + (dt * 1000) / SHUT_MS);
  return shut < HORNS_MEET && state.shut >= HORNS_MEET;
};

/** The light of a ship that stays goes out with its pilot's last words. */
export const stepDark = (state: LoopState, dt: number): void => {
  if (state.dark === null) return;
  state.dark = Math.min(1, state.dark + (dt * 1000) / DARK_MS);
};

/** Says the lines one by one over the held scene, then goes on. */
const sayThen = (
  lines: readonly LineId[],
  ui: Ui,
  state: LoopState,
  goOn: () => void,
): void => {
  const [line, ...rest] = lines;
  ui.epilogue.val = line ?? "";
  if (line && STAYS.includes(line)) state.shut = 0;
  if (line === undefined) goOn();
  else
    state.wait = {
      ms: EPILOGUE_LINE_MS,
      run: () => sayThen(rest, ui, state, goOn),
    };
};

/** Each mode has an ending of its own. */
const endingKey = (story: boolean) =>
  story ? "ganymede-relay-ending-seen" : "ganymede-ending-seen";

/** A press brings the next of the last words, for a pilot who has heard them
 * all before. */
export const skipLine = (ui: Ui, state: LoopState, story = false): void => {
  const last = endingOf(story).some((id) => id === ui.epilogue.val);
  if (last && state.wait && kv.getItem(endingKey(story))) state.wait.ms = 0;
};

/** The door of chapter 0 breaks after this long under fire. */
const DOOR_MS = 2200;

/** The fire on the door lets its light out, and the light has the last words.
 * True on the step that it breaks. */
export const stepDoor = (
  world: World,
  ui: Ui,
  state: LoopState,
  dt: number,
): boolean => {
  if (ui.light.val >= 1 || !touchesDoor(world)) return false;
  ui.light.val = Math.min(1, ui.light.val + (dt * 1000) / DOOR_MS);
  if (ui.light.val < 1) return false;
  sayThen(DOOR_WORDS, ui, state, () => ui.skip.val?.());
  return true;
};

// Run end: the pilot burned their last life or cleared the stage. `close` banks
// the run at once and hands back what opens its last screen, so a quit or a
// restart in the delay still keeps the score. A stage with another after it
// opens the way down (see goDown).
export const handleArcadeEnd = (
  world: World,
  ui: Ui,
  state: LoopState,
  close: (world: World) => () => void,
  told: Told = NO_MEMORY,
) => {
  if (!world.run?.over || state.resetScheduled) return;
  const { story } = told;
  state.resetScheduled = true;
  const show = close(world);
  const last =
    story && world.winner ? lastOf(world.config.run?.stage, told) : null;
  state.wait = {
    ms: last ? LAST_WORDS_DELAY_MS : RESULTS_DELAY_MS,
    run: () => {
      if (world.winner && !nextStage(world))
        sayThen(endingOf(story), ui, state, () => {
          kv.setItem(endingKey(story), "1");
          show();
        });
      else if (last) {
        state.dark = 0;
        sayThen([last], ui, state, show);
      } else show();
    },
  };
};

/** The pilot goes on to the next stage, with the path if one was chosen. */
export const goDown = (
  sim: Sim,
  state: LoopState,
  dispatch: (msg: Msg) => void,
  path: PathId | null = null,
): void => {
  // The page still fades: a second press must not change the choice.
  if (!nextStage(sim.world)) return;
  sim.memory = { ...sim.memory, path };
  dispatch({ kind: "nextStage" });
  endWait(state);
};

/** The stage asks for the path that was chosen on the way down: give it before
 * a card can open. The answer is a message like any other, so a recorded run has
 * it too. */
export const givePath = (
  { world, memory: { path } }: Sim,
  dispatch: (msg: Msg) => void,
): void => {
  if (path && world.run?.offer?.includes(path))
    dispatch({ kind: "pickAugment", id: path });
};

/** Where across the field the view looks, eased: a respawn moves the pilot. */
export const panTo = (
  world: World,
  state: LoopState,
  /** Frames of a 60Hz screen that this frame stands for. */
  beats = 1,
): number => {
  const pilot = world.ships.items.find((s) => s.id === world.controlledShipId);
  if (pilot) {
    const share = Math.min(1, Math.max(0, (pilot.x - ARENA.x0) / ARENA.w));
    state.pan += (share - state.pan) * (1 - 0.85 ** beats);
  }
  return state.pan;
};

// Build this frame's instance buffers from the World and hand them to the GPU
// renderer.
export const buildAndRender = (
  overlay: Overlay,
  renderer: Renderer,
  canvas: HTMLCanvasElement,
  world: World,
  now: number,
  showHp: boolean,
  camera: CameraView,
  detail: number,
  /** 0..1 across the field: which part of it a narrow screen shows. */
  pan = 0.5,
  wreck: Wreck | null = null,
  passage: Passage | null = null,
  shut: number | null = null,
) => {
  // Align the furniture ring to the world being drawn (the sim advances age
  // between renders; this keeps rendered bases/portals/pads on the live orbit).
  setOrbitPhase(world.age);
  // A resize under the pause menu resets the field, and no tick puts it back.
  syncField(world);
  // Where the field lands in the window, and how big a cell is there.
  const vp = fieldViewport(canvas.width, canvas.height, ARENA.seen, ARENA.h);
  // Follow the stage: the field origin is where the window sits, so the camera
  // is that origin in pixels, less the gutter that centres the field. Zero for
  // all-range play, where the origin is 0,0 and the field fills the window.
  const hidden = ARENA.w - ARENA.seen;
  renderer.setCamera(
    (ARENA.x0 + hidden * pan) * vp.scale - vp.offsetX,
    ARENA.y0 * vp.scale - vp.offsetY,
  );
  const frame = overlay.build({
    cellPx: vp.scale,
    now,
    world: withFleeing(inSeenColours(world), pan),
    wreck: wreckBody(world, wreck),
    passage,
    shut,
    showHp,
    detail,
  });
  renderer.render(frame, now / 1000, camera);
};

const punchImpact = (
  state: LoopState,
  now: number,
  hitstopMs: number,
  flash: number,
  shakeAdd: number,
): void => {
  state.hitstopUntil = Math.max(state.hitstopUntil, now + hitstopMs);
  state.flash = Math.max(state.flash, flash);
  state.shake = Math.min(7, state.shake + shakeAdd);
};

/** A dying boss still counts: the kill punch lands when its body bursts. */
const bossStands = (world: World): boolean =>
  world.boss != null && (world.boss.dying ?? 0) < BOSS_BURST_GENS;

/**
 * Detect high-impact scroll events (Break Special, Boss phase break, Boss kill)
 * and trigger brief hitstop + screen-flash + shake punch.
 */
export const detectImpactEvents = (
  world: World,
  state: LoopState,
  now: number,
): boolean => {
  const breakCharge = world.run?.breakCharge ?? 0;
  const bossActive = bossStands(world);
  const bossPhase = world.boss?.phase ?? 0;
  let triggered = false;
  if (state.prevBreakCharge >= BREAK_MAX_CHARGE && breakCharge === 0) {
    punchImpact(state, now, 55, 0.9, 4.5);
    triggered = true;
  }
  // Not an else: a boss can burst on the very step a Break Special fires.
  if (bossActive && state.prevBossActive && bossPhase > state.prevBossPhase) {
    punchImpact(state, now, 60, 1.0, 5.0);
    triggered = true;
  } else if (
    state.prevBossActive &&
    !bossActive &&
    (world.boss != null || world.winner === world.config.run?.playerTeam)
  ) {
    punchImpact(state, now, 90, 1.0, 7.0);
    triggered = true;
  }
  state.prevBreakCharge = breakCharge;
  state.prevBossActive = bossActive;
  state.prevBossPhase = bossPhase;
  return triggered;
};

const syncResetTrackers = (world: World, state: LoopState): void => {
  if (world.age >= state.prevAge) return;
  state.lastBoomId = 0;
  state.prevBreakCharge = world.run?.breakCharge ?? 0;
  state.prevBossActive = world.boss != null;
  state.prevBossPhase = world.boss?.phase ?? 0;
};

// Screen shake + flash: each fresh explosion or Break/Boss impact punches the
// canvas and decays fast. Burst ids are monotonic per match; a reset clears them.
export const updateScreenShake = (
  canvas: HTMLCanvasElement,
  world: World,
  now: number,
  state: LoopState,
  /** Graphics-tier shake multiplier; 0 under prefers-reduced-motion. */
  scale = 1,
  /** Optional haptic hook fired when a fresh explosion punches the screen. */
  onBoom?: () => void,
  beats = 1,
) => {
  syncResetTrackers(world, state);
  state.prevAge = world.age;
  let boomed = detectImpactEvents(world, state, now);
  for (const b of world.bursts.items) {
    if (b.kind === BURST_EXPLOSION && b.id > state.lastBoomId) {
      state.lastBoomId = b.id;
      state.shake = Math.min(7, state.shake + 2.2);
      boomed = true;
    }
  }
  if (boomed && scale > 0) onBoom?.();
  state.shake *= 0.86 ** beats;
  state.flash *= 0.84 ** beats;
  // The decay still runs at full strength so the scale is a pure presentation
  // knob — turning it back up mid-explosion doesn't resurrect an old punch.
  const amp = state.shake * scale;
  canvas.style.transform =
    amp > 0.15
      ? `translate(${Math.sin(now * 0.11) * amp}px, ${Math.cos(now * 0.17) * amp}px)`
      : "";
  const flashAmp = state.flash * scale;
  canvas.style.filter =
    flashAmp > 0.04 ? `brightness(${(1 + flashAmp * 0.65).toFixed(2)})` : "";
};

// The readers build a new object each frame; only a changed one may render.
const put = <T>(s: Signal<T>, next: T) => {
  if (JSON.stringify(next) !== JSON.stringify(s.val)) s.val = next;
};

// Push per-frame world state into the reactive HUD handles.
export const updateHud = (ui: Ui, world: World, best: number, told: Told) => {
  const boss = readBossHud(world, told);
  put(ui.bossHud, boss);
  put(ui.cruise, boss || ui.epilogue.val ? "" : readCruise(world, told));
  put(ui.objective, boss ? null : readObjective(world, told));
  put(ui.teams, readTeams(world));
  put(ui.run, readRunHud(world, best));
  put(ui.cockpit, readCockpit(world));
  ui.controlledShip.val =
    world.ships.items.find((s) => s.id === world.controlledShipId) ?? null;
};

// Track the canvas backing size; when the client box changes, re-derive the grid
// bounds and resize the renderer. Owns its own last-size state so the loop stays
// a one-line call.
export const createResizeSync = (
  renderer: Renderer,
  canvas: HTMLCanvasElement,
) => {
  let lastW = 0;
  let lastH = 0;
  return () => {
    if (canvas.clientWidth === lastW && canvas.clientHeight === lastH) return;
    lastW = canvas.clientWidth;
    lastH = canvas.clientHeight;
    updateGridDimensions(canvas);
    renderer.resize();
  };
};

const RESUME_SLOW_MS = 1800;

/** Takes what a run has put over the scene away. */
export const clearScene = (ui: Ui, state: LoopState): void => {
  ui.banner.val = "";
  ui.epilogue.val = "";
  ui.skip.val = null;
  ui.light.val = 0;
  endWait(state);
};

// The match launchers, sharing the runtime's mutable Sim + loop state. They
// swap in a world and reset the per-match rates; autobattle musters its
// fleet in staggered (stepDeploy), arcade spawns the controlled pilot outright.
export const createStarters = (
  sim: Sim,
  ui: Ui,
  loopState: LoopState,
  recorder: Recorder,
) => {
  const reset = (cfg: MatchConfig) => {
    sim.simRate = cfg.tempo;
    // The HUD toggle overwrites the world's model every frame, so it has to
    // open on the one this format starts with (see syncControlModel).
    ui.directOn.val = sim.world.controlModel === "direct";
    clearScene(ui, loopState);
    ui.chromeHidden.val = false;
    loopState.best = bestScore(sim.world);
  };
  const startMatch = (cfg: MatchConfig) => {
    recorder.stop();
    sim.world = initWorld(Date.now(), { ...cfg, initialShips: 0 });
    sim.memory = NO_MEMORY;
    sim.reinforceRate = cfg.reinforceRate;
    reset(cfg);
    loopState.deployRemaining = cfg.initialShips;
    loopState.deployTimer = DEPLOY_INTERVAL_S;
  };
  const fly = (run: SavedRun) => {
    const { world } = run;
    recorder.begin(run);
    sim.world = world;
    // Another build may have kept less.
    sim.memory = { ...NO_MEMORY, ...run.memory };
    sim.reinforceRate = 0;
    reset(world.config);
    loopState.deployRemaining = 0;
    loopState.deployTimer = 0;
  };
  const startArcadeMatch = (
    cfg: MatchConfig,
    // Nobody fell in the arena or in the daily run: they have no stage.
    memory = cfg.run?.stage ? memoryAfter(lastFlight()) : NO_MEMORY,
  ) => {
    const seed = cfg.run?.daily ?? Date.now();
    fly({ world: initArcadeWorld(seed, cfg), launched: cfg, memory });
  };
  const startChapter = (cfg: MatchConfig, path: PathId | null = null) => {
    const memory = { ...memoryOf(chapterOn(cfg.run?.stage)), path };
    fly({ world: chapterWorld(cfg), launched: cfg, memory });
  };
  /** Fly a kept run on, slowly at first: it can open in the middle of a fight. */
  const resumeRun = (run: SavedRun) => {
    fly(run);
    loopState.prevAge = Number.POSITIVE_INFINITY; // forget the last world's blasts
    loopState.slowUntil = performance.now() + RESUME_SLOW_MS;
    loopState.slowRate = 0.25;
  };
  /** Chapter 0, and then `goOn`. No run: nothing of it is recorded or kept. */
  const startZero = (goOn: () => void) => {
    recorder.stop();
    const cfg = buildRunConfig("fighter", "normal", "stage", STAGE_ZERO);
    sim.world = initArcadeWorld(Date.now(), cfg);
    sim.memory = NO_MEMORY;
    sim.reinforceRate = 0;
    reset(cfg);
    loopState.deployRemaining = 0;
    ui.skip.val = () => {
      keepZero();
      goOn();
    };
  };
  return {
    ...{ startMatch, startArcadeMatch, startChapter, startZero, resumeRun },
  };
};
