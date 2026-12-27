// Input edge: pointer/keyboard/resize wiring from DOM events into the pure
// World via a single `dispatch` port. Owns the ship-pick hit-test and the live
// grid-dimension sync. No sim logic lives here — every handler just emits a Msg.

import type { Renderer } from "~/render/gpu";
import {
  fieldViewport,
  screenToWorld,
  stageWindow,
  type ViewProj,
} from "~/render/view";
import { type Codex, type CodexVoice, mountCodex } from "~/ui/codex";
import type { PauseMenu } from "~/ui/pauseMenu";
import { mountShipCard } from "~/ui/shipCard";
import type { Ui } from "~/ui/ui";
import {
  ARENA,
  DEFAULT_GRID_H,
  type LightCycle,
  type Msg,
  setGridBounds,
  type World,
} from "~/world";
import { shipRadius } from "~/world/tuning";
import {
  type AbilityName,
  ACTION_ID,
  codeOf,
  type KeyAction,
  keyAction,
  keyBinds,
} from "./bindings";
import { toggleFullscreen } from "./fullscreen";

type PressedKeys = {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  space: boolean;
  focus: boolean;
};

// Nearest ship under a grid point, or null — the hull whose radius (plus a
// small margin) contains the cursor. O(ships) ≤ 12, cheap enough per move.
const pickShip = (world: World, gx: number, gy: number): LightCycle | null => {
  let best: LightCycle | null = null;
  let bestD2 = Infinity;
  for (const s of world.ships.items) {
    const dx = s.x - gx;
    const dy = s.y - gy;
    const d2 = dx * dx + dy * dy;
    const reach = shipRadius(s.level) + 3;
    if (d2 <= reach * reach && d2 < bestD2) {
      bestD2 = d2;
      best = s;
    }
  }
  return best;
};

// Pointer CSS pixels -> grid cells, un-projected through the view the last
// frame drew with: whatever the camera does (scroll, pitch), the cursor lands
// on the cell the player sees under it. Identity view = the old direct ratio.
const pointerCell = (
  e: PointerEvent,
  canvas: HTMLCanvasElement,
  view: ViewProj,
) => {
  const p = screenToWorld(
    view,
    e.offsetX,
    e.offsetY,
    canvas.clientWidth,
    canvas.clientHeight,
  );
  // The same cell scale the overlay drew with — the pointer and the picture
  // have to divide by the same number or a gutter puts them out of step.
  const { scale } = fieldViewport(
    canvas.width,
    canvas.height,
    ARENA.seen,
    ARENA.h,
  );
  return { x: p.x / scale, y: p.y / scale };
};

// Re-derive the sim grid from the canvas aspect ratio (height locked).
export const updateGridDimensions = (canvas: HTMLCanvasElement) => {
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  const aspect = h > 0 ? w / h : 16 / 9;
  setGridBounds(
    Math.round(DEFAULT_GRID_H * aspect),
    DEFAULT_GRID_H,
    stageWindow(w, h),
  );
};

// True while keyboard focus is inside a form control — we must not hijack its
// keys (a slider drag, a future text field) for game hotkeys.
const typingInField = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return (
    !!t &&
    (t.tagName === "INPUT" ||
      t.tagName === "SELECT" ||
      t.tagName === "TEXTAREA" ||
      t.isContentEditable)
  );
};

const handlePointerDown = (
  e: PointerEvent,
  canvas: HTMLCanvasElement,
  dispatch: (msg: Msg) => void,
  getWorld: () => World,
  view: ViewProj,
) => {
  const { x: cx, y: cy } = pointerCell(e, canvas, view);
  if (e.button === 2 || e.shiftKey) {
    dispatch({ kind: "rally", x: Math.floor(cx), y: Math.floor(cy) });
  } else {
    const clickedShip = pickShip(getWorld(), cx, cy);
    if (clickedShip) {
      dispatch({ kind: "control", shipId: clickedShip.id });
    } else {
      const world = getWorld();
      if (world.controlledShipId !== null) {
        dispatch({ kind: "control", shipId: null });
      } else {
        dispatch({ kind: "drop", x: Math.floor(cx), y: Math.floor(cy) });
      }
    }
  }
};

