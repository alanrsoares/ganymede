// Runtime shell bootstrap: owns the canvas, GPU init, and the fixed-timestep
// loop that ports the pure World into the renderer. The imperative edges live in
// runtime/input.ts (DOM events) and runtime/frame.ts (stepping + render/HUD).

import { createAccumulator, createLoop } from "~/engine/loop";
import { checkForUpdate, startApp, takeShortcut } from "~/pwa/app";
import { createRenderer, loadCycleTextures, type Renderer } from "~/render/gpu";
import { acquireGpu } from "~/render/gpu-context";
import { createLastingRenderer, type LastingRenderer } from "~/render/lasting";
import { createOverlay, type Overlay } from "~/render/overlay";
import { setSafeColours } from "~/render/palette";
import { passageWorld } from "~/render/passage";
import {
  createQualityStore,
  detectCaps,
  guessTier,
  type QualityStore,
  stepTier,
} from "~/render/quality";
import { createGovernor, type Governor } from "~/render/quality-governor";
import { fieldViewport, worldToScreen } from "~/render/view";
import { type Audio, createAudio } from "~/runtime/audio";
import { type Curtain, createCurtain } from "~/runtime/cast";
import { asksPath, chapterStart, chapterToAsk } from "~/runtime/chapter";
import {
  buildAndRender,
  clearScene,
  createResizeSync,
  createStarters,
  givePath,
  goDown,
  handleArcadeEnd,
  handleMatchEnd,
  initLoopState,
  panTo,
  type Sim,
  skipLine,
  stepDark,
  stepDeploy,
  stepDoor,
  stepShut,
  stepSimulation,
  stepWait,
  syncControlModel,
  updateHud,
  updateScreenShake,
} from "~/runtime/frame";
import { createGamepadPoller } from "~/runtime/gamepad";
import { updateGridDimensions, wireInput } from "~/runtime/input";
import { createJuice, type Juice } from "~/runtime/juice";
import { lostFlight } from "~/runtime/lastFlight";
import { NO_MEMORY, remember } from "~/runtime/marks";
import { sceneFor } from "~/runtime/music";
import {
  skipPassage,
  startPassage,
  stepPassage,
  watchSkips,
} from "~/runtime/passage";
import { createRecorder, type Recorder } from "~/runtime/replay";
import {
  type ClearedStage,
  clearedStage,
  closeRun,
  handOver,
} from "~/runtime/report";
import { clearRun, loadRun, saveRun } from "~/runtime/savedRun";
import { createSession, type Session } from "~/runtime/session";
import {
  flyTitle,
  hushed,
  isTitle,
  TITLE_TEMPO,
  titleWorld,
  watchBoss,
} from "~/runtime/title";
import { goneDark, wreckClip } from "~/runtime/wreck";
import { chapterOn, chapterRun, reach } from "~/story/relay";
import { isZero, unharmed, zeroIsDue } from "~/story/zero";
import { type Lobby, mountArcadeLobby } from "~/ui/arcade-lobby";
import { type AugmentOffer, mountAugmentOffer } from "~/ui/augmentOffer";
import { createCoach } from "~/ui/coach";
import { type ControlsMenu, mountControls } from "~/ui/controls";
import { createAnnouncer, createFeatQueue, type FeatQueue } from "~/ui/events";
import type { Feat } from "~/ui/feats";
import { lineFor, NEXT_ORDER, saidNow } from "~/ui/lines";
import { createLoader } from "~/ui/loader";
import { createMemoLog } from "~/ui/memos";
import { isTouchPrimary, mountMobileControls } from "~/ui/mobileControls";
import { createOpening, type Opening } from "~/ui/opening";
import { createPadNav } from "~/ui/padNav";
import { inputMode, notePad, padInUse, watchInputMode } from "~/ui/padPrompts";
import { mountPauseMenu, type PauseMenu } from "~/ui/pauseMenu";
import { mountPops } from "~/ui/pops";
import { mountResults, type Results } from "~/ui/results";
import { seeThrough } from "~/ui/seeThrough";
import { mountSettings } from "~/ui/settings";
import { mountSetup, type Setup } from "~/ui/setup";
import { mountStoryMode } from "~/ui/storyMode";
import { trialOf } from "~/ui/trialCard";
import { mountUi, type Ui } from "~/ui/ui";
import { wireUiSound } from "~/ui/uiSound";
import { mountWayDown, type WayDown } from "~/ui/wayDown";
import { mountWelcome, type Welcome } from "~/ui/welcome";
import { DEFAULT_CONFIG } from "~/world/tuning";
import {
  ARENA,
  initWorld,
  type MatchConfig,
  type Msg,
  nextStage,
  type PathId,
  type StageScript,
  update,
  type World,
} from "./world";

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;

