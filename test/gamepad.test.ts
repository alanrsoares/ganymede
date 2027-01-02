import { expect, test } from "bun:test";
import {
  ALT,
  DEFAULT_PAD,
  padBinds,
  padCapture,
  swapPadBind,
} from "~/runtime/bindings";
import {
  applyDeadzone,
  BTN,
  createGamepadPoller,
  type GamepadActuatorLike,
  type GamepadButtonLike,
  type GamepadLike,
  type MenuInput,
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
    id?: string;
    index?: number;
    connected?: boolean;
    axes?: number[];
    buttons?: Partial<Record<number, boolean | number>>;
    vibrationActuator?: GamepadActuatorLike | null;
  } = {},
): GamepadLike => ({
  id: opts.id,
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
    /** A second pad on the desk. */
    other: null as GamepadLike | null,
    shipIds: [1, 2, 5],
    run: null as object | null,
    covered: false,
  };
  const menu: (MenuInput | null)[] = [];
  const used: string[] = [];
  let lost = 0;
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
  } as unknown as Codex;

  const poller = createGamepadPoller({
    dispatch: (m) => msgs.push(m),
    getWorld: () =>
      ({
        controlledShipId: s.controlledShipId,
        run: s.run,
        ships: { items: s.shipIds.map((id) => ({ id })) },
      }) as unknown as World,
    isMenuOpen: () => s.menuOpen,
    isPaused: () => s.paused || s.mobilePaused,
    pause,
    codex,
    onToggleDirect: () => {
      s.directToggles += 1;
    },
    menu: (input) => menu.push(input),
    onUse: (id) => used.push(id),
    cover: (pressed) => {
      const { covered } = s;
      if (pressed) s.covered = false;
      return covered;
    },
    onLost: () => {
      lost += 1;
    },
    getGamepads: () => [s.pad, s.other],
  });

  return { poller, msgs, state: s, menu, used, lost: () => lost };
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

