import { expect, test } from "bun:test";
import {
  applyDeadzone,
  BTN,
  createGamepadPoller,
  type GamepadActuatorLike,
  type GamepadButtonLike,
  type GamepadLike,
  readStick,
  STICK_DEADZONE,
} from "~/runtime/gamepad";
import type { Codex } from "~/ui/codex";
import type { PauseMenu } from "~/ui/pauseMenu";
import type { Msg, World } from "~/world";

const makeButtons = (
  pressed: Partial<Record<number, boolean | number>> = {},
): GamepadButtonLike[] =>
  Array.from({ length: 16 }, (_, i) => {
    const v = pressed[i];
    if (typeof v === "number") return { pressed: v > 0.5, value: v };
    return { pressed: !!v, value: v ? 1 : 0 };
  });

const makePad = (
  opts: {
    index?: number;
    connected?: boolean;
    axes?: number[];
    buttons?: Partial<Record<number, boolean | number>>;
    vibrationActuator?: GamepadActuatorLike | null;
  } = {},
): GamepadLike => ({
  index: opts.index ?? 0,
  connected: opts.connected ?? true,
  axes: opts.axes ?? [0, 0, 0, 0],
  buttons: makeButtons(opts.buttons),
  vibrationActuator: opts.vibrationActuator ?? null,
});

const makeHarness = (initialPad: GamepadLike | null = makePad()) => {
  const s = {
    pad: initialPad,
    paused: false,
    mobilePaused: false,
    menuOpen: false,
    codexOpen: false,
    controlledShipId: 1 as number | null,
    directToggles: 0,
  };
  const msgs: Msg[] = [];
  const pause: PauseMenu = {
    open: () => {
      s.paused = true;
    },
    close: () => {
      s.paused = false;
    },
    toggle: () => {
      s.paused = !s.paused;
    },
    isOpen: () => s.paused,
  };
  const codex = {
    isOpen: () => s.codexOpen,
    toggle: () => {},
    setChromeHidden: () => {},
  } as unknown as Codex;

  const poller = createGamepadPoller({
    dispatch: (m) => msgs.push(m),
    getWorld: () =>
      ({ controlledShipId: s.controlledShipId, run: null }) as unknown as World,
    isMenuOpen: () => s.menuOpen,
    isPaused: () => s.paused || s.mobilePaused,
    pause,
    codex,
    onToggleDirect: () => {
      s.directToggles += 1;
    },
    getGamepads: () => (s.pad ? [s.pad] : []),
    listen: false,
  });

  return { poller, msgs, state: s };
};

test("applyDeadzone zeroes input inside the radial deadzone", () => {
  expect(applyDeadzone(0, 0)).toEqual([0, 0]);
  expect(applyDeadzone(STICK_DEADZONE * 0.5, STICK_DEADZONE * 0.5)).toEqual([
    0, 0,
  ]);
});

test("applyDeadzone rescales smoothly and clamps diagonals to unit disk", () => {
  const [midX, midY] = applyDeadzone((1 + STICK_DEADZONE) / 2, 0);
  expect(midX).toBeCloseTo(0.5, 2);
  expect(midY).toBe(0);

  const [dx, dy] = applyDeadzone(1, 1);
  expect(Math.hypot(dx, dy)).toBeCloseTo(1, 2);
});

test("readStick falls back to D-pad when stick is centred and normalises diagonals", () => {
  const pad = makePad({
    buttons: { [BTN.DPAD_RIGHT]: true, [BTN.DPAD_DOWN]: true },
  });
  const [sx, sy] = readStick(pad);
  expect(sx).toBeCloseTo(Math.SQRT1_2, 2);
  expect(sy).toBeCloseTo(Math.SQRT1_2, 2);
});

test("readStick prefers left stick over D-pad when deflected", () => {
  const pad = makePad({
    axes: [-1, 0],
    buttons: { [BTN.DPAD_RIGHT]: true },
  });
  expect(readStick(pad)).toEqual([-1, 0]);
});

test("idle gamepad dispatches nothing (does not clobber keyboard)", () => {
  const h = makeHarness();
  h.poller.poll();
  h.poller.poll();
  expect(h.msgs).toHaveLength(0);
});

test("emits analog controlKeys only when drive state changes", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [1, 0], buttons: { [BTN.A]: true } });
  h.poller.poll();
  h.poller.poll(); // identical frame → no duplicate dispatch
  expect(h.msgs).toEqual([
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: false,
      space: true,
      sx: 1,
      sy: 0,
    },
  ]);

  h.state.pad = makePad();
  h.poller.poll();
  expect(h.msgs).toHaveLength(2);
  expect(h.msgs[1]).toMatchObject({
    kind: "controlKeys",
    space: false,
    sx: 0,
    sy: 0,
  });
});

