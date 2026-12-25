// Runtime shell bootstrap: owns the canvas, GPU init, and the fixed-timestep
// loop that ports the pure World into the renderer. The imperative edges live in
// runtime/input.ts (DOM events) and runtime/frame.ts (stepping + render/HUD).

import { createAccumulator, createLoop } from "~/engine/loop";
import { startApp, takeShortcut } from "~/pwa/app";
import { createRenderer, loadCycleTextures, type Renderer } from "~/render/gpu";
import { acquireGpu } from "~/render/gpu-context";
import { createOverlay, type Overlay } from "~/render/overlay";
import {
  createQualityStore,
  detectCaps,
  guessTier,
  type QualityStore,
  stepTier,
} from "~/render/quality";
import { createGovernor, type Governor } from "~/render/quality-governor";
import { type Audio, createAudio, type Scene } from "~/runtime/audio";
import {
  buildAndRender,
  createResizeSync,
  createStarters,
  handleArcadeEnd,
  handleFlipBanner,
  handleMatchEnd,
  initLoopState,
  type Sim,
  stepDeploy,
  stepSimulation,
  syncControlModel,
  updateHud,
  updateScreenShake,
} from "~/runtime/frame";
import { createGamepadPoller } from "~/runtime/gamepad";
import { updateGridDimensions, wireInput } from "~/runtime/input";
import { createSession, type Session } from "~/runtime/session";
import { type Lobby, mountArcadeLobby } from "~/ui/arcade-lobby";
import { type AugmentOffer, mountAugmentOffer } from "~/ui/augmentOffer";
import { isTouchPrimary, mountMobileControls } from "~/ui/mobileControls";
import { createPadNav } from "~/ui/padNav";
import { inputMode, notePad, padInUse, watchInputMode } from "~/ui/padPrompts";
import { mountPauseMenu, type PauseMenu } from "~/ui/pauseMenu";
import { mountSettings } from "~/ui/settings";
import { mountSetup, type Setup } from "~/ui/setup";
import { rgbCss } from "~/ui/shipStats";
import { mountUi, type Ui } from "~/ui/ui";
import { mountWelcome, type Welcome } from "~/ui/welcome";
import { DEFAULT_CONFIG } from "~/world/tuning";
import {
  initWorld,
  type MatchConfig,
  type Msg,
  TEAMS,
  update,
  type World,
} from "./world";

// Team colors (0..1 rgb) → CSS strings for the scoreboard.
const TEAM_SWATCHES = TEAMS.map((t) => ({
  name: t.name,
  css: rgbCss(t.rgb),
}));

// The backdrop behind the welcome/setup screens: a lively endless 4-team swarm
// so the title screen shows a dense, colourful fleet flocking the centre core.
const ATTRACT_CONFIG: MatchConfig = {
  teams: 4,
  initialShips: 9,
  reinforceRate: 6,
  tempo: 44,
  reinforceGens: DEFAULT_CONFIG.reinforceGens,
  format: "endless",
};

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;

// Soundtrack scene from game state: pre-game screens → menu bed, a live match →
// battle or arcade. The flip beat (#31) takes the battle bed regardless of the
// run it is inside: act two *is* the all-range game, and the crossfade
// `setScene` already does is the audio half of the gear change — the corridor's
// bed pulls back as the scroll brakes and comes back when it resumes.
const sceneFor = (world: World, inMatch: boolean): Scene =>
  !inMatch ? "menu" : world.flip ? "battle" : world.run ? "arcade" : "battle";

// Acquire the GPU device/context, wire up the "device lost" surface, and build
// the renderer. Split out of `main` purely to keep that function short.
const initGpu = async (
  canvas: HTMLCanvasElement,
  ui: Ui,
  quality: QualityStore,
): Promise<Renderer> => {
  const gpu = await acquireGpu(canvas);
  // Surface a GPU reset (driver crash, tab backgrounded too long) instead of
  // silently freezing the canvas.
  gpu.device.lost.then((info) => {
    if (info.reason !== "destroyed") {
      ui.showError(`GPU device lost: ${info.message || info.reason}`);
    }
  });
  const { textureView, sampler } = await loadCycleTextures(gpu.device);
  return createRenderer(gpu, canvas, textureView, sampler, quality);
};

// Reveal the pre-game screen for the chosen mode + all persistent chrome.
const revealForMode = (
  mode: "arcade" | "autobattle",
  lobby: Lobby,
  setup: ReturnType<typeof mountSetup>,
  ui: Ui,
  codex: ReturnType<typeof wireInput>,
) => {
  (mode === "arcade" ? lobby : setup).show();
  ui.setChromeHidden(false);
  codex.setChromeHidden(false);
};

