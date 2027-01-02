// Gamepad edge: polls the browser Gamepad API once per frame and translates
// standard-layout controllers into the same pure `Msg` stream keyboard and
// touch use. While a menu covers the field the same pad drives the menu instead
// (`opts.menu`, played by ui/padNav.ts). Pure math helpers (deadzone, stick
// quantization, button mapping) are exported for unit tests; the poller itself
// only dispatches on state changes so an idle controller never clobbers WASD.

import type { Codex } from "~/ui/codex";
import type { PauseMenu } from "~/ui/pauseMenu";
import type { Msg, World } from "~/world";
import {
  ABILITY_NAMES,
  ACTION_ID,
  ALT,
  BTN,
  canBindButton,
  type PadBinds,
  padBinds,
  padCapture,
} from "./bindings";

export { BTN };

/** Whose button names to print. An unknown pad reads as Xbox. */
export type PadFamily = "xbox" | "playstation" | "nintendo";

export const padFamily = (id: string): PadFamily =>
  /054c|dualsense|dualshock|playstation/i.test(id)
    ? "playstation"
    : /057e|nintendo|joy-con|pro controller/i.test(id)
      ? "nintendo"
      : "xbox";

/** Nintendo prints A on the right button and confirms with it; others use the
 * bottom one. The other button of the two goes back. */
export const confirmButton = (family: PadFamily): number =>
  family === "nintendo" ? BTN.B : BTN.A;
export const backButton = (family: PadFamily): number =>
  family === "nintendo" ? BTN.A : BTN.B;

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
  readonly id?: string;
  readonly index: number;
  readonly connected: boolean;
  readonly axes: readonly number[];
  readonly buttons: readonly GamepadButtonLike[];
  readonly vibrationActuator?: GamepadActuatorLike | null;
}

/** One frame of a pad as a menu reads it. Buttons are true on the press only. */
export interface MenuInput {
  /** Left stick, or the D-pad, inside the unit disk. */
  readonly stick: readonly [number, number];
  /** Right stick, up and down. */
  readonly scroll: number;
  readonly confirm: boolean;
  readonly back: boolean;
  readonly start: boolean;
  /** Shoulder buttons: previous or next tab. */
  readonly tab: -1 | 0 | 1;
}

export interface GamepadOpts {
  dispatch: (msg: Msg) => void;
  getWorld: () => World;
  isMenuOpen: () => boolean;
  /** Full runtime freeze predicate (desktop pause, mobile pause, codex, offer). */
  isPaused?: () => boolean;
  pause: PauseMenu;
  /** A page that can sit above the pause menu. */
  codex: Pick<Codex, "isOpen">;
  onToggleDirect: () => void;
  /** The pad while a menu covers the field, or null while the field is live. */
  menu?: (input: MenuInput | null, now: number) => void;
  /** The player pressed something or moved a stick from rest. */
  onUse?: (padId: string) => void;
  /** Ask on each poll. True while something covers the menus too: then the
   * pad goes no further, and nor does the press that ends it. */
  cover?: (pressed: boolean) => boolean;
  /** The pad in use went away. */
  onLost?: () => void;
  /** Injectable source for tests; defaults to `navigator.getGamepads()`. */
  getGamepads?: () => readonly (GamepadLike | null)[];
}

export interface GamepadPoller {
  /** Sample the active gamepad once; call every rAF frame (even while paused). */
  poll: (now?: number) => void;
  /** Trigger a short dual-rumble pulse if the active pad supports haptics. */
  rumble: (strong: number, weak: number, durationMs: number) => void;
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

/** A plain bind works with the `alt` button held as well, unless a chord has
 * the same button. */
const isLive = (binds: PadBinds, bind: number, alt: boolean): boolean =>
  bind >= ALT ? alt : !alt || !Object.values(binds).includes(bind + ALT);

const defaultGetGamepads = (): readonly (GamepadLike | null)[] =>
  typeof navigator !== "undefined" &&
  typeof navigator.getGamepads === "function"
    ? navigator.getGamepads()
    : [];

interface DriveState {
  sx: number;
  sy: number;
  /** The right stick points the gun. */
  ax: number;
  ay: number;
  space: boolean;
  focus: boolean;
}

interface PollerState {
  activeIndex: number | null;
  prevDrive: DriveState;
  prevShipId: number | null;
  /** The last ship flown, so a release and a take step on to the next one. */
  lastShipId: number;
  /** Buttons down at the last poll, by pad index. */
  held: ReadonlyMap<number, readonly boolean[]>;
  /** A stick was off centre at the last poll. */
  moved: boolean;
  /** A menu button is still down from a menu, so it must not fire the gun. */
  latched: boolean;
}

/** The two that select and go back. */
const MENU_BUTTONS: readonly number[] = [BTN.A, BTN.B];

const readAim = (pad: GamepadLike) =>
  applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0);