// Acquire the GPU device/context and build the renderer, again if the device is
// ever lost (driver crash, tab backgrounded too long).
const initGpu = (
  canvas: HTMLCanvasElement,
  ui: Ui,
  quality: QualityStore,
): Promise<LastingRenderer> =>
  createLastingRenderer({
    build: async () => {
      const gpu = await acquireGpu(canvas);
      const { textureView, sampler } = await loadCycleTextures(gpu.device);
      return {
        renderer: createRenderer(gpu, canvas, textureView, sampler, quality),
        lost: gpu.device.lost,
      };
    },
    onFail: () =>
      ui.showError("The graphics driver stopped. Reload the game to go on."),
  });

// Reveal the pre-game screen for the chosen mode.
const revealForMode = (
  mode: "arcade" | "autobattle",
  lobby: Lobby,
  setup: ReturnType<typeof mountSetup>,
) => {
  (mode === "arcade" ? lobby : setup).show();
};

const wireTouchControls = (dispatch: (msg: Msg) => void, ui: Ui) =>
  mountMobileControls({
    controlledShip: ui.controlledShip,
    cockpit: ui.cockpit,
    onKeys: (k) =>
      dispatch({
        kind: "controlKeys",
        up: false,
        down: false,
        left: false,
        right: false,
        ...k,
      }),
    onAction: (id) => dispatch({ kind: "action", actionId: id }),
    onCycle: (dir) => dispatch({ kind: "cycleTarget", dir }),
  });

/** What the wires below share. */
interface Core {
  controls: ControlsMenu;
  renderer: LastingRenderer;
  overlay: Overlay;
  ui: Ui;
  sim: Sim;
  audio: Audio;
  quality: QualityStore;
  governor: Governor;
  curtain: Curtain;
  opening: Opening;
}

interface Runtime extends Core {
  /** The single port from the pure world into the runtime. */
  dispatch: (msg: Msg) => void;
  loopState: ReturnType<typeof initLoopState>;
  recorder: Recorder;
  /** A growth offer is on screen, past the beat of the wave that earned it. */
  offerUp: () => boolean;
}

interface PreGameFlow {
  setup: Setup;
  lobby: Lobby;
  results: Results;
  wayDown: WayDown;
  codex: ReturnType<typeof wireInput>;
  /** Desktop ESC pause menu; its `isOpen()` freezes the sim. */
  pause: PauseMenu;
  /** True while a menu, the title or an offer covers the sim. */
  covered: () => boolean;
  /** Live welcome splash across remounts; `up` gates game input under it. */
  welcomeRef: { current: Welcome; up: boolean };
  /** Keep the run in progress for later. Does nothing when there is none. */
  keepRun: () => void;
  /** The stage that the run in progress began in. */
  startedIn: () => StageScript | undefined;
  /** True once a mode was chosen and no pre-game dialog is covering the sim. */
  inMatch: () => boolean;
  looksAt: () => "menu" | "match" | "results";
}

// Game input is gated while any full-screen surface covers the sim: the pre-game
// dialogs, the welcome splash (so C can't open the codex over the title), or a
// pending arcade augment offer (so ESC can't raise the pause menu over the
// forced pick).
const chromeGate =
  (
    screens: readonly { isOpen: () => boolean }[],
    welcomeRef: { up: boolean },
    offerUp: () => boolean,
  ) =>
  () =>
    welcomeRef.up || offerUp() || screens.some((s) => s.isOpen());