test("RT analog trigger fires even when LT secondary layer is held", () => {
  const h = makeHarness();
  h.state.pad = makePad({
    buttons: { [BTN.LT]: 0.9, [BTN.RT]: 0.8 },
  });
  h.poller.poll();
  expect(h.msgs).toEqual([
    {
      kind: "controlKeys",
      up: false,
      down: false,
      left: false,
      right: false,
      space: true,
      sx: 0,
      sy: 0,
    },
  ]);
});

test("abilities and target cycling fire on rising edge only", () => {
  const h = makeHarness();
  h.state.pad = makePad({
    buttons: {
      [BTN.B]: true,
      [BTN.X]: true,
      [BTN.Y]: true,
      [BTN.RB]: true,
    },
  });
  h.poller.poll();
  h.poller.poll(); // still held → must not re-fire
  expect(h.msgs).toEqual([
    { kind: "cycleTarget", dir: 1 },
    { kind: "action", actionId: 4 },
    { kind: "action", actionId: 3 },
    { kind: "action", actionId: 9 },
  ]);
});

test("LT modifier maps face buttons to secondary abilities without firing", () => {
  const h = makeHarness();
  h.state.pad = makePad({
    buttons: {
      [BTN.LT]: true,
      [BTN.A]: true,
      [BTN.B]: true,
      [BTN.X]: true,
      [BTN.Y]: true,
    },
  });
  h.poller.poll();
  expect(h.msgs).toEqual([
    { kind: "action", actionId: 2 }, // Mine
    { kind: "action", actionId: 5 }, // Shield
    { kind: "action", actionId: 6 }, // Cloak
    { kind: "action", actionId: 7 }, // Force Field
  ]);
});

test("Start toggles pause even while paused, and clears held controls", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [1, 0], buttons: { [BTN.A]: true } });
  h.poller.poll();
  expect(h.msgs).toHaveLength(1);

  h.state.pad = makePad({
    axes: [1, 0],
    buttons: { [BTN.A]: true, [BTN.START]: true },
  });
  h.poller.poll();
  expect(h.state.paused).toBe(true);
  expect(h.msgs[1]).toMatchObject({
    kind: "controlKeys",
    space: false,
    sx: 0,
    sy: 0,
  });

  h.state.pad = makePad();
  h.poller.poll();
  h.state.pad = makePad({ buttons: { [BTN.START]: true } });
  h.poller.poll();
  expect(h.state.paused).toBe(false);
});

test("Select toggles control model on rising edge", () => {
  const h = makeHarness();
  h.state.pad = makePad({ buttons: { [BTN.SELECT]: true } });
  h.poller.poll();
  h.poller.poll();
  expect(h.state.directToggles).toBe(1);
});

test("disconnecting mid-press clears stuck drive inputs", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [0, -1], buttons: { [BTN.RT]: 1 } });
  h.poller.poll();
  h.state.pad = null;
  h.poller.poll();
  expect(h.msgs.at(-1)).toMatchObject({
    kind: "controlKeys",
    space: false,
    sx: 0,
    sy: 0,
  });
});

test("rumble forwards clamped dual-rumble params to vibrationActuator", () => {
  const calls: unknown[] = [];
  const h = makeHarness(
    makePad({
      vibrationActuator: {
        playEffect: (type, params) => {
          calls.push({ type, params });
        },
      },
    }),
  );
  h.poller.rumble(0.4, 0.2, 90);
  expect(calls).toEqual([
    {
      type: "dual-rumble",
      params: {
        startDelay: 0,
        duration: 90,
        strongMagnitude: 0.4,
        weakMagnitude: 0.2,
      },
    },
  ]);
});

test("switching controlled ship re-emits held drive, but neutral pad stays silent", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [1, 0], buttons: { [BTN.RT]: 1 } });
  h.poller.poll();
  expect(h.msgs).toHaveLength(1);

  // Switch to ship 2 while still holding stick + RT → must re-apply drive.
  h.state.controlledShipId = 2;
  h.poller.poll();
  expect(h.msgs).toHaveLength(2);
  expect(h.msgs[1]).toMatchObject({
    kind: "controlKeys",
    sx: 1,
    sy: 0,
    space: true,
  });

  // Release pad, then switch to ship 3 while idle → must not clobber keyboard.
  h.state.pad = makePad();
  h.poller.poll();
  const countBeforeSwitch = h.msgs.length;
  h.state.controlledShipId = 3;
  h.poller.poll();
  expect(h.msgs).toHaveLength(countBeforeSwitch);
});

test("external pause (e.g. mobile pause) clears drive and blocks pilot actions", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [0, -1], buttons: { [BTN.A]: true } });
  h.poller.poll();
  expect(h.msgs).toHaveLength(1);

  h.state.mobilePaused = true;
  h.state.pad = makePad({
    axes: [0, -1],
    buttons: { [BTN.A]: true, [BTN.B]: true },
  });
  h.poller.poll();
  expect(h.msgs).toHaveLength(2);
  expect(h.msgs[1]).toMatchObject({
    kind: "controlKeys",
    sx: 0,
    sy: 0,
    space: false,
  });
});
