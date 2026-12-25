// The controls menu: every action with the key or the pad button it has now.
// Pick a row, then press the key or button it should have. Escape and Start stay
// as they are, so there is always a way out.

import { Button } from "@ganymede/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogScroll,
  DialogTitle,
} from "@ganymede/ui/components/dialog";
import { Kbd } from "@ganymede/ui/components/kbd";
import { RadioGroup, RadioSegment } from "@ganymede/ui/components/radio-group";
import tw from "@styled-cva/react";
import { useEffect, useState } from "react";
import {
  canBindKey,
  codeOf,
  DEFAULT_KEYS,
  DEFAULT_PAD,
  type KeyAction,
  keyBinds,
  type PadAction,
  padBinds,
  padCapture,
  swapBind,
  swapPadBind,
} from "~/runtime/bindings";
import { type PadFamily, padFamily } from "~/runtime/gamepad";
import {
  createDialogStore,
  type DialogStore,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import { isTouchPrimary } from "./mobileControls";
import {
  bindName,
  inputMode,
  keyName,
  PadHints,
  padInUse,
  useKeyBinds,
} from "./padPrompts";
import { useSignal } from "./signal";

type Device = "keys" | "pad";
type Groups<A extends string> = readonly (readonly [
  title: string,
  rows: readonly (readonly [action: A, label: string])[],
])[];

const ABILITY_ROWS = [
  ["boost", "Boost"],
  ["missile", "Missile"],
  ["mine", "Mine"],
  ["shield", "Shield"],
  ["cloak", "Cloak"],
  ["field", "Force field"],
  ["special", "Break / Nova special"],
] as const;

const KEY_GROUPS: Groups<KeyAction> = [
  [
    "Flight",
    [
      ["up", "Up"],
      ["left", "Left"],
      ["down", "Down"],
      ["right", "Right"],
      ["fire", "Fire"],
      ["focus", "Focus (slow; tight fire on stages)"],
      ["target", "Change target"],
      ["direct", "Ship drifts / ship stops"],
    ],
  ],
  ["Abilities", ABILITY_ROWS],
  [
    "Game",
    [
      ["codex", "Codex"],
      ["hp", "Hull bars"],
      ["fullscreen", "Full screen"],
      ["mute", "Mute"],
      ["skip", "Next track"],
      ["launchA", "Launch from the left (autobattle)"],
      ["launchB", "Launch from the right (autobattle)"],
    ],
  ],
];

const PAD_GROUPS: Groups<PadAction> = [
  [
    "Flight",
    [
      ["fire", "Fire"],
      ["fire2", "Fire, second button"],
      ["focus", "Focus (hold) / last target"],
      ["target", "Next target / take a ship"],
      ["release", "Release the ship (autobattle)"],
      ["direct", "Ship drifts / ship stops"],
    ],
  ],
  ["Abilities", [["alt", "Hold for a second set"], ...ABILITY_ROWS]],
];

const labelIn = <A extends string>(groups: Groups<A>, action: A): string =>
  groups.flatMap(([, rows]) => rows).find(([a]) => a === action)?.[1] ?? action;

/** What a change did to the other rows. */
const describe = <A extends string>(
  groups: Groups<A>,
  before: Readonly<Record<A, unknown>>,
  after: Readonly<Record<A, unknown>>,
  action: A,
): string => {
  const moved = (Object.keys(after) as A[]).filter(
    (a) => a !== action && after[a] !== before[a],
  );
  const label = labelIn(groups, action);
  if (moved.length === 0) return `${label} is set.`;
  const others = moved.map((a) => labelIn(groups, a)).join(", ");
  return `${label} is set. Changed places with: ${others}.`;
};

const swallow = (e: KeyboardEvent) => e.preventDefault();

/** The next key or button press, and nothing else, goes to `done`. Null is a
 * change of mind: Escape, Start, a click, or the other device. */
const listen = (
  device: Device,
  done: (bind: string | number | null) => void,
): (() => void) => {
  const onKey = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopImmediatePropagation();
    // Letting go of Space would press the row again.
    window.addEventListener("keyup", swallow, { capture: true, once: true });
    const code = codeOf(e);
    if (e.key === "Escape") done(null);
    else if (device === "keys" && canBindKey(code)) done(code);
  };
  const onPointer = () => done(null);
  padCapture.take = (bind) => done(device === "pad" ? bind : null);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);
  return () => {
    padCapture.take = null;
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
  };
};

const Row = tw
  .button([
    "flex min-h-8 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-left text-xs",
    "outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent",
  ])
  .withProps({ type: "button" });