// What starts a match, and what a later restart or save needs to know of it.
const wireLaunches = (
  rt: Runtime,
  starters: ReturnType<typeof createStarters>,
  quit: () => void,
  askPath: (chapter: number) => void,
) => {
  // Replays the last launch (same starter + config) for Restart and Fly again;
  // both starters reinit sim.world, so a replay is a true restart.
  let replayLast: (() => void) | null = null;
  let launched: MatchConfig | null = null;
  const again = () => replayLast?.();
  const withoutCruise = (config: MatchConfig): MatchConfig =>
    config.run?.stage?.cruise
      ? { ...config, run: { ...config.run, skipCruise: true } }
      : config;
  const launch = (
    start: (config: MatchConfig) => void,
    config: MatchConfig,
  ) => {
    // A retry drops straight into the fight instead of replaying a silent cruise.
    // In chapter 0 that fight is still to come, and a chapter that is won is
    // flown again from its start.
    replayLast = () => {
      const { world, memory } = rt.sim;
      const whole = isZero(world) || (memory.story && world.winner !== null);
      start(whole ? config : withoutCruise(config));
    };
    launched = config;
  };
  const remember =
    (start: (config: MatchConfig) => void) => (config: MatchConfig) => {
      launch(start, config);
      start(config);
    };
  /** The first run into stage 1 comes after chapter 0. */
  const startRun = (config: MatchConfig) => {
    const go = () => {
      rt.audio.hush();
      starters.startArcadeMatch(config);
    };
    if (zeroIsDue(config)) starters.startZero(go);
    else starters.startArcadeMatch(config);
  };
  const resumeRun = () => {
    const saved = loadRun();
    if (!saved) return quit();
    const chapter = chapterToAsk(saved);
    if (chapter !== null) return askPath(chapter);
    const { story, path } = saved.memory ?? {};
    launch(
      story
        ? (config) => starters.startChapter(config, path)
        : starters.startArcadeMatch,
      saved.launched,
    );
    starters.resumeRun(saved);
  };
  const keepRun = () => {
    const { world, memory } = rt.sim;
    if (!launched || isTitle(world) || isZero(world)) return;
    const next = memory.story ? nextStage(world) : null;
    saveRun(next ? chapterStart(next, world) : { world, launched, memory });
  };
  const startedIn = () => launched?.run?.stage;
  /** The same pilot again, but down from this stage. */
  const goFrom = (stage: StageScript) => {
    if (!launched?.run) return;
    const run = { ...launched.run, stage };
    remember(startRun)({ ...launched, run });
  };
  return { again, remember, startRun, resumeRun, keepRun, startedIn, goFrom };
};

/** What starts a chapter of the story, from its menu or from the page before it. */
const wireStory = (
  { sim, audio, loopState, dispatch }: Runtime,
  starters: ReturnType<typeof createStarters>,
  remember: ReturnType<typeof wireLaunches>["remember"],
  quit: () => void,
  askPath: (chapter: number) => void,
) => {
  /** With `first`, chapter 0 comes before it. */
  const startChapter = (
    chapter: number,
    first = false,
    path: PathId | null = null,
  ) => {
    const go = () => {
      audio.hush();
      // A retry keeps the path that was chosen on the page.
      remember((config) => starters.startChapter(config, path))(
        chapterRun(chapter),
      );
    };
    if (first) starters.startZero(go);
    else go();
  };
  const goOn = ({ relay, next }: ClearedStage, path?: PathId) => {
    if (relay) startChapter(chapterOn(next), false, path);
    else goDown(sim, loopState, dispatch, path);
  };
  const story = mountStoryMode({
    onChapter: (chapter, first) =>
      !first && asksPath(chapter)
        ? askPath(chapter)
        : startChapter(chapter, first),
    onClose: quit,
  });
  return { story, goOn };
};

