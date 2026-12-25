// What the player is holding, and the button names that go with it. The last
// device used wins: a pad press turns the on-screen prompts into pad buttons,
// and a key or a mouse move turns them back.

import { Kbd } from "@ganymede/ui/components/kbd";
import tw from "@styled-cva/react";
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
  inputMode.subscribe(publish);
  // padNav presses keys of its own; only the player's count.
  window.addEventListener("keydown", (e) => e.isTrusted && toKeys(), true);
  window.addEventListener("pointerdown", (e) => e.isTrusted && toKeys(), true);
  // A bumped desk must not steal the prompts.
  window.addEventListener("pointermove", (e) => {
    if (Math.hypot(e.movementX, e.movementY) > 2) toKeys();
  });
};

/** `key` on a keyboard, or the names of `buttons` on the pad in use. */
export const usePrompt = (key: string, ...buttons: number[]): string => {
  const mode = useSignal(inputMode);
  return mode === "keys" ? key : buttonNames(mode, ...buttons);
};

const Hint = ({ button, text }: { button: string; text: string }) => (
  <span className="flex items-center gap-1.5">
    <Kbd>{button}</Kbd>
    {text}
  </span>
);

const HintRow = tw.div`
  flex flex-wrap justify-center gap-x-4 gap-y-1 font-mono text-[11px] text-frost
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

/** The keyboard and mouse layout. Matches runtime/input.ts. */
export const KEY_GUIDE: readonly GuideRow[] = [
  { keys: "WASD / arrows", action: "Steer" },
  { keys: "Space", action: "Fire" },
  { keys: "Shift", action: "Focus (slow + laser)" },
  { keys: "2 - 7", action: "Abilities" },
  { keys: "R", action: "Break / Nova special" },
  { keys: "I", action: "Inertial / direct stick" },
  { keys: "H", action: "Health bars" },
  { keys: "M", action: "Mute" },
  { keys: "C", action: "Codex" },
  { keys: "Click a ship", action: "Take control (autobattle)" },
  { keys: "Click empty space", action: "Release, or drop a ship (autobattle)" },
  { keys: "Shift + click", action: "Set a rally point (autobattle)" },
  { keys: "Z / X", action: "Launch reinforcements (autobattle)" },
];

/** The pad layout in flight. Matches runtime/gamepad.ts. */
export const padGuide = (family: PadFamily): GuideRow[] => {
  const n = (...b: number[]) => buttonNames(family, ...b);
  return [
    { keys: "Left stick / D-pad", action: "Steer" },
    { keys: `${n(BTN.RT)} / ${n(BTN.A)}`, action: "Fire" },
    { keys: `${n(BTN.LB)} (hold)`, action: "Focus (slow + laser)" },
    { keys: `${n(BTN.LB)} / ${n(BTN.RB)}`, action: "Change target" },
    { keys: n(BTN.B), action: "Boost" },
    { keys: n(BTN.X), action: "Missile" },
    { keys: n(BTN.Y), action: "Break / Nova special" },
    { keys: n(BTN.LT, BTN.A), action: "Mine" },
    { keys: n(BTN.LT, BTN.B), action: "Shield" },
    { keys: n(BTN.LT, BTN.X), action: "Cloak" },
    { keys: n(BTN.LT, BTN.Y), action: "Force field" },
    { keys: n(BTN.SELECT), action: "Inertial / direct stick" },
    {
      keys: `${n(BTN.RB)} / ${n(BTN.R3)}`,
      action: "Take / release a ship (autobattle)",
    },
  ];
};

export const HelpRow = ({ keys, action }: GuideRow) => (
  <div className="flex justify-between items-start gap-4 text-[10px]">
    <span className="text-frost/80 font-bold whitespace-nowrap">{keys}</span>
    <span className="text-mint/70 text-right">{action}</span>
  </div>
);
