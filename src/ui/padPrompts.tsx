// What the player is holding, and the button names that go with it. The last
// device used wins: a pad press turns the on-screen prompts into pad buttons,
// and a key or a mouse move turns them back.

import { Kbd } from "@ganymede/ui/components/kbd";
import tw from "@styled-cva/react";
import {
  type AbilityName,
  ALT,
  type KeyAction,
  type KeyBinds,
  keyAction,
  keyBinds,
  type PadAction,
  type PadBinds,
  padBinds,
} from "~/runtime/bindings";
import {
  BTN,
  backButton,
  confirmButton,
  type PadFamily,
  padFamily,
} from "~/runtime/gamepad";
import { signal, useSignal } from "./signal";

export type InputMode = "keys" | PadFamily;

export const inputMode = signal<InputMode>("keys");
export const padInUse = (): boolean => inputMode.val !== "keys";

const XBOX: Record<number, string> = {
  [BTN.A]: "A",
  [BTN.B]: "B",
  [BTN.X]: "X",
  [BTN.Y]: "Y",
  [BTN.LB]: "LB",
  [BTN.RB]: "RB",
  [BTN.LT]: "LT",
  [BTN.RT]: "RT",
  [BTN.SELECT]: "View",
  [BTN.START]: "Menu",
  [BTN.L3]: "LS",
  [BTN.R3]: "RS",
};

const NAMES: Record<PadFamily, Record<number, string>> = {
  xbox: XBOX,
  playstation: {
    ...XBOX,
    [BTN.A]: "✕",
    [BTN.B]: "○",
    [BTN.X]: "□",
    [BTN.Y]: "△",
    [BTN.LB]: "L1",
    [BTN.RB]: "R1",
    [BTN.LT]: "L2",
    [BTN.RT]: "R2",
    [BTN.SELECT]: "Create",
    [BTN.START]: "Options",
    [BTN.L3]: "L3",
    [BTN.R3]: "R3",
  },
  // The browser numbers buttons by place, and Nintendo swaps A/B and X/Y.
  nintendo: {
    ...XBOX,
    [BTN.A]: "B",
    [BTN.B]: "A",
    [BTN.X]: "Y",
    [BTN.Y]: "X",
    [BTN.LB]: "L",
    [BTN.RB]: "R",
    [BTN.LT]: "ZL",
    [BTN.RT]: "ZR",
    [BTN.SELECT]: "−",
    [BTN.START]: "+",
  },
};

export const buttonNames = (
  family: PadFamily,
  ...buttons: readonly number[]
): string => buttons.map((b) => NAMES[family][b]).join(" + ");

/** The button, or the two buttons, behind an action. */
export const bindName = (
  family: PadFamily,
  binds: PadBinds,
  action: PadAction,
): string => {
  const bind = binds[action];
  return bind >= ALT
    ? buttonNames(family, binds.alt, bind - ALT)
    : buttonNames(family, bind);
};

// --- Key names --------------------------------------------------------------

const KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
};

/** What the player's own layout prints on each key, where the browser tells. */
const layout = signal<ReadonlyMap<string, string>>(new Map());

/** The print on a key, from its place. */
export const keyName = (code: string): string => {
  // A French top row prints "é" before "2", but players call it 2.
  if (code.startsWith("Digit")) return code.slice(5);
  return (
    layout.val.get(code)?.toUpperCase() ??
    KEY_NAMES[code] ??
    code.replace(/^Key/, "").replace(/([a-z])([A-Z\d])/g, "$1 $2")
  );
};

export const keyNames = (
  binds: KeyBinds,
  ...actions: readonly KeyAction[]
): string => actions.map((a) => keyName(binds[a])).join(" ");

export const steerKeys = (binds: KeyBinds): string => {
  const names = (["up", "left", "down", "right"] as const).map((a) =>
    keyName(binds[a]),
  );
  const keys = names.join(names.every((n) => n.length === 1) ? "" : " ");
  return keyAction("ArrowUp") === "up" ? `${keys} / arrows` : keys;
};

export const FUEL_ABILITIES = [
  "mine",
  "missile",
  "boost",
  "shield",
  "cloak",
  "field",
] as const satisfies readonly AbilityName[];

interface LayoutSource {
  keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> };
}

const readLayout = async () => {
  const map = await (navigator as LayoutSource).keyboard
    ?.getLayoutMap?.()
    .catch(() => null);
  if (map) layout.val = map;
};

/** A pad was used. */
export const notePad = (padId: string): void => {
  inputMode.val = padFamily(padId);
};

const toKeys = () => {
  inputMode.val = "keys";
};