const ZERO_DRIVE: DriveState = {
  sx: 0,
  sy: 0,
  ax: 0,
  ay: 0,
  space: false,
  focus: false,
};

const driveEquals = (a: DriveState, b: DriveState): boolean =>
  a.sx === b.sx &&
  a.sy === b.sy &&
  a.ax === b.ax &&
  a.ay === b.ay &&
  a.space === b.space &&
  a.focus === b.focus;

const isZeroDrive = (d: DriveState): boolean => driveEquals(d, ZERO_DRIVE);

const isRising = (
  buttons: readonly GamepadButtonLike[],
  prev: readonly boolean[],
  idx: number,
): boolean => isPressed(buttons, idx) && !prev[idx];

const NONE_HELD: readonly boolean[] = [];

const heldBefore = (state: PollerState, pad: GamepadLike) =>
  state.held.get(pad.index) ?? NONE_HELD;

const hasPress = (state: PollerState, pad: GamepadLike): boolean =>
  pad.buttons.some((_, i) => isRising(pad.buttons, heldBefore(state, pad), i));

const connectedPads = (opts: GamepadOpts): GamepadLike[] =>
  (opts.getGamepads ?? defaultGetGamepads)().filter(
    (p): p is GamepadLike => p?.connected === true,
  );

/** The pad in use: the last one with a new press, else the one before. */
const pickPad = (
  state: PollerState,
  pads: readonly GamepadLike[],
): GamepadLike | undefined => {
  const current = pads.find((p) => p.index === state.activeIndex);
  if (current && hasPress(state, current)) return current;
  return pads.find((p) => hasPress(state, p)) ?? current ?? pads[0];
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
    ...(next.ax || next.ay ? { ax: next.ax, ay: next.ay } : {}),
  });
};

const clearDrive = (state: PollerState, dispatch: (msg: Msg) => void) => {
  if (!isZeroDrive(state.prevDrive))
    emitDrive(state, { ...ZERO_DRIVE }, dispatch);
};

/** Start on the field or in the pause menu. False when neither is on top. */
const togglePause = (opts: GamepadOpts): boolean => {
  const { pause, codex, isMenuOpen } = opts;
  if (codex.isOpen()) return false;
  if (pause.isOpen()) {
    pause.close();
    return true;
  }
  if (isMenuOpen()) return false;
  pause.open();
  return true;
};

/** This frame of the pad, asked by bind instead of by button. */
const readBinds = (pad: GamepadLike, prev: readonly boolean[]) => {
  const binds = padBinds.val;
  const alt = isPressed(pad.buttons, binds.alt);
  return {
    binds,
    down: (bind: number) =>
      isLive(binds, bind, alt) && isPressed(pad.buttons, bind % ALT),
    pressed: (bind: number) =>
      isLive(binds, bind, alt) && isRising(pad.buttons, prev, bind % ALT),
  };
};
type BoundPad = ReturnType<typeof readBinds>;

const dispatchPilotButtons = (
  { binds, pressed }: BoundPad,
  dispatch: (msg: Msg) => void,
) => {
  if (pressed(binds.focus)) dispatch({ kind: "cycleTarget", dir: -1 });
  if (pressed(binds.target)) dispatch({ kind: "cycleTarget", dir: 1 });
  for (const name of ABILITY_NAMES)
    if (pressed(binds[name]))
      dispatch({ kind: "action", actionId: ACTION_ID[name] });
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
  world: World,
  shipId: number,
) => {
  // Switching ships resets world.controlKeys in the sim; invalidate the
  // cached drive so any still-held stick/fire applies to the new hull
  // (while an idle neutral pad still matches ZERO_DRIVE and stays silent).
  if (shipId !== state.prevShipId) {
    state.prevShipId = shipId;
    state.lastShipId = shipId;
    state.prevDrive = { ...ZERO_DRIVE };
  }
  const [sx, sy] = readStick(pad);
  const [ax, ay] = readAim(pad);
  const bound = readBinds(pad, heldBefore(state, pad));
  const { binds, down } = bound;
  const space = [binds.fire, binds.fire2].some(
    (b) => down(b) && !(state.latched && MENU_BUTTONS.includes(b % ALT)),
  );
  emitDrive(
    state,
    { sx, sy, ax, ay, space, focus: down(binds.focus) },
    opts.dispatch,
  );
  dispatchPilotButtons(bound, opts.dispatch);
  // A run has one pilot and one ship; only autobattle lets go of the stick.
  if (!world.run && bound.pressed(binds.release))
    opts.dispatch({ kind: "control", shipId: null });
};

/** Autobattle with nobody at the stick: A or the target button takes the next
 * ship, the focus button the one before. */