// Wire the post-init runtime: the world port, the two pre-game screens (gated
// behind the welcome splash), input, and the fixed-timestep loop.
const wireTouchControls = (
  dispatch: (msg: Msg) => void,
  ui: Ui,
  onPause: (paused: boolean) => void,
) =>
  mountMobileControls({
    controlledShip: ui.controlledShip,
    scrollHud: ui.scrollHud,
    onKeys: (k) => dispatch({ kind: "controlKeys", ...k }),
    onAction: (id) => dispatch({ kind: "action", actionId: id }),
    onCycle: (dir) => dispatch({ kind: "cycleTarget", dir }),
    onPause,
  });

// Surface a real pause as an on-screen touch button (no-op on pointer devices)
// and return the loop's "is the sim frozen?" predicate. The codex already pauses
// while open (and has its own opener button); `paused` is a separate freeze.
const wirePause = (
  codex: ReturnType<typeof wireInput>,
  pause: PauseMenu,
  dispatch: (msg: Msg) => void,
  ui: Ui,
): (() => boolean) => {
  const paused = { on: false };
  wireTouchControls(dispatch, ui, (p) => {
    paused.on = p;
  });
  return () => codex.isOpen() || paused.on || pause.isOpen();
};

interface PreGameFlow {
  setup: Setup;
  lobby: Lobby;
  codex: ReturnType<typeof wireInput>;
  /** Desktop ESC pause menu; its `isOpen()` freezes the sim. */
  pause: PauseMenu;
  /** Live welcome splash across remounts; `up` gates game input under it. */
  welcomeRef: { current: Welcome; up: boolean };
  /** True once a mode was chosen and no pre-game dialog is covering the sim. */
  inMatch: () => boolean;
}

// Game input is gated while any full-screen surface covers the sim: the pre-game
// dialogs, the welcome splash (so C can't open the codex over the title), or a
// pending arcade augment offer (so ESC can't raise the pause menu over the
// forced pick).
const chromeGate =
  (setup: Setup, lobby: Lobby, welcomeRef: { up: boolean }, sim: Sim) => () =>
    setup.isOpen() ||
    lobby.isOpen() ||
    welcomeRef.up ||
    sim.world.run?.offer != null;

// Pre-game surfaces and their lifecycle: welcome splash → mode dialog →
// launch. Closing a dialog (✕ / Escape / backdrop) returns to a freshly
// mounted welcome splash (the old one removed itself); the ref keeps the
// render loop pointed at the live splash's camera across remounts.
const wirePreGame = (
  renderer: Renderer,
  dispatch: (msg: Msg) => void,
  ui: Ui,
  sim: Sim,
  audio: Audio,
  session: Session,
  welcome: Welcome,
  startMatch: (config: MatchConfig) => void,
  startArcadeMatch: (config: MatchConfig) => void,
  quality: QualityStore,
  governor: Governor,
): PreGameFlow => {
  const welcomeRef = { current: welcome, up: true };
  let begun = false;
  // Replays the last launch (same starter + config) for the pause-menu
  // Restart; both starters reinit sim.world, so a replay is a true restart.
  let replayLast: (() => void) | null = null;
  const remember =
    (start: (config: MatchConfig) => void) => (config: MatchConfig) => {
      replayLast = () => start(config);
      start(config);
    };
  const onDialogClose = () => {
    begun = false;
    ui.setChromeHidden(true);
    codex.setChromeHidden(true);
    welcomeRef.current = mountWelcome();
    welcomeRef.up = true;
    wireBegun(welcomeRef.current);
  };
  const dialogOpts = { startHidden: true, onClose: onDialogClose };
  const setup = mountSetup(remember(startMatch), dialogOpts);
  const lobby = mountArcadeLobby(remember(startArcadeMatch), dialogOpts);
  // ESC pause menu; Restart replays the last launch, quitting to title reuses
  // the dialog-close flow (back to the welcome splash).
  const pause = mountPauseMenu({
    onRestart: () => replayLast?.(),
    onQuit: onDialogClose,
    onCodex: () => codex.toggle(),
    audio,
    quality,
    frameMs: () => governor.frameMs(),
    statusOn: ui.statusOn,
  });
  const codex = wireInput(
    canvas,
    renderer,
    dispatch,
    ui,
    () => sim.world,
    chromeGate(setup, lobby, welcomeRef, sim),
    audio,
    pause,
  );
  // Keep the welcome splash clean; reveal all chrome together on launch.
  codex.setChromeHidden(true);
  // The welcome CTA is the first user gesture — the only moment the browser
  // lets us start the AudioContext.
  const wireBegun = (w: Welcome) =>
    w.begun.then((mode) => {
      begun = true;
      welcomeRef.up = false;
      session.begin();
      revealForMode(mode, lobby, setup, ui, codex);
    });
  wireBegun(welcome);
  return {
    setup,
    lobby,
    codex,
    pause,
    welcomeRef,
    inMatch: () => begun && !setup.isOpen() && !lobby.isOpen(),
  };
};