// The keys that act for as long as they are down.
const DRIVE: Partial<Record<KeyAction, keyof PressedKeys>> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  fire: "space",
  focus: "focus",
};

const isAbility = (action: KeyAction): action is AbilityName =>
  action in ACTION_ID;

// All game input stops while the pause menu is up (ESC is owned by the
// capture-phase handleEscape listener, which runs first) or while the arcade
// wave-clear augment offer is pending its pick.
const isFrozen = (pause: PauseMenu, world: World): boolean =>
  pause.isOpen() || world.run?.offer != null;

interface KeyCtx {
  codex: Codex;
  isSetupOpen: () => boolean;
  pressedKeys: PressedKeys;
  updateControls: () => void;
  /** One press, one job. */
  taps: Partial<Record<KeyAction, () => void>>;
  dispatch: (msg: Msg) => void;
  getWorld: () => World;
  pause: PauseMenu;
}

// True when the key flew the ship. Abilities and targets need a ship, so Tab
// still walks the menu chrome without one.
const fly = (action: KeyAction, shift: boolean, c: KeyCtx): boolean => {
  const held = DRIVE[action];
  if (held) {
    c.pressedKeys[held] = true;
    c.updateControls();
    return true;
  }
  if (c.getWorld().controlledShipId === null) return false;
  if (isAbility(action)) {
    c.dispatch({ kind: "action", actionId: ACTION_ID[action] });
    return true;
  }
  if (action !== "target") return false;
  c.dispatch({ kind: "cycleTarget", dir: shift ? -1 : 1 });
  return true;
};

// Ctrl+F is the browser's, not ours.
const pressedAction = (e: KeyboardEvent): KeyAction | undefined =>
  typingInField(e) || e.ctrlKey || e.metaKey || e.altKey
    ? undefined
    : keyAction(codeOf(e));

const isCovered = (c: KeyCtx): boolean =>
  isFrozen(c.pause, c.getWorld()) || c.codex.isOpen() || c.isSetupOpen();

const handleKeyDown = (e: KeyboardEvent, c: KeyCtx) => {
  const action = pressedAction(e);
  if (!action) return;
  if (action === "fullscreen") return void (e.repeat || toggleFullscreen());
  // The codex can sit above the pause menu, so its key still closes it there.
  if (action === "codex" && (c.codex.isOpen() || !isCovered(c)))
    return c.codex.toggle();
  if (isCovered(c)) return;
  if (fly(action, e.shiftKey, c)) e.preventDefault();
  else c.taps[action]?.();
};

// ESC owns the pause menu, in a dedicated capture-phase listener so it fires
// before the dialogs see the key: otherwise one press would close the pause menu
// and open it again. The codex can sit above the pause menu or the lobby, and one
// press closes the codex alone. When another surface is up (pre-game dialogs,
// welcome splash, or the controls, which can sit above the pause menu) we leave
// the event alone so that surface can close itself. A focused slider is an
// <input>, and ESC must work there too.
const handleEscape = (
  e: KeyboardEvent,
  codex: Codex,
  pause: PauseMenu,
  isCovered: () => boolean,
) => {
  if (e.key !== "Escape") return;
  const top = codex.isOpen() ? codex : pause;
  if (top === pause && isCovered()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.toggle();
};

const handleKeyUp = (
  e: KeyboardEvent,
  pressedKeys: PressedKeys,
  updateControls: () => void,
) => {
  const action = keyAction(codeOf(e));
  const held = action && DRIVE[action];
  if (!held) return;
  pressedKeys[held] = false;
  updateControls();
};

const createControlState = (
  dispatch: (msg: Msg) => void,
  getWorld: () => World,
) => {
  const pressedKeys: PressedKeys = {
    up: false,
    down: false,
    left: false,
    right: false,
    space: false,
    focus: false,
  };
  const updateControls = () => {
    if (getWorld().controlledShipId !== null) {
      dispatch({ kind: "controlKeys", ...pressedKeys });
    }
  };
  const clearControls = () => {
    pressedKeys.up = false;
    pressedKeys.down = false;
    pressedKeys.left = false;
    pressedKeys.right = false;
    pressedKeys.space = false;
    pressedKeys.focus = false;
    updateControls();
  };
  return { pressedKeys, updateControls, clearControls };
};

// Touch has no hover, so the inspector card is unreachable via pointermove. A
// tap surfaces the ship under it transiently; any control/drop is still handled
// by the primary pointerdown handler.
const wireTouchInspect = (
  canvas: HTMLCanvasElement,
  card: ReturnType<typeof mountShipCard>,
  getWorld: () => World,
  getView: () => ViewProj,
) => {
  let cardTimer = 0;
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    const { x: gx, y: gy } = pointerCell(e, canvas, getView());
    const ship = pickShip(getWorld(), gx, gy);
    card.render(ship, e.clientX, e.clientY);
    clearTimeout(cardTimer);
    if (ship) {
      cardTimer = window.setTimeout(() => card.render(null, 0, 0), 2600);
    }
  });
};