const Table = <A extends string>({
  device,
  groups,
  nameOf,
  onBind,
  say,
}: {
  device: Device;
  groups: Groups<A>;
  nameOf: (action: A) => string;
  onBind: (action: A, bind: string | number) => void;
  say: (text: string) => void;
}) => {
  const [waiting, setWaiting] = useState<A | null>(null);
  useEffect(() => {
    if (waiting === null) return;
    return listen(device, (bind) => {
      setWaiting(null);
      if (bind === null) say("");
      else onBind(waiting, bind);
    });
  }, [device, waiting, onBind, say]);
  const pick = (action: A, label: string) => {
    setWaiting(action);
    say(
      device === "keys"
        ? `Press a key for: ${label}. Esc cancels.`
        : `Press a button for: ${label}. Start or Esc cancels.`,
    );
  };
  return (
    <div className="gap-5 *:break-inside-avoid *:pb-4 min-[560px]:columns-2">
      {groups.map(([title, rows]) => (
        <MenuSection key={title} title={title}>
          <div className="flex flex-col">
            {rows.map(([action, label]) => (
              <Row
                key={action}
                aria-pressed={waiting === action}
                onClick={() => pick(action, label)}
              >
                {label}
                <Kbd className="shrink-0 whitespace-nowrap">
                  {waiting === action ? "…" : nameOf(action)}
                </Kbd>
              </Row>
            ))}
          </div>
        </MenuSection>
      ))}
    </div>
  );
};

/** The pad in use, else one that is plugged in. */
const knownFamily = (): PadFamily => {
  if (inputMode.val !== "keys") return inputMode.val;
  const pad = navigator.getGamepads?.().find((p) => p?.connected);
  return padFamily(pad?.id ?? "");
};

const bindKey =
  (say: (text: string) => void) =>
  (action: KeyAction, code: string | number) => {
    const before = keyBinds.val;
    keyBinds.val = swapBind(before, action, String(code));
    say(describe(KEY_GROUPS, before, keyBinds.val, action));
  };

const bindButton =
  (say: (text: string) => void) =>
  (action: PadAction, bind: string | number) => {
    const before = padBinds.val;
    padBinds.val = swapPadBind(before, action, Number(bind));
    say(
      padBinds.val === before
        ? "That button is held for the second set, so it cannot do this."
        : describe(PAD_GROUPS, before, padBinds.val, action),
    );
  };

const Controls = () => {
  const [device, setDevice] = useState<Device>(padInUse() ? "pad" : "keys");
  const [family] = useState(knownFamily);
  const [said, say] = useState("");
  const [binders] = useState(() => ({
    keys: bindKey(say),
    pad: bindButton(say),
  }));
  const keys = useKeyBinds();
  const pad = useSignal(padBinds);
  const reset = () => {
    if (device === "keys") keyBinds.val = DEFAULT_KEYS;
    else padBinds.val = DEFAULT_PAD;
    say("Back to the defaults.");
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Controls</DialogTitle>
        <DialogDescription role="status" className="min-h-10 sm:min-h-5">
          {said || "Pick an action, then press what it should be on."}
        </DialogDescription>
      </DialogHeader>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3">
        <RadioGroup
          $layout="segments"
          aria-label="Device"
          value={device}
          onValueChange={(next) => {
            setDevice(next as Device);
            say("");
          }}
        >
          <RadioSegment value="keys">Keyboard</RadioSegment>
          <RadioSegment value="pad">Controller</RadioSegment>
        </RadioGroup>
        <Button $variant="outline" $size="sm" onClick={reset}>
          Reset
        </Button>
      </div>
      <DialogScroll data-pad-scroll>
        {device === "keys" ? (
          <Table
            device="keys"
            groups={KEY_GROUPS}
            nameOf={(a) => keyName(keys[a])}
            onBind={binders.keys}
            say={say}
          />
        ) : (
          <Table
            device="pad"
            groups={PAD_GROUPS}
            nameOf={(a) => bindName(family, pad, a)}
            onBind={binders.pad}
            say={say}
          />
        )}
      </DialogScroll>
      <DialogFooter>
        <PadHints back="Close" />
      </DialogFooter>
    </>
  );
};

const ControlsDialog = ({ store }: { store: DialogStore }) => (
  <Dialog
    open={useDialogOpen(store)}
    onOpenChange={(next) => !next && store.close()}
  >
    <DialogContent $size="wide">
      <Controls />
    </DialogContent>
  </Dialog>
);

/** Opens the menu. A phone has its controls on the screen, so not there. */
export const ControlsButton = ({ onOpen }: { onOpen: () => void }) => {
  const mode = useSignal(inputMode);
  if (mode === "keys" && isTouchPrimary()) return null;
  return (
    <Button $variant="outline" onClick={onOpen}>
      Change controls
    </Button>
  );
};

export interface ControlsMenu {
  open: () => void;
  isOpen: () => boolean;
}

export const mountControls = (): ControlsMenu => {
  const store = createDialogStore(false);
  mountReactDialog(<ControlsDialog store={store} />);
  return { open: store.open, isOpen: store.isOpen };
};