/** Hand the player the file of this run. scripts/replay.ts flies it again. */
const saveRecording = ({ recorder, sim }: Runtime) => {
  const text = recorder.recording(sim.world);
  if (!text) return;
  const link = document.createElement("a");
  const file = new Blob([text], { type: "application/json" });
  link.href = URL.createObjectURL(file);
  link.download = `ganymede-run-${Date.now()}.json`;
  link.click();
  // Safari reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};

const mountPause = (
  rt: Runtime,
  again: () => void,
  quit: () => void,
  onCodex: () => void,
) =>
  mountPauseMenu({
    onRestart: again,
    onQuit: quit,
    keepsRun: () =>
      !isZero(rt.sim.world) &&
      (rt.sim.world.run?.over === false || nextStage(rt.sim.world) !== null),
    onSaveRecording: () => saveRecording(rt),
    onCodex,
    onControls: rt.controls.open,
    audio: rt.audio,
    quality: rt.quality,
    frameMs: () => rt.governor.frameMs(),
    hud: rt.ui,
    chromeHidden: rt.ui.chromeHidden,
  });

/** The page between two pilots: no feats, one recorder and no number three. */
const showRelay = (
  wayDown: WayDown,
  audio: Runtime["audio"],
  cleared: ClearedStage,
) => {
  wayDown.show(cleared, [], null);
  audio.recall(NEXT_ORDER);
};

// Every full-screen surface of the game. `quit` leads back to the title from
// all of them.
const mountScreens = (
  rt: Runtime,
  welcomeRef: { up: boolean },
  starters: ReturnType<typeof createStarters>,
  quit: () => void,
) => {
  const askPath = (chapter: number) =>
    showRelay(wayDown, rt.audio, handOver(chapter));
  const { again, remember, startRun, goFrom, ...launches } = wireLaunches(
    rt,
    starters,
    quit,
    askPath,
  );
  const dialogOpts = { startHidden: true, onClose: quit };
  const setup = mountSetup(remember(starters.startMatch), dialogOpts);
  const lobby = mountArcadeLobby(remember(startRun), {
    ...dialogOpts,
    onCodex: (hull) => codex.showPilot(hull),
  });
  const { story, goOn } = wireStory(rt, starters, remember, quit, askPath);
  const results = mountResults({
    onAgain: again,
    onFrom: goFrom,
    onLobby: () => (rt.sim.memory.story ? story : lobby).show(),
    onQuit: quit,
    audio: rt.audio,
  });
  const wayDown = mountWayDown({
    onGo: (from, path) => {
      goOn(from, path);
      // Now, not at the next pause: the curtain can hide that one.
      launches.keepRun();
    },
    onLeave: quit, // the page froze the match, and that kept the run
  });
  const covered = chromeGate(
    [setup, lobby, story, results, wayDown],
    welcomeRef,
    rt.offerUp,
  );
  const pause = mountPause(rt, again, quit, () => codex.toggle());
  const codex = wireInput(
    canvas,
    rt.renderer,
    rt.dispatch,
    rt.ui,
    () => rt.sim.world,
    covered,
    rt.audio,
    pause,
    rt.controls,
  );
  return {
    ...{ setup, lobby, story, results, wayDown, pause, codex, covered },
    ...launches,
  };
};

/** Put the scene of the title back, whatever was flying. */
const showTitle = ({ sim, ui, loopState, recorder }: Runtime) => {
  if (isTitle(sim.world)) return;
  checkForUpdate();
  recorder.stop();
  sim.world = titleWorld(Date.now(), lostFlight());
  sim.simRate = TITLE_TEMPO;
  clearScene(ui, loopState);
};

// Pre-game surfaces and their lifecycle: welcome splash → mode dialog →
// launch. Closing a dialog (✕ / Escape / backdrop) returns to a freshly
// mounted welcome splash (the old one removed itself); the ref keeps the
// render loop pointed at the live splash's camera across remounts.
const wirePreGame = (
  rt: Runtime,
  session: Session,
  welcome: Welcome,
): PreGameFlow => {
  const { ui, sim } = rt;
  const starters = createStarters(sim, ui, rt.loopState, rt.recorder);
  const welcomeRef = { current: welcome, up: true };
  let begun = false;
  const screens = mountScreens(rt, welcomeRef, starters, () => {
    begun = false;
    ui.chromeHidden.val = true;
    showTitle(rt);
    welcomeRef.current = mountWelcome();
    welcomeRef.up = true;
    wireBegun(welcomeRef.current);
  });
  const { setup, lobby, story, results } = screens;
  // The welcome CTA is a user gesture, so the browser lets the sound start here,
  // if the press that ended the opening did not start it.
  const wireBegun = (w: Welcome) =>
    w.begun.then((mode) => {
      begun = true;
      welcomeRef.up = false;
      session.begin();
      if (mode === "resume") screens.resumeRun();
      else if (mode === "story") story.show();
      else revealForMode(mode, lobby, setup);
    });
  wireBegun(welcome);
  const inMatch = () =>
    begun && ![setup, lobby, story, results].some((s) => s.isOpen());
  return {
    ...screens,
    welcomeRef,
    inMatch,
    looksAt: () =>
      // The page before a chapter can open over the title.
      inMatch() && !isTitle(sim.world)
        ? "match"
        : results.isOpen()
          ? "results"
          : "menu",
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
  const verdict = governor.sample(
    dt * 1000,
    quality.belowStart(),
    quality.paceMs(),
  );
  if (verdict === "hold") return;
  quality.setAutoTier(stepTier(quality.tier(), verdict === "up" ? 1 : -1));
};

// What freezes a live match: the pause menu, the codex, the page between two
// stages, and a growth offer.
// Returns the offer's dialog handle plus the single predicate the loop asks
// before advancing anything.
const wireFreeze = (rt: Runtime, flow: PreGameFlow) => {
  const augmentOffer = mountAugmentOffer((id) =>
    rt.dispatch({ kind: "pickAugment", id }),
  );
  return {
    augmentOffer,
    isPaused: () =>
      rt.renderer.isDown() ||
      flow.codex.isOpen() ||
      flow.pause.isOpen() ||
      flow.wayDown.isOpen() ||
      rt.offerUp(),
  };
};

const wireGamepad = (
  rt: Runtime,
  flow: PreGameFlow,
  session: Session,
  isPaused: () => boolean,
  pauseMatch: () => void,
  { skip, skipZero }: ReturnType<typeof wireSkips>,
) => {
  watchInputMode();
  return createGamepadPoller({
    dispatch: rt.dispatch,
    getWorld: () => rt.sim.world,
    isMenuOpen: flow.covered,
    isPaused,
    pause: {
      ...flow.pause,
      open: () => {
        if (!skipZero()) flow.pause.open();
      },
    },
    codex: { isOpen: () => flow.codex.isOpen() || rt.controls.isOpen() },
    onToggleDirect: () => {
      rt.ui.directOn.val = !rt.ui.directOn.val;
    },
    menu: createPadNav(padInUse),
    onUse: (id) => {
      notePad(id);
      session.wake();
    },
    cover: (pressed) => rt.opening.takesPad(pressed) || (pressed && skip()),
    // A flat battery must not cost a ship.
    onLost: () => {
      if (!padInUse()) return;
      inputMode.val = "keys";
      pauseMatch();
    },
  });
};

interface LiveCtx extends Runtime {
  advanceSim: (dt: number) => number;
  flow: PreGameFlow;
  juice: Juice;
  toasts: FeatQueue;
  coach: ReturnType<typeof createCoach>;
  noteMemo: ReturnType<typeof createMemoLog>;
}

const hands = () =>
  inputMode.val === "keys" && isTouchPrimary() ? "touch" : inputMode.val;

// Bank the run now; open its results once the last blast has played out. A run
// that goes on has nothing to bank: it goes down, and the page opens there. The
// next boss is built behind the page, which hides the frames that it costs.
const closeAndShow = (c: LiveCtx) => (world: World) => {
  const { memory } = c.sim;
  const cleared = clearedStage(world, memory);
  if (cleared?.relay) reach(chapterOn(cleared.next));
  if (cleared)
    return () => {
      // The page keeps the run too, but a phone can end the app before it.
      c.flow.keepRun();
      const open = (next: World) => {
        const feats = c.toasts.take();
        if (memory.story) showRelay(c.flow.wayDown, c.audio, cleared);
        else c.flow.wayDown.show(cleared, feats, trialOf(world, c.audio));
        void c.curtain.prepare(next);
      };
      // The pilot of a chapter stays, so nobody flies down.
      startPassage(c.loopState, c.sim.world, open, memory.story || undefined);
    };
  const report = closeRun(world, c.flow.startedIn(), memory);
  clearRun();
  return () => {
    if (!c.flow.inMatch()) return;
    c.flow.pause.close();
    c.toasts.take(); // the results say them
    c.flow.results.show(report, c.juice.feats());
  };
};

/** What comes after the last tick of a run. */
const stepEnd = ({ loopState, audio }: LiveCtx, dt: number) => {
  stepWait(loopState, dt);
  stepDark(loopState, dt);
  if (stepShut(loopState, dt)) audio.chime("gate");
};

const stepZero = ({ sim, ui, loopState, audio }: LiveCtx, dt: number) => {
  sim.world = unharmed(sim.world);
  if (stepDoor(sim.world, ui, loopState, dt)) audio.chime("gate");
};

/** What ends chapter 0, a run or a match. */
const stepResult = (c: LiveCtx, dt: number) => {
  const { world } = c.sim;
  if (isZero(world)) stepZero(c, dt);
  else if (world.run)
    handleArcadeEnd(world, c.ui, c.loopState, closeAndShow(c), c.sim.memory);
  else handleMatchEnd(world, c.ui, c.loopState, c.flow.setup);
};

const stepLive = (c: LiveCtx, dt: number, now: number) => {
  adaptQuality(c.quality, c.governor, dt);
  if (isTitle(c.sim.world)) {
    for (let steps = c.advanceSim(dt); steps > 0; steps--)
      c.sim.world = flyTitle(c.sim.world, now);
    return;
  }
  stepEnd(c, dt);
  if (stepPassage(c.loopState, dt)) return;
  syncControlModel(c.dispatch, c.sim.world, c.ui.directOn.val);
  stepDeploy(c.dispatch, dt, c.loopState);
  const reinforceRate =
    c.loopState.deployRemaining > 0 ? 0 : c.sim.reinforceRate;
  // A frame limit puts more steps in a frame. A tick applies some rules once,
  // a hit among them, so each step then needs a tick of its own.
  stepSimulation(
    c.advanceSim,
    c.dispatch,
    dt,
    now,
    reinforceRate,
    c.loopState,
    c.quality.paceMs() ? 1 : undefined,
  );
  givePath(c.sim, c.dispatch);
  // On a phone a feat takes the place of the hint, which waits for it.
  c.ui.hint.val =
    hands() === "touch" && c.ui.feat.val ? "" : c.coach(c.sim.world, hands());
  stepResult(c, dt);
};

type Pad = { rumble: (s: number, w: number, ms: number) => void };

// A blast is felt in the hand that plays: on the pad, or on a phone. The battle
// behind the title screen is not the player's, so it is not felt.
const rumble = (pad: Pad, shake: number, felt: boolean) => {
  if (!felt) return;
  if (padInUse()) pad.rumble(0.35 * shake, 0.2 * shake, 90);
  else if (shake > 0 && isTouchPrimary())
    navigator.vibrate?.(Math.round(30 * shake));
};

/** The world, or its picture on the way down to the next stage. */
const drawScene = (c: LiveCtx, now: number, beats: number) => {
  const { sim, ui, loopState } = c;
  const { passage } = loopState;
  const title = isTitle(sim.world);
  const live =
    loopState.dark === null ? sim.world : goneDark(sim.world, loopState.dark);
  const shown = passage ? passageWorld(passage) : live;
  buildAndRender(
    c.overlay,
    c.renderer,
    canvas,
    shown,
    now,
    ui.hpOn.val && !ui.chromeHidden.val && !ui.epilogue.val && !passage,
    c.flow.welcomeRef.current.camera,
    c.quality.settings().detail,
    panTo(title ? watchBoss(sim.world) : shown, loopState, beats),
    title ? null : sim.memory.wreck,
    passage,
    loopState.shut,
  );
  document.body.toggleAttribute("data-passage", passage !== null);
};

const presentFrame = (
  c: LiveCtx,
  augmentOffer: AugmentOffer,
  gamepad: Pad,
  dt: number,
  now: number,
) => {
  const title = isTitle(c.sim.world);
  const shake = c.ui.shakeOn.val && !title ? c.quality.settings().shake : 0;
  // The pan and the shake ease by frames of a 60Hz screen. A faster screen draws
  // more of them, and a limit fewer, so count the time that went by.
  const beats = dt * 60;
  // First, so a wave cleared on this frame holds its offer back.
  const told = title ? hushed(c.sim.world) : c.sim.world;
  c.juice.frame(told, now, c.loopState.best);
  drawScene(c, now, beats);
  updateScreenShake(
    canvas,
    c.sim.world,
    now,
    c.loopState,
    shake,
    () => rumble(gamepad, shake, c.ui.vibrateOn.val && c.flow.inMatch()),
    beats,
  );
  updateHud(c.ui, told, c.loopState.best, c.sim.memory);
  const flown = c.loopState.passage ? null : c.ui.controlledShip.val;
  seeThrough(flown && fieldToScreen(c.renderer)(flown.x, flown.y));
  augmentOffer.sync(c.offerUp() ? (c.sim.world.run?.offer ?? null) : null);
  c.audio.setScene(sceneFor(c.sim.world, c.flow.looksAt()));
  c.audio.frame(told, now);
  if (c.flow.inMatch()) sayLine(c);
};

/** The epilogue holds the scene, so its lines come from there. */
const sayLine = ({ audio, sim, ui, noteMemo, flow }: LiveCtx) => {
  const { run } = sim.world.config;
  const line = ui.epilogue.val || lineFor(sim.world, sim.memory);
  ui.spoken.val = saidNow(sim.world, sim.memory);
  // Both say lines of their own. The one that is up must not cut them off.
  if (!run || flow.codex.isOpen() || flow.wayDown.speaks()) return;
  audio.say({ line, run });
  if (line) noteMemo(line, run.playerArchetype);
};

/** World cells to CSS pixels: the inverse of the pointer's mapping. */
const fieldToScreen = (renderer: Renderer) => (x: number, y: number) => {
  const { scale } = fieldViewport(
    canvas.width,
    canvas.height,
    ARENA.seen,
    ARENA.h,
  );
  return worldToScreen(
    renderer.view(),
    x * scale,
    y * scale,
    canvas.clientWidth,
    canvas.clientHeight,
  );
};

const wireJuice = (
  { renderer, ui, audio, loopState }: Runtime,
  onFeat: (feat: Feat) => void,
) =>
  createJuice({
    audio,
    state: loopState,
    pops: mountPops(fieldToScreen(renderer)),
    announce: createAnnouncer(ui.callout),
    onFeat,
  });

const createRuntime = (core: Core): Runtime => {
  const { sim } = core;
  const loopState = initLoopState();
  const recorder = createRecorder();
  return {
    ...core,
    loopState,
    recorder,
    dispatch: (msg) => {
      // The fire key and the pad both end up here.
      if (
        msg.kind === "controlKeys" &&
        msg.space &&
        !sim.world.controlKeys.space
      )
        skipLine(core.ui, loopState, sim.memory.story);
      recorder.note(msg);
      const { world: before, memory } = sim;
      sim.world = update(msg, before);
      sim.memory = remember(memory, before, sim.world);
      const clip = wreckClip(memory.wreck, sim.memory.wreck);
      if (clip) core.audio.recall(clip);
    },
    offerUp: () => {
      const run = sim.world.run;
      if (run?.offer == null || run.over || isTitle(sim.world)) return false;
      return performance.now() >= loopState.offerAt;
    },
  };
};

const wireSkips = ({ loopState, ui }: Runtime, isPaused: () => boolean) => {
  const skip = () => !isPaused() && skipPassage(loopState);
  /** Start and Escape pause a run, but they end chapter 0. */
  const skipZero = () => {
    const go = isPaused() ? null : ui.skip.val;
    go?.();
    return go !== null;
  };
  watchSkips(skip);
  watchSkips((e) => (e as KeyboardEvent).key === "Escape" && skipZero());
  return { skip, skipZero };
};

const startRuntime = (core: Core, welcome: Welcome): Session => {
  const { sim, ui, audio } = core;
  const rt = createRuntime(core);
  const pauseMatch = () => {
    if (flow.inMatch() && !isPaused()) flow.pause.open();
  };
  core.renderer.onLost(pauseMatch);
  const session = createSession({
    audio,
    // The app can be closed from here on, and no frame runs before that.
    onHide: () => {
      flow.keepRun();
      pauseMatch();
    },
  });
  const skips = wireSkips(rt, () => isPaused());
  const flow = wirePreGame(rt, session, welcome);
  wireTouchControls(rt.dispatch, ui);
  // A finger or a mouse has no fire key, and the stick is gone by then.
  canvas.addEventListener("pointerdown", () =>
    skipLine(ui, rt.loopState, rt.sim.memory.story),
  );
  const { augmentOffer, isPaused } = wireFreeze(rt, flow);
  const gamepad = wireGamepad(rt, flow, session, isPaused, pauseMatch, skips);
  wireUiSound(audio, (cue) => {
    if (!padInUse() || !ui.vibrateOn.val) return;
    if (cue === "focus") gamepad.rumble(0, 0.15, 25);
    else gamepad.rumble(0.15, 0.35, 45);
  });
  const toasts = createFeatQueue(ui.feat, () => sim.world.run?.over === true);
  const live: LiveCtx = {
    ...rt,
    advanceSim: createAccumulator(() => sim.simRate),
    flow,
    juice: wireJuice(rt, toasts.push),
    toasts,
    coach: createCoach(),
    noteMemo: createMemoLog(),
  };
  const syncCanvasSize = createResizeSync(core.renderer, canvas);
  let wasPaused = false;
  const loop = createLoop((dt, now) => {
    syncCanvasSize();
    // Poll gamepad every frame (even while paused): it also drives the menus.
    gamepad.poll(now);
    if (core.curtain.isDown(sim.world) || core.opening.hides()) return;
    const paused = isPaused();
    if (paused && !wasPaused) flow.keepRun();
    wasPaused = paused;
    session.sync(flow.inMatch() && !paused);
    if (!paused) stepLive(live, dt, now);
    presentFrame(live, augmentOffer, gamepad, dt, now);
  }, core.quality.paceMs);
  loop.start();
  return session;
};

const whyNot = (e: unknown): string =>
  e instanceof Error
    ? `${e.message} — try Chrome/Edge 113+, or Safari 18+ with WebGPU enabled.`
    : String(e);

/** A shortcut of the app goes straight to its mode. Else the opening plays, with
 * the title ready behind it. */
const openTitle = async (
  welcome: Welcome,
  opening: Opening,
  session: Session,
) => {
  const shortcut = takeShortcut();
  if (shortcut) return welcome.begin(shortcut);
  const skip = () => {
    session.hear();
    welcome.stand();
  };
  if (await opening.play(skip)) welcome.enter();
};

const main = async () => {
  const loader = createLoader();
  if (await startApp(typeof __BUILD__ !== "undefined")) return;
  const overlay = createOverlay();
  const audio = createAudio();
  // Open on a tier guessed from cheap device signals; in "auto" the governor
  // corrects that within a few seconds of real frames.
  const quality = createQualityStore(guessTier(detectCaps()));
  const governor = createGovernor();
  quality.subscribe(() => governor.settle());
  // A placeholder: the title's world needs the real grid, which waits for the
  // GPU init to settle the client layout (below).
  const sim: Sim = {
    world: initWorld(Date.now(), DEFAULT_CONFIG),
    memory: NO_MEMORY,
    simRate: TITLE_TEMPO,
    reinforceRate: 0,
  };
  const ui = mountUi({
    onTempo: (v) => {
      sim.simRate = v;
    },
    onReinforce: (v) => {
      sim.reinforceRate = v;
    },
  });
  const paint = () => setSafeColours(ui.safeColoursOn.val);
  paint();
  ui.safeColoursOn.subscribe(paint);
  const controls = mountControls();
  mountSettings({
    audio,
    quality,
    frameMs: () => governor.frameMs(),
    hud: {
      statusOn: ui.statusOn,
      hpOn: ui.hpOn,
      shakeOn: ui.shakeOn,
      vibrateOn: ui.vibrateOn,
      safeColoursOn: ui.safeColoursOn,
    },
    onControls: controls.open,
    shown: ui.chromeHidden,
  });

  try {
    const renderer = await initGpu(canvas, ui, quality);
    // GPU init done → the browser has settled the client layout sizing.
    updateGridDimensions(canvas);
    sim.world = titleWorld(Date.now(), lostFlight());
    const curtain = createCurtain(renderer, loader);
    await curtain.raise(sim.world);
    // Not before: a title that can not answer yet looks broken.
    const welcome = mountWelcome();
    const opening = createOpening();
    const session = startRuntime(
      {
        ...{ controls, renderer, overlay, ui, sim, audio },
        ...{ quality, governor, curtain, opening },
      },
      welcome,
    );
    await openTitle(welcome, opening, session);
  } catch (e: unknown) {
    ui.showError(whyNot(e));
  } finally {
    loader.done();
  }
};

void main();
