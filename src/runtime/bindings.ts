// What each key and pad button does. The player can change both, and the choice
// outlives the session. The input layers, the prompts and the controls menu all
// read these two tables, so none of them can disagree.

import { type Kv, kv } from "~/drydock/env";
import { signal } from "~/ui/signal";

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
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

/** The sim's action id behind each ability. */
export const ACTION_ID = {
  boost: 4,
  missile: 3,
  special: 9,
  mine: 2,
  shield: 5,
  cloak: 6,
  field: 7,
} as const;
export type AbilityName = keyof typeof ACTION_ID;
export const ABILITY_NAMES = Object.keys(ACTION_ID) as AbilityName[];

// Keys go by place (`KeyboardEvent.code`), not by letter: WASD is then one hand
// shape on every layout, and Shift does not turn a "2" into something else.
export const DEFAULT_KEYS = {
  up: "KeyW",
  down: "KeyS",
  left: "KeyA",
  right: "KeyD",
  fire: "Space",
  focus: "Shift",
  target: "KeyE",
  mine: "Digit2",
  missile: "Digit3",
  boost: "Digit4",
  shield: "Digit5",
  cloak: "Digit6",
  field: "Digit7",
  special: "KeyR",
  codex: "KeyC",
  direct: "KeyI",
  hp: "KeyH",
  mute: "KeyM",
  skip: "Period",
  fullscreen: "KeyF",
  launchA: "KeyZ",
  launchB: "KeyX",
};
export type KeyAction = keyof typeof DEFAULT_KEYS;
export type KeyBinds = Readonly<Record<KeyAction, string>>;

/** These work as well, until the player gives the key another job. */
const SPARE_KEYS: Readonly<Record<string, KeyAction>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Digit1: "fire",
  Tab: "target",
};

/** Added to a button that needs the `alt` button held. */
export const ALT = 32;

export const DEFAULT_PAD = {
  fire: BTN.RT as number,
  fire2: BTN.A as number,
  focus: BTN.LB as number,
  target: BTN.RB as number,
  boost: BTN.B as number,
  missile: BTN.X as number,
  special: BTN.Y as number,
  alt: BTN.LT as number,
  mine: BTN.A + ALT,
  shield: BTN.B + ALT,
  cloak: BTN.X + ALT,
  field: BTN.Y + ALT,
  direct: BTN.SELECT as number,
  release: BTN.R3 as number,
};
export type PadAction = keyof typeof DEFAULT_PAD;
export type PadBinds = Readonly<Record<PadAction, number>>;

/** Start always pauses, and the D-pad always steers. */
export const canBindButton = (button: number): boolean =>
  button >= 0 && button < BTN.DPAD_UP && button !== BTN.START;

/** Escape is the way out of everything, and the browser owns the rest. */
export const canBindKey = (code: string): boolean =>
  code !== "" && !/^(Escape|Control|Alt|Meta|OS|F\d|ContextMenu)/.test(code);

/** Either Shift is the same key. */
export const codeOf = (e: Pick<KeyboardEvent, "code">): string =>
  e.code.startsWith("Shift") ? "Shift" : e.code;

const holderOf = <A extends string, V>(
  binds: Readonly<Record<A, V>>,
  value: V,
): A | undefined => (Object.keys(binds) as A[]).find((a) => binds[a] === value);

/** Give `value` to `action`. Whoever had it takes the old one, so nothing is
 * ever left without a button. */
export const swapBind = <A extends string, V>(
  binds: Readonly<Record<A, V>>,
  action: NoInfer<A>,
  value: V,
): Readonly<Record<A, V>> => {
  const holder = holderOf(binds, value);
  const next: Record<A, V> = { ...binds };
  next[action] = value;
  if (holder && holder !== action) next[holder] = binds[action];
  return next;
};

/** Like `swapBind`, but the `alt` button trades places in every chord too: a
 * chord on the button that holds the chord could not be pressed. */
export const swapPadBind = (
  binds: PadBinds,
  action: PadAction,
  value: number,
): PadBinds => {
  if (action !== "alt" && value !== binds.alt)
    return swapBind<PadAction, number>(binds, action, value);
  const from = binds[action];
  if (from >= ALT) return binds; // `alt` itself cannot need `alt`
  const to = value % ALT;
  const trade = (v: number) => {
    const button = v % ALT;
    if (button === from) return v - button + to;
    return button === to ? v - button + from : v;
  };
  return Object.fromEntries(
    Object.entries(binds).map(([a, v]) => [a, trade(v)]),
  ) as PadBinds;
};

const STORE_KEY = "ganymede.controls.v1";

/** Saved binds over the defaults. A table that does not hold together (a bad
 * value, or one key with two jobs) is dropped whole. */
const restore = <T extends Record<string, string | number>>(
  defaults: T,
  saved: unknown,
  ok: (v: never) => boolean,
): T => {
  if (typeof saved !== "object" || saved === null) return defaults;
  const raw = saved as Record<string, unknown>;
  const next = Object.entries(defaults).map(([a, v]) => [a, raw[a] ?? v]);
  const values = next.map(([, v]) => v);
  const sound =
    values.every((v, i) => {
      return typeof v === typeof Object.values(defaults)[i] && ok(v as never);
    }) && new Set(values).size === values.length;
  return sound ? (Object.fromEntries(next) as T) : defaults;
};

export const readBinds = (storage: Kv): { keys: KeyBinds; pad: PadBinds } => {
  let saved: { keys?: unknown; pad?: unknown } = {};
  try {
    saved = JSON.parse(storage.getItem(STORE_KEY) ?? "{}") ?? {};
  } catch {
    // Corrupt or blocked storage: play on the defaults.
  }
  return {
    keys: restore(DEFAULT_KEYS, saved.keys, canBindKey),
    pad: restore(
      DEFAULT_PAD,
      saved.pad,
      (v: number) => Number.isInteger(v) && canBindButton(v % ALT) && v < 64,
    ),
  };
};

const start = readBinds(kv);
export const keyBinds = signal<KeyBinds>(start.keys);
export const padBinds = signal<PadBinds>(start.pad);

const save = () => {
  try {
    const { val: keys } = keyBinds;
    kv.setItem(STORE_KEY, JSON.stringify({ keys, pad: padBinds.val }));
  } catch {
    // Private mode: the change lasts for this session.
  }
};
keyBinds.subscribe(save);
padBinds.subscribe(save);

export const keyAction = (code: string): KeyAction | undefined =>
  holderOf(keyBinds.val, code) ?? SPARE_KEYS[code];

/** Set while the controls menu waits for a button. The poller then sends the
 * next press here (null: Start, to cancel) and to nothing else. */
export const padCapture: { take: ((bind: number | null) => void) | null } = {
  take: null,
};