// Feed the last frame's time to the governor and let it walk the auto tier one
// step. `setAutoTier` is a no-op unless the player left the mode on "auto", so
// a manual pick simply stops this having any effect.
const adaptQuality = (
  quality: QualityStore,
  governor: Governor,
  dt: number,
) => {
  const verdict = governor.sample(dt * 1000, quality.belowStart());
  if (verdict === "hold") return;
  quality.setAutoTier(stepTier(quality.tier(), verdict === "up" ? 1 : -1));
};

// The two surfaces that freeze a live match: the pause menu (together with the
// codex and the mobile pause button, via `wirePause`) and a pending arcade
// augment offer. Returns the offer's dialog handle plus the single predicate
// the loop asks before advancing anything.
const wireFreeze = (
  flow: PreGameFlow,
  dispatch: (msg: Msg) => void,
  ui: Ui,
  sim: Sim,
) => {
  const augmentOffer = mountAugmentOffer((id) =>
    dispatch({ kind: "pickAugment", id }),
  );
  const pausedBase = wirePause(flow.codex, flow.pause, dispatch, ui);
  return {
    augmentOffer,
    isPaused: () => pausedBase() || sim.world.run?.offer != null,
  };
};

const wireGamepad = (
  flow: PreGameFlow,
  dispatch: (msg: Msg) => void,
  sim: Sim,
  ui: Ui,
  session: Session,
  isPaused: () => boolean,
  pauseMatch: () => void,
) => {
  watchInputMode();
  return createGamepadPoller({
    dispatch,
    getWorld: () => sim.world,
    isMenuOpen: chromeGate(flow.setup, flow.lobby, flow.welcomeRef, sim),
    isPaused,
    pause: flow.pause,
    codex: flow.codex,
    onToggleDirect: () => {
      ui.directOn.val = !ui.directOn.val;
    },
    menu: createPadNav(padInUse),
    onUse: (id) => {
      notePad(id);
      session.wake();
    },
    // A flat battery must not cost a ship.
    onLost: () => {
      if (!padInUse()) return;
      inputMode.val = "keys";
      pauseMatch();
    },
  });
};

interface LiveCtx {
  sim: Sim;
  dispatch: (msg: Msg) => void;
  advanceSim: (dt: number) => number;
  loopState: ReturnType<typeof initLoopState>;
  ui: Ui;
  flow: PreGameFlow;
  quality: QualityStore;
  governor: Governor;
}

const stepLive = (c: LiveCtx, dt: number, now: number) => {
  adaptQuality(c.quality, c.governor, dt);
  syncControlModel(c.dispatch, c.sim.world, c.ui.directOn.val);
  stepDeploy(c.dispatch, dt, c.loopState);
  const reinforceRate =
    c.loopState.deployRemaining > 0 ? 0 : c.sim.reinforceRate;
  stepSimulation(c.advanceSim, c.dispatch, dt, now, reinforceRate, c.loopState);
  if (c.sim.world.run)
    handleArcadeEnd(c.sim.world, c.ui, c.loopState, c.flow.lobby, c.dispatch);
  else handleMatchEnd(c.sim.world, c.ui, c.loopState, c.flow.setup);
};

type Pad = { rumble: (s: number, w: number, ms: number) => void };

// A blast is felt in the hand that plays: on the pad, or on a phone. The battle
// behind the title screen is not the player's, so it is not felt.
const rumble = (pad: Pad, shake: number, inMatch: boolean) => {
  if (!inMatch) return;
  if (padInUse()) pad.rumble(0.35 * shake, 0.2 * shake, 90);
  else if (shake > 0 && isTouchPrimary())
    navigator.vibrate?.(Math.round(30 * shake));
};

