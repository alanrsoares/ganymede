// Gamepad edge: polls the browser Gamepad API once per frame and translates
// standard-layout controllers into the same pure `Msg` stream keyboard and
// touch use. Pure math helpers (deadzone, stick quantization, button mapping)
// are exported for unit tests; the poller itself only dispatches on state
// changes so an idle controller never clobbers WASD.

import type { Codex } from "~/ui/codex";
import type { PauseMenu } from "~/ui/pauseMenu";
import type { Msg, World } from "~/world";

// Standard W3C Gamepad button indices (Xbox / PlayStation / Switch Pro).
export const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

export const STICK_DEADZONE = 0.18;
const TRIGGER_THRESHOLD = 0.35;
const QUANT_STEPS = 256;

// Structural subset of the DOM `Gamepad` interface so tests can pass plain
// snapshots without constructing native browser objects.
export interface GamepadButtonLike {
  readonly pressed: boolean;
  readonly value: number;
}

export interface GamepadActuatorLike {
  playEffect?: (
    type: "dual-rumble",
    params: {
      startDelay: number;
      duration: number;
      weakMagnitude: number;
      strongMagnitude: number;
    },
  ) => Promise<unknown> | unknown;
}

export interface GamepadLike {
  readonly index: number;
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly GamepadButtonLike[];
  readonly vibrationActuator?: GamepadActuatorLike | null;
}

export interface GamepadOpts {
  dispatch: (msg: Msg) => void;
  getWorld: () => World;
  isMenuOpen: () => boolean;
  /** Full runtime freeze predicate (desktop pause, mobile pause, codex, offer). */
  isPaused?: () => boolean;
  pause: PauseMenu;
  codex: Codex;
  onToggleDirect: () => void;
  /** Injectable source for tests; defaults to `navigator.getGamepads()`. */
  getGamepads?: () => readonly (GamepadLike | null)[];
  /** Register window connect/disconnect listeners (default true in browser). */
  listen?: boolean;
}

export interface GamepadPoller {
  /** Sample the active gamepad once; call every rAF frame (even while paused). */
  poll: () => void;
  /** Trigger a short dual-rumble pulse if the active pad supports haptics. */
  rumble: (strong: number, weak: number, durationMs: number) => void;
  /** Remove window event listeners. */
  dispose: () => void;
}

const quantize = (v: number): number => {
  const q = Math.round(v * QUANT_STEPS) / QUANT_STEPS;
  return Object.is(q, -0) ? 0 : q;
};

/**
 * Radial deadzone + rescaling from `[deadzone, 1]` to `[0, 1]`, clamped to the
 * unit disk and quantized to `1/128` so analog jitter never spams `dispatch`.
 */
export const applyDeadzone = (
  rx: number,
  ry: number,
  deadzone = STICK_DEADZONE,
): [number, number] => {
  const len = Math.hypot(rx, ry);
  if (len <= deadzone) return [0, 0];
  const mag = Math.min(1, (len - deadzone) / (1 - deadzone));
  const scale = mag / len;
  return [quantize(rx * scale), quantize(ry * scale)];
};

const isPressed = (
  buttons: readonly GamepadButtonLike[],
  idx: number,
): boolean => {
  const b = buttons[idx];
  return !!b && (b.pressed || b.value > TRIGGER_THRESHOLD);
};

/**
 * Resolve movement vector from left stick (axes 0/1) with D-pad fallback when
 * the stick is centred. Returns `[sx, sy]` inside the unit disk.
 */
export const readStick = (pad: GamepadLike): [number, number] => {
  const [sx, sy] = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  if (sx !== 0 || sy !== 0) return [sx, sy];
  const dx =
    Number(isPressed(pad.buttons, BTN.DPAD_RIGHT)) -
    Number(isPressed(pad.buttons, BTN.DPAD_LEFT));
  const dy =
    Number(isPressed(pad.buttons, BTN.DPAD_DOWN)) -
    Number(isPressed(pad.buttons, BTN.DPAD_UP));
  if (dx === 0 && dy === 0) return [0, 0];
  const len = Math.hypot(dx, dy);
  return [quantize(dx / len), quantize(dy / len)];
};

