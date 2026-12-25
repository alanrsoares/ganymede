// The bottom line: what the mouse and the keys do right now, and what just
// happened.

import type { ReactElement } from "react";
import { running } from "~/drydock/modal";
import { sel, view } from "~/drydock/store";

type HintList = readonly (readonly [keys: string, does: string])[];

const HINTS = {
  running: [
    ["X Y Z", "one axis"],
    ["⇧ X Y Z", "one plane"],
    ["0–9", "exact amount"],
    ["Ctrl", "snap"],
    ["⇧", "fine"],
    ["Enter", "keep"],
    ["Esc", "cancel"],
  ],
  picked: [
    ["G", "move"],
    ["R", "rotate"],
    ["S", "scale"],
    ["⇧ D", "duplicate"],
    ["X", "delete"],
    ["H", "hide"],
    [".", "zoom to it"],
  ],
  idle: [
    ["Click", "select"],
    ["⇧ click", "add to selection"],
    ["Drag", "turn"],
    ["⇧ drag", "pan"],
    ["Scroll", "zoom"],
  ],
  flight: [
    ["Drag", "turn"],
    ["⇧ drag", "pan"],
    ["Scroll", "zoom"],
    ["Space", "pause"],
    ["P", "back to editing"],
  ],
} as const satisfies Record<string, HintList>;

const hints = (): HintList => {
  if (running()) return HINTS.running;
  if (!view.design) return HINTS.flight;
  return sel.part < 0 ? HINTS.idle : HINTS.picked;
};

export const StatusBar = (): ReactElement => (
  <footer className="flex h-6 items-center gap-4 overflow-hidden px-2 text-[11px] whitespace-nowrap text-muted-foreground">
    {hints().map(([keys, does]) => (
      <span key={keys}>
        <kbd className="mr-1.5 font-[inherit] font-semibold text-foreground">
          {keys}
        </kbd>
        {does}
      </span>
    ))}
    <span role="status" className="ml-auto text-foreground">
      {view.status}
    </span>
  </footer>
);