const presentFrame = (
  c: LiveCtx,
  renderer: Renderer,
  overlay: Overlay,
  audio: Audio,
  augmentOffer: AugmentOffer,
  gamepad: Pad,
  now: number,
) => {
  const gfx = c.quality.settings();
  buildAndRender(
    overlay,
    renderer,
    canvas,
    c.sim.world,
    now,
    c.ui.hpOn.val,
    c.flow.welcomeRef.current.camera,
    gfx.detail,
  );
  updateScreenShake(canvas, c.sim.world, now, c.loopState, gfx.shake, () =>
    rumble(gamepad, gfx.shake, c.flow.inMatch()),
  );
  updateHud(c.ui, c.sim.world);
  handleFlipBanner(c.sim.world, c.ui, c.loopState);
  augmentOffer.sync(c.sim.world.run?.offer ?? null);
  audio.setScene(sceneFor(c.sim.world, c.flow.inMatch()));
  audio.frame(c.sim.world, now);
};

const startRuntime = (
  renderer: Renderer,
  overlay: Overlay,
  ui: Ui,
  welcome: Welcome,
  sim: Sim,
  audio: Audio,
  quality: QualityStore,
  governor: Governor,
) => {
  // The single port from the pure world into the runtime: swap in the next world.
  const dispatch = (msg: Msg) => {
    sim.world = update(msg, sim.world);
  };
  const advanceSim = createAccumulator(() => sim.simRate);
  const loopState = initLoopState();
  const { startMatch, startArcadeMatch } = createStarters(sim, ui, loopState);

  const pauseMatch = () => {
    if (flow.inMatch() && !isPaused()) flow.pause.open();
  };
  const session = createSession({ audio, onHide: pauseMatch });
  const flow = wirePreGame(
    renderer,
    dispatch,
    ui,
    sim,
    audio,
    session,
    welcome,
    startMatch,
    startArcadeMatch,
    quality,
    governor,
  );
  const { augmentOffer, isPaused } = wireFreeze(flow, dispatch, ui, sim);
  const gamepad = wireGamepad(
    flow,
    dispatch,
    sim,
    ui,
    session,
    isPaused,
    pauseMatch,
  );
  const live: LiveCtx = {
    sim,
    dispatch,
    advanceSim,
    loopState,
    ui,
    flow,
    quality,
    governor,
  };
  const syncCanvasSize = createResizeSync(renderer, canvas);
  const loop = createLoop((dt, now) => {
    syncCanvasSize();
    // Poll gamepad every frame (even while paused): it also drives the menus.
    gamepad.poll(now);
    session.sync(flow.inMatch() && !isPaused());
    if (!isPaused()) stepLive(live, dt, now);
    presentFrame(live, renderer, overlay, audio, augmentOffer, gamepad, now);
  });
  loop.start();
};

const main = async () => {
  // Show the title screen immediately — it also masks the GPU init latency and
  // directs the composite camera over the live attract scene behind it.
  startApp(typeof __BUILD__ !== "undefined");
  const welcome = mountWelcome();
  const overlay = createOverlay();
  const audio = createAudio();
  // Open on a tier guessed from cheap device signals; in "auto" the governor
  // corrects that within a few seconds of real frames.
  const quality = createQualityStore(guessTier(detectCaps()));
  const governor = createGovernor();
  quality.subscribe(() => governor.settle());
  // Placeholder attract world on the default grid; rebuilt on the real grid
  // once GPU init settles the client layout (below).
  const sim: Sim = {
    world: initWorld(Date.now(), ATTRACT_CONFIG),
    simRate: ATTRACT_CONFIG.tempo,
    reinforceRate: ATTRACT_CONFIG.reinforceRate,
  };
  const ui = mountUi({
    teams: TEAM_SWATCHES,
    onTempo: (v) => {
      sim.simRate = v;
    },
    onReinforce: (v) => {
      sim.reinforceRate = v;
    },
  });
  ui.setChromeHidden(true); // keep the welcome splash clean; revealed on launch
  mountSettings({
    audio,
    quality,
    frameMs: () => governor.frameMs(),
    statusOn: ui.statusOn,
  });

  try {
    const renderer = await initGpu(canvas, ui, quality);
    // GPU init done → the browser has settled the client layout sizing.
    updateGridDimensions(canvas);
    sim.world = initWorld(Date.now(), ATTRACT_CONFIG);
    startRuntime(renderer, overlay, ui, welcome, sim, audio, quality, governor);
    const shortcut = takeShortcut();
    if (shortcut) welcome.begin(shortcut);
  } catch (e: unknown) {
    ui.showError(
      e instanceof Error
        ? `${e.message} — try Chrome/Edge 113+, or Safari 18+ with WebGPU enabled.`
        : String(e),
    );
  }
};

void main();