test("the right stick points the gun, and lets go of it at rest", () => {
  const h = makeHarness();
  h.state.pad = makePad({ axes: [0, 0, 1, 0] });
  h.poller.poll();
  expect(h.msgs.at(-1)).toMatchObject({ sx: 0, sy: 0, ax: 1, ay: 0 });
  h.state.pad = makePad();
  h.poller.poll();
  expect(h.msgs).toHaveLength(2);
  expect(h.msgs.at(-1)).not.toHaveProperty("ax");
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

test("a menu gets the pad, and the field gets none of it", () => {
  const h = makeHarness();
  h.poller.poll();
  expect(h.menu).toEqual([null]);
  h.state.menuOpen = true;
  h.state.pad = makePad({
    axes: [0, 1, 0, -1],
    buttons: { [BTN.A]: true, [BTN.RB]: true },
  });
  h.poller.poll();
  expect(h.menu[1]).toEqual({
    stick: [0, 1],
    scroll: -1,
    confirm: true,
    back: false,
    start: false,
    tab: 1,
  });
  h.poller.poll(); // still held: a press counts once
  expect(h.menu[2]).toMatchObject({ confirm: false, tab: 0 });
  expect(h.msgs).toHaveLength(0);
});

test("the A press that closed a menu does not fire the gun", () => {
  const h = makeHarness();
  h.state.menuOpen = true;
  h.state.pad = makePad({ buttons: { [BTN.A]: true } });
  h.poller.poll();
  h.state.menuOpen = false;
  h.poller.poll();
  expect(h.msgs).toHaveLength(0);
  h.state.pad = makePad();
  h.poller.poll();
  h.state.pad = makePad({ buttons: { [BTN.A]: true } });
  h.poller.poll();
  expect(h.msgs).toMatchObject([{ kind: "controlKeys", space: true }]);
});

test("Start resumes from pause, but only reaches a menu that it did not close", () => {
  const h = makeHarness();
  const start = makePad({ buttons: { [BTN.START]: true } });
  h.state.paused = true;
  h.state.pad = start;
  h.poller.poll();
  expect(h.state.paused).toBe(false);

  const lobby = makeHarness();
  lobby.state.menuOpen = true;
  lobby.state.pad = start;
  lobby.poller.poll();
  expect(lobby.state.paused).toBe(false);
  expect(lobby.menu.at(-1)).toMatchObject({ start: true });
});

test("Start leaves the pause menu alone while the codex covers it", () => {
  const h = makeHarness();
  h.state.paused = true;
  h.state.codexOpen = true;
  h.state.pad = makePad({ buttons: { [BTN.START]: true } });
  h.poller.poll();
  expect(h.state.paused).toBe(true);
});

test("a Nintendo pad confirms with the right-hand button", () => {
  const h = makeHarness();
  h.state.menuOpen = true;
  h.state.pad = makePad({
    id: "Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)",
    buttons: { [BTN.B]: true },
  });
  h.poller.poll();
  expect(h.menu.at(-1)).toMatchObject({ confirm: true, back: false });
});

test("the last pad pressed takes over", () => {
  const h = makeHarness();
  h.poller.poll();
  h.state.other = makePad({
    index: 1,
    id: "second",
    buttons: { [BTN.RT]: true },
  });
  h.poller.poll();
  expect(h.used).toEqual(["second"]);
  expect(h.msgs).toMatchObject([{ kind: "controlKeys", space: true }]);
  h.poller.poll(); // held is not a new use
  expect(h.used).toHaveLength(1);
});

test("losing the pad reports once and lets go of the stick", () => {
  const h = makeHarness(makePad({ axes: [1, 0] }));
  h.poller.poll();
  h.state.pad = null;
  h.poller.poll();
  h.poller.poll();
  expect(h.lost()).toBe(1);
  expect(h.msgs.at(-1)).toMatchObject({ kind: "controlKeys", sx: 0, sy: 0 });
});

test("in autobattle RB and LB step through the ships, and R3 lets go", () => {
  const press = (h: ReturnType<typeof makeHarness>, btn: number) => {
    h.state.pad = makePad({ buttons: { [btn]: true } });
    h.poller.poll();
    h.state.pad = makePad();
    h.poller.poll();
  };
  const h = makeHarness();
  h.poller.poll(); // flying ship 1
  press(h, BTN.R3);
  expect(h.msgs).toEqual([{ kind: "control", shipId: null }]);
  h.state.controlledShipId = null;
  press(h, BTN.RB);
  press(h, BTN.LB);
  expect(h.msgs.slice(1)).toEqual([
    { kind: "control", shipId: 2 },
    { kind: "control", shipId: 5 }, // nothing before ship 1: round to the end
  ]);

  const run = makeHarness();
  run.state.run = {};
  press(run, BTN.R3);
  expect(run.msgs).toHaveLength(0);
});

test("a remapped button does its new job, and only that one", () => {
  const h = makeHarness();
  padBinds.val = swapPadBind(DEFAULT_PAD, "shield", BTN.L3);
  h.state.pad = makePad({ buttons: { [BTN.L3]: true } });
  h.poller.poll();
  // With no pair on B now, holding LT leaves B its plain job.
  h.state.pad = makePad({ buttons: { [BTN.LT]: true, [BTN.B]: true } });
  h.poller.poll();
  padBinds.val = DEFAULT_PAD;
  expect(h.msgs).toEqual([
    { kind: "action", actionId: 5 },
    { kind: "action", actionId: 4 },
  ]);
});

test("the controls menu takes the next button, and the game does not see it", () => {
  const h = makeHarness();
  const got: (number | null)[] = [];
  const hold = (...down: number[]) => {
    h.state.pad = makePad({
      buttons: Object.fromEntries(down.map((b) => [b, true])),
    });
    h.poller.poll();
  };
  hold(BTN.A); // the press that opened the row
  h.msgs.length = 0;
  padCapture.take = (bind) => got.push(bind);
  hold(BTN.A);
  hold();
  hold(BTN.X);
  hold();
  hold(BTN.LT);
  hold(BTN.LT, BTN.Y); // a pair
  padCapture.take = null;
  hold();
  padCapture.take = (bind) => got.push(bind);
  hold(BTN.LT);
  hold(); // alone, it counts when it is let go
  hold(BTN.START);
  padCapture.take = null;
  expect(got).toEqual([BTN.X, BTN.Y + ALT, BTN.LT, null]);
  expect(h.msgs.filter((m) => m.kind === "action")).toEqual([]);
  expect(h.state.paused).toBe(false);
});

test("what covers the menus takes the pad, and the press that ends it", () => {
  const { poller, state, menu, used } = makeHarness();
  state.menuOpen = true;
  state.covered = true;
  state.pad = makePad({ axes: [1, 0, 0, 0] });
  poller.poll();
  expect(state.covered).toBe(true);
  state.pad = makePad({ buttons: { [BTN.A]: true } });
  poller.poll();
  expect(state.covered).toBe(false);
  expect(menu).toEqual([]);
  expect(used).toHaveLength(2);
  // Still down: it is the same press.
  poller.poll();
  expect(menu.map((m) => m?.confirm)).toEqual([false]);
  state.pad = makePad();
  poller.poll();
  state.pad = makePad({ buttons: { [BTN.A]: true } });
  poller.poll();
  expect(menu.at(-1)?.confirm).toBe(true);
});