// Wire pointer/keyboard/resize; returns the codex handle the loop reads to pause.
export const wireInput = (
  canvas: HTMLCanvasElement,
  renderer: Renderer,
  dispatch: (msg: Msg) => void,
  ui: Ui,
  getWorld: () => World,
  isMenuOpen: () => boolean,
  audio: CodexVoice & { toggleMute(): void; skip(): void },
  pause: PauseMenu,
  /** The controls menu, which can sit above the pause menu like the codex. */
  controls: { isOpen(): boolean },
): Codex => {
  const card = mountShipCard();
  const codex = mountCodex(audio);
  window.addEventListener("resize", () => {
    updateGridDimensions(canvas);
    renderer.resize();
  });

  canvas.addEventListener("pointerdown", (e) => {
    // Arcade: the pilot is auto-controlled — ignore clicks so a stray tap can't
    // deselect them (the sim reads that as a lost ship) or drop stray hulls.
    if (getWorld().run) return;
    handlePointerDown(e, canvas, dispatch, getWorld, renderer.view());
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  canvas.addEventListener("pointermove", (e) => {
    const { x: gx, y: gy } = pointerCell(e, canvas, renderer.view());
    card.render(pickShip(getWorld(), gx, gy), e.clientX, e.clientY);
  });
  canvas.addEventListener("pointerleave", () => card.render(null, 0, 0));
  wireTouchInspect(canvas, card, getWorld, () => renderer.view());

  const { pressedKeys, updateControls, clearControls } = createControlState(
    dispatch,
    getWorld,
  );

  // A key that changes jobs while it is down would never be let go.
  keyBinds.subscribe(clearControls);

  const ctx: KeyCtx = {
    codex,
    isSetupOpen: isMenuOpen,
    pressedKeys,
    updateControls,
    dispatch,
    getWorld,
    pause,
    taps: {
      launchA: () => dispatch({ kind: "launch", dir: "a" }),
      launchB: () => dispatch({ kind: "launch", dir: "b" }),
      hp: () => {
        ui.hpOn.val = !ui.hpOn.val;
      },
      // The control-model A/B (#29). The key flips the same signal the HUD
      // toggle writes, so the checkbox and the hotkey can't disagree; the loop
      // is what carries it into the sim.
      direct: () => {
        ui.directOn.val = !ui.directOn.val;
      },
      mute: () => audio.toggleMute(),
      skip: () => audio.skip(),
    },
  };
  const pauseIsCovered = () =>
    controls.isOpen() || (!pause.isOpen() && isMenuOpen());

  // Capture phase: run before a dialog's own Escape handler (see handleEscape).
  window.addEventListener(
    "keydown",
    (e) => handleEscape(e, codex, pause, pauseIsCovered),
    true,
  );
  window.addEventListener("keydown", (e) => handleKeyDown(e, ctx));
  window.addEventListener("keyup", (e) =>
    handleKeyUp(e, pressedKeys, updateControls),
  );
  window.addEventListener("blur", clearControls);

  return codex;
};