const pollSpectator = (
  pad: GamepadLike,
  state: PollerState,
  opts: GamepadOpts,
  world: World,
) => {
  state.prevShipId = null;
  clearDrive(state, opts.dispatch);
  if (world.run) return;
  const { binds, pressed } = readBinds(pad, heldBefore(state, pad));
  const back = pressed(binds.focus);
  const next = isRising(pad.buttons, heldBefore(state, pad), BTN.A);
  if (!back && !next && !pressed(binds.target)) return;
  const ids = world.ships.items.map((s) => s.id).sort((a, b) => a - b);
  const shipId = back
    ? (ids.findLast((id) => id < state.lastShipId) ?? ids.at(-1))
    : (ids.find((id) => id > state.lastShipId) ?? ids[0]);
  if (shipId === undefined) return;
  state.latched = true;
  opts.dispatch({ kind: "control", shipId });
};

const readMenu = (
  pad: GamepadLike,
  prev: readonly boolean[],
  start: boolean,
): MenuInput => {
  const family = padFamily(pad.id ?? "");
  const pressed = (idx: number) => isRising(pad.buttons, prev, idx);
  return {
    stick: readStick(pad),
    scroll: readAim(pad)[1],
    confirm: pressed(confirmButton(family)),
    back: pressed(backButton(family)),
    start,
    tab: pressed(BTN.LB) ? -1 : pressed(BTN.RB) ? 1 : 0,
  };
};

const reportUse = (pad: GamepadLike, state: PollerState, opts: GamepadOpts) => {
  const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
  const moved =
    Math.hypot(lx, ly) > STICK_DEADZONE || Math.hypot(rx, ry) > STICK_DEADZONE;
  if ((moved && !state.moved) || hasPress(state, pad))
    opts.onUse?.(pad.id ?? "");
  state.moved = moved;
};

/** The controls menu waits for a button. The `alt` button counts on release, so
 * that it can also start a chord. */
const readCapture = (
  pad: GamepadLike,
  prev: readonly boolean[],
): number | null | undefined => {
  const { alt } = padBinds.val;
  if (isRising(pad.buttons, prev, BTN.START)) return null;
  const altHeld = isPressed(pad.buttons, alt);
  const button = pad.buttons.findIndex(
    (_, i) => i !== alt && canBindButton(i) && isRising(pad.buttons, prev, i),
  );
  if (button >= 0) return button + (altHeld ? ALT : 0);
  return prev[alt] && !altHeld ? alt : undefined;
};

const pollPad = (
  pad: GamepadLike,
  state: PollerState,
  opts: GamepadOpts,
  now: number,
) => {
  const { buttons } = pad;
  const prev = heldBefore(state, pad);
  if (padCapture.take) {
    const bind = readCapture(pad, prev);
    if (bind !== undefined) padCapture.take(bind);
    return;
  }
  const start = isRising(buttons, prev, BTN.START) && !togglePause(opts);
  const world = opts.getWorld();
  if (isInputBlocked(opts, world)) {
    clearDrive(state, opts.dispatch);
    state.latched = true;
    opts.menu?.(readMenu(pad, prev, start), now);
    return;
  }
  opts.menu?.(null, now);
  state.latched &&= MENU_BUTTONS.some((b) => isPressed(buttons, b));
  const bound = readBinds(pad, prev);
  if (bound.pressed(bound.binds.direct)) opts.onToggleDirect();
  if (world.controlledShipId === null) pollSpectator(pad, state, opts, world);
  else pollPilot(pad, state, opts, world, world.controlledShipId);
};

const playRumble = (
  pad: GamepadLike | undefined,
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
  const state: PollerState = {
    activeIndex: null,
    prevDrive: { ...ZERO_DRIVE },
    prevShipId: null,
    lastShipId: 0,
    held: new Map(),
    moved: false,
    latched: false,
  };
  const dropLostPad = (pads: readonly GamepadLike[]) => {
    if (state.activeIndex === null) return;
    if (pads.some((p) => p.index === state.activeIndex)) return;
    state.activeIndex = null;
    state.moved = false;
    clearDrive(state, opts.dispatch);
    opts.onLost?.();
  };

  return {
    poll: (now = performance.now()) => {
      const pads = connectedPads(opts);
      dropLostPad(pads);
      const pad = pickPad(state, pads);
      if (pad) {
        state.activeIndex = pad.index;
        reportUse(pad, state, opts);
        if (!opts.cover?.(hasPress(state, pad))) pollPad(pad, state, opts, now);
      }
      state.held = new Map(
        pads.map((p) => [
          p.index,
          p.buttons.map((_, i) => isPressed(p.buttons, i)),
        ]),
      );
    },
    rumble: (strong, weak, durationMs) =>
      playRumble(pickPad(state, connectedPads(opts)), strong, weak, durationMs),
  };
};