/** Follow the keyboard and the mouse, and publish the mode to the stylesheet. */
export const watchInputMode = (): void => {
  const publish = () => {
    document.body.dataset.input = padInUse() ? "pad" : "keys";
  };
  publish();
  void readLayout();
  inputMode.subscribe(publish);
  // padNav presses keys of its own; only the player's count.
  window.addEventListener("keydown", (e) => e.isTrusted && toKeys(), true);
  // The switch takes the button line out of a menu, which moves the button that
  // is under the finger. So a press on a control counts once it has landed.
  window.addEventListener("click", (e) => e.isTrusted && toKeys(), true);
  window.addEventListener(
    "pointerdown",
    (e) => e.isTrusted && e.target instanceof HTMLCanvasElement && toKeys(),
    true,
  );
  // A bumped desk must not steal the prompts.
  window.addEventListener("pointermove", (e) => {
    if (e.buttons === 0 && Math.hypot(e.movementX, e.movementY) > 2) toKeys();
  });
};

/** `key` on a keyboard, or the names of `buttons` on the pad in use. */
export const usePrompt = (key: string, ...buttons: number[]): string => {
  const mode = useSignal(inputMode);
  return mode === "keys" ? key : buttonNames(mode, ...buttons);
};

/** The key names, up to date in a component. */
export const useKeyBinds = (): KeyBinds => {
  useSignal(layout);
  return useSignal(keyBinds);
};

/** Where an ability is, on the device in use. */
export const useBindName = (action: AbilityName): string => {
  const mode = useSignal(inputMode);
  const keys = useKeyBinds();
  const pad = useSignal(padBinds);
  return mode === "keys" ? keyName(keys[action]) : bindName(mode, pad, action);
};

const Hint = ({ button, text }: { button: string; text: string }) => (
  <span className="flex items-center gap-1.5">
    <Kbd>{button}</Kbd>
    {text}
  </span>
);

const HintRow = tw.div`
  flex flex-wrap justify-center gap-x-4 gap-y-1 font-mono text-2xs text-frost
`;

/** The button line at the foot of a menu. Nothing without a pad. */
export const PadHints = ({
  back,
  start,
  className,
}: {
  back?: string;
  start?: string;
  className?: string;
}) => {
  const mode = useSignal(inputMode);
  if (mode === "keys") return null;
  return (
    <HintRow className={className}>
      <Hint button={buttonNames(mode, confirmButton(mode))} text="Select" />
      {back && (
        <Hint button={buttonNames(mode, backButton(mode))} text={back} />
      )}
      {start && <Hint button={buttonNames(mode, BTN.START)} text={start} />}
    </HintRow>
  );
};

export interface GuideRow {
  keys: string;
  action: string;
}

/** The keyboard and mouse layout. */
export const keyGuide = (binds: KeyBinds): GuideRow[] => {
  const n = (...a: KeyAction[]) => keyNames(binds, ...a);
  return [
    { keys: steerKeys(binds), action: "Steer" },
    { keys: n("fire"), action: "Fire" },
    { keys: n("focus"), action: "Focus (slow; tight fire on stages)" },
    { keys: n("target"), action: "Change target" },
    { keys: n(...FUEL_ABILITIES), action: "Abilities" },
    { keys: n("special"), action: "Break / Nova special" },
    { keys: n("direct"), action: "Ship drifts / ship stops" },
    { keys: n("hp"), action: "Hull bars" },
    { keys: n("mute"), action: "Mute" },
    { keys: n("codex"), action: "Codex" },
    { keys: "Click a ship", action: "Take control (autobattle)" },
    {
      keys: "Click empty space",
      action: "Release, or drop a ship (autobattle)",
    },
    { keys: "Shift + click", action: "Set a rally point (autobattle)" },
    {
      keys: n("launchA", "launchB"),
      action: "Launch reinforcements (autobattle)",
    },
  ];
};

/** The pad layout in flight. */
export const padGuide = (family: PadFamily, binds: PadBinds): GuideRow[] => {
  const n = (a: PadAction) => bindName(family, binds, a);
  return [
    { keys: "Left stick / D-pad", action: "Steer" },
    { keys: "Right stick", action: "Aim by hand" },
    { keys: `${n("fire")} / ${n("fire2")}`, action: "Fire" },
    {
      keys: `${n("focus")} (hold)`,
      action: "Focus (slow; tight fire on stages)",
    },
    { keys: `${n("focus")} / ${n("target")}`, action: "Change target" },
    { keys: n("boost"), action: "Boost" },
    { keys: n("missile"), action: "Missile" },
    { keys: n("special"), action: "Break / Nova special" },
    { keys: n("mine"), action: "Mine" },
    { keys: n("shield"), action: "Shield" },
    { keys: n("cloak"), action: "Cloak" },
    { keys: n("field"), action: "Force field" },
    { keys: n("direct"), action: "Ship drifts / ship stops" },
    {
      keys: `${n("target")} / ${n("release")}`,
      action: "Take / release a ship (autobattle)",
    },
  ];
};

export const HelpRow = ({ keys, action }: GuideRow) => (
  <div className="flex justify-between items-start gap-4 text-3xs">
    <span className="text-frost/80 font-bold whitespace-nowrap">{keys}</span>
    <span className="text-mint/70 text-right">{action}</span>
  </div>
);