// Map a face-button press to a manual actionId, split across primary (LT up)
// and secondary (LT held) layers so all 7 ship abilities are reachable on a
// standard 4-face-button pad without sacrificing dedicated fire/target buttons.
const ABILITY_PRIMARY: readonly [number, number][] = [
  [BTN.B, 4], // Boost
  [BTN.X, 3], // Missile
  [BTN.Y, 9], // Nova (arcade)
];

const ABILITY_SECONDARY: readonly [number, number][] = [
  [BTN.A, 2], // Mine
  [BTN.B, 5], // Shield
  [BTN.X, 6], // Cloak
  [BTN.Y, 7], // Force Field
];

const defaultGetGamepads = (): readonly (GamepadLike | null)[] =>
  typeof navigator !== "undefined" &&
  typeof navigator.getGamepads === "function"
    ? navigator.getGamepads()
    : [];

interface DriveState {
  sx: number;
  sy: number;
  space: boolean;
  focus: boolean;
}

interface PollerState {
  activeIndex: number | null;
  prevDrive: DriveState;
  prevShipId: number | null;
  prevButtons: boolean[];
}

const ZERO_DRIVE: DriveState = { sx: 0, sy: 0, space: false, focus: false };

const driveEquals = (a: DriveState, b: DriveState): boolean =>
  a.sx === b.sx && a.sy === b.sy && a.space === b.space && a.focus === b.focus;

const isZeroDrive = (d: DriveState): boolean =>
  d.sx === 0 && d.sy === 0 && !d.space && !d.focus;

const isRising = (
  buttons: readonly GamepadButtonLike[],
  prev: readonly boolean[],
  idx: number,
): boolean => isPressed(buttons, idx) && !prev[idx];

const findActivePad = (
  state: PollerState,
  getGamepads: () => readonly (GamepadLike | null)[],
): GamepadLike | null => {
  const pads = getGamepads();
  if (state.activeIndex !== null) {
    const current = pads[state.activeIndex];
    if (current?.connected) return current;
    state.activeIndex = null;
  }
  const found = pads.find((p) => p?.connected) ?? null;
  if (found) state.activeIndex = found.index;
  return found;
};

const emitDrive = (
  state: PollerState,
  next: DriveState,
  dispatch: (msg: Msg) => void,
) => {
  if (driveEquals(next, state.prevDrive)) return;
  state.prevDrive = next;
  dispatch({
    kind: "controlKeys",
    up: false,
    down: false,
    left: false,
    right: false,
    space: next.space,
    ...(next.focus ? { focus: true } : {}),
    sx: next.sx,
    sy: next.sy,
  });
};

const clearDrive = (state: PollerState, dispatch: (msg: Msg) => void) => {
  if (!isZeroDrive(state.prevDrive))
    emitDrive(state, { ...ZERO_DRIVE }, dispatch);
};

const togglePause = (
  pause: PauseMenu,
  codex: Codex,
  isMenuOpen: () => boolean,
) => {
  if (pause.isOpen()) {
    pause.close();
    return;
  }
  if (!isMenuOpen() && !codex.isOpen()) pause.open();
};

const dispatchPilotButtons = (
  buttons: readonly GamepadButtonLike[],
  prev: readonly boolean[],
  ltHeld: boolean,
  dispatch: (msg: Msg) => void,
) => {
  if (isRising(buttons, prev, BTN.LB))
    dispatch({ kind: "cycleTarget", dir: -1 });
  if (isRising(buttons, prev, BTN.RB))
    dispatch({ kind: "cycleTarget", dir: 1 });
  const layer = ltHeld ? ABILITY_SECONDARY : ABILITY_PRIMARY;
  for (const [btn, actionId] of layer) {
    if (isRising(buttons, prev, btn)) dispatch({ kind: "action", actionId });
  }
};

const isInputBlocked = (opts: GamepadOpts, world: World): boolean =>
  opts.pause.isOpen() ||
  opts.codex.isOpen() ||
  opts.isMenuOpen() ||
  (opts.isPaused?.() ?? false) ||
  world.run?.offer != null;

const pollPilot = (
  pad: GamepadLike,
  state: PollerState,
  opts: GamepadOpts,
  shipId: number,
) => {
  // Switching ships resets world.controlKeys in the sim; invalidate the
  // cached drive so any still-held stick/fire applies to the new hull
  // (while an idle neutral pad still matches ZERO_DRIVE and stays silent).
  if (shipId !== state.prevShipId) {
    state.prevShipId = shipId;
    state.prevDrive = { ...ZERO_DRIVE };
  }
  const [sx, sy] = readStick(pad);
  const ltHeld = isPressed(pad.buttons, BTN.LT);
  const focus = isPressed(pad.buttons, BTN.LB);
  const space =
    isPressed(pad.buttons, BTN.RT) ||
    (!ltHeld && isPressed(pad.buttons, BTN.A));
  emitDrive(state, { sx, sy, space, focus }, opts.dispatch);
  dispatchPilotButtons(pad.buttons, state.prevButtons, ltHeld, opts.dispatch);
};

const pollPad = (pad: GamepadLike, state: PollerState, opts: GamepadOpts) => {
  const { buttons } = pad;
  const prev = state.prevButtons;
  if (isRising(buttons, prev, BTN.START)) {
    togglePause(opts.pause, opts.codex, opts.isMenuOpen);
  }
  const world = opts.getWorld();
  if (isInputBlocked(opts, world)) {
    clearDrive(state, opts.dispatch);
  } else {
    if (isRising(buttons, prev, BTN.SELECT)) opts.onToggleDirect();
    if (world.controlledShipId === null) {
      state.prevShipId = null;
      clearDrive(state, opts.dispatch);
    } else {
      pollPilot(pad, state, opts, world.controlledShipId);
    }
  }
  state.prevButtons = buttons.map((_, i) => isPressed(buttons, i));
};

const playRumble = (
  pad: GamepadLike | null,
  strong: number,
  weak: number,
  durationMs: number,
) => {
  const actuator = pad?.vibrationActuator;
  if (!actuator?.playEffect) return;
  try {
    const res = actuator.playEffect("dual-rumble", {
      startDelay: 0,
      duration: durationMs,
      weakMagnitude: Math.max(0, Math.min(1, weak)),
      strongMagnitude: Math.max(0, Math.min(1, strong)),
    });
    if (res && typeof (res as Promise<unknown>).catch === "function") {
      (res as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Haptics are optional; ignore unsupported browsers/controllers.
  }
};

export const createGamepadPoller = (opts: GamepadOpts): GamepadPoller => {
  const getGamepads = opts.getGamepads ?? defaultGetGamepads;
  const listen = opts.listen ?? typeof window !== "undefined";
  const state: PollerState = {
    activeIndex: null,
    prevDrive: { ...ZERO_DRIVE },
    prevShipId: null,
    prevButtons: [],
  };

  const onConnect = (e: Event) => {
    const pad = (e as GamepadEvent).gamepad;
    if (pad && state.activeIndex === null) state.activeIndex = pad.index;
  };
  const onDisconnect = (e: Event) => {
    const pad = (e as GamepadEvent).gamepad;
    if (pad && pad.index === state.activeIndex) {
      state.activeIndex = null;
      state.prevButtons = [];
      clearDrive(state, opts.dispatch);
    }
  };
  if (listen && typeof window !== "undefined") {
    window.addEventListener("gamepadconnected", onConnect);
    window.addEventListener("gamepaddisconnected", onDisconnect);
  }

  return {
    poll: () => {
      const pad = findActivePad(state, getGamepads);
      if (!pad) {
        if (state.prevButtons.length > 0) state.prevButtons = [];
        clearDrive(state, opts.dispatch);
        return;
      }
      pollPad(pad, state, opts);
    },
    rumble: (strong, weak, durationMs) =>
      playRumble(findActivePad(state, getGamepads), strong, weak, durationMs),
    dispose: () => {
      if (listen && typeof window !== "undefined") {
        window.removeEventListener("gamepadconnected", onConnect);
        window.removeEventListener("gamepaddisconnected", onDisconnect);
      }
      clearDrive(state, opts.dispatch);
    },
  };
};
