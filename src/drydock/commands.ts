// Every action in the drydock, once. The keyboard, the menus, the context menu,
// the tool shelf and the command palette all read this list, so a key shown is
// always the key that works.

import { type PrimDef, SHIP_CLASSES } from "~/hull/catalog";
import { AXIS_VIEWS, type AxisView, HOME, viewLabel } from "./camera";
import { startTransform } from "./modal";
import { PRIM_KINDS, primLabel } from "./ops";
import {
  addPart,
  canDelete,
  copyRecipe,
  delPart,
  dupPart,
  exportHull,
  flyTo,
  frameSelected,
  hidden,
  hideSelected,
  importHull,
  isDirty,
  isolate,
  redo,
  redoLabel,
  resetClass,
  revertClass,
  saveHulls,
  sel,
  selectAll,
  selectPart,
  setCls,
  setDesign,
  setLevel,
  setView,
  showAll,
  type Tool,
  toggle,
  toggleMirror,
  undo,
  undoLabel,
  view,
} from "./store";

export type Group = "File" | "Edit" | "Add" | "Part" | "View" | "Hull";

export interface Command {
  readonly id: string;
  readonly group: Group;
  readonly label: string;
  /** Chords that run it, the one to show first. */
  readonly keys?: readonly string[];
  /** Works while typing in a field too. */
  readonly always?: boolean;
  readonly enabled?: () => boolean;
  /** On or off, for commands that switch something. */
  readonly checked?: () => boolean;
  readonly run: () => void;
}

const editing = (): boolean => view.design;
const picked = (): boolean => view.design && sel.part >= 0;

const file: Command[] = [
  {
    id: "save",
    group: "File",
    label: "Save all hulls",
    keys: ["mod+s"],
    always: true,
    enabled: () => isDirty(),
    run: saveHulls,
  },
  {
    id: "revert",
    group: "File",
    label: "Go back to the last save",
    enabled: () => isDirty(view.cls),
    run: revertClass,
  },
  {
    id: "reset",
    group: "File",
    label: "Load the original hull",
    run: resetClass,
  },
  {
    id: "copy-recipe",
    group: "File",
    label: "Copy as TypeScript",
    run: copyRecipe,
  },
  { id: "copy-hull", group: "File", label: "Copy as JSON", run: exportHull },
  {
    id: "paste-hull",
    group: "File",
    label: "Replace with JSON from the clipboard",
    run: importHull,
  },
];

const edit: Command[] = [
  {
    id: "undo",
    group: "Edit",
    label: "Undo",
    keys: ["mod+z"],
    enabled: () => undoLabel() !== null,
    run: undo,
  },
  {
    id: "redo",
    group: "Edit",
    label: "Redo",
    keys: ["mod+shift+z", "mod+y"],
    enabled: () => redoLabel() !== null,
    run: redo,
  },
  {
    id: "select-all",
    group: "Edit",
    label: "Select all",
    keys: ["a"],
    enabled: editing,
    run: selectAll,
  },
  {
    id: "select-none",
    group: "Edit",
    label: "Select none",
    keys: ["alt+a", "escape"],
    enabled: picked,
    run: () => selectPart(-1),
  },
  {
    id: "palette",
    group: "Edit",
    label: "Find a command",
    keys: ["mod+k", "f3", "?"],
    always: true,
    run: () => setView({ palette: true }),
  },
];

const add = PRIM_KINDS.map(
  (kind: PrimDef["kind"]): Command => ({
    id: `add-${kind}`,
    group: "Add",
    label: `Add ${primLabel(kind)}`,
    enabled: editing,
    run: () => addPart(kind),
  }),
);

const part: Command[] = [
  {
    id: "move",
    group: "Part",
    label: "Move",
    keys: ["g"],
    enabled: picked,
    run: () => startTransform("move"),
  },
  {
    id: "rotate",
    group: "Part",
    label: "Rotate",
    keys: ["r"],
    enabled: picked,
    run: () => startTransform("rotate"),
  },
  {
    id: "scale",
    group: "Part",
    label: "Scale",
    keys: ["s"],
    enabled: picked,
    run: () => startTransform("scale"),
  },
  {
    id: "duplicate",
    group: "Part",
    label: "Duplicate",
    keys: ["shift+d"],
    enabled: picked,
    run: () => {
      dupPart();
      startTransform("move");
    },
  },
  {
    id: "mirror",
    group: "Part",
    label: "Mirror left and right",
    keys: ["ctrl+m"],
    enabled: picked,
    run: toggleMirror,
  },
  {
    id: "hide",
    group: "Part",
    label: "Hide",
    keys: ["h"],
    enabled: picked,
    run: hideSelected,
  },
  {
    id: "show-all",
    group: "Part",
    label: "Show hidden parts",
    keys: ["alt+h"],
    enabled: () => hidden.size > 0,
    run: showAll,
  },
  {
    id: "isolate",
    group: "Part",
    label: "Show only the selection",
    keys: ["/"],
    enabled: () => picked() || hidden.size > 0,
    checked: () => hidden.size > 0,
    run: isolate,
  },
  {
    id: "delete",
    group: "Part",
    label: "Delete",
    keys: ["x", "delete", "backspace"],
    enabled: () => view.design && canDelete(),
    run: delPart,
  },
];

const AXIS_KEYS: Partial<Record<AxisView, string>> = {
  "+y": "1",
  "+x": "3",
  "+z": "7",
};

const lookAlong = (axis: AxisView): void => {
  const { yaw, pitch } = AXIS_VIEWS[axis];
  flyTo({ yaw, pitch });
};

/** The axis ball: a second click on the same axis goes round to its back. */
export const lookOrFlip = (axis: AxisView): void => {
  const back = (axis[0] === "+" ? "-" : "+") + axis[1];
  const there = viewLabel(view) === AXIS_VIEWS[axis].label;
  lookAlong(there ? (back as AxisView) : axis);
};

const views = (Object.keys(AXIS_VIEWS) as AxisView[]).map((axis): Command => {
  const key = AXIS_KEYS[axis];
  return {
    id: `view${axis}`,
    group: "View",
    label: `${AXIS_VIEWS[axis].label} view`,
    ...(key ? { keys: [`alt+${key}`, `num${key}`] } : {}),
    run: () => lookAlong(axis),
  };
});

const look: Command[] = [
  {
    id: "home",
    group: "View",
    label: "Reset the view",
    keys: ["home"],
    run: () => flyTo(HOME),
  },
  {
    id: "frame",
    group: "View",
    label: "Zoom to the selection",
    keys: [".", "numdecimal"],
    run: frameSelected,
  },
  ...views,
  {
    id: "flight",
    group: "View",
    label: "Flight preview",
    keys: ["p"],
    checked: () => !view.design,
    run: () => setDesign(!view.design),
  },
  {
    id: "play",
    group: "View",
    label: "Play animation",
    keys: ["space"],
    checked: () => !view.paused,
    run: () => toggle("paused"),
  },
  {
    id: "spin",
    group: "View",
    label: "Turntable in flight",
    checked: () => view.spin,
    run: () => toggle("spin"),
  },
  {
    id: "bank",
    group: "View",
    label: "Bank from side to side in flight",
    checked: () => view.bank,
    run: () => toggle("bank"),
  },
  {
    id: "grid",
    group: "View",
    label: "Grid",
    checked: () => view.grid,
    run: () => toggle("grid"),
  },
  {
    id: "mono",
    group: "View",
    label: "Plain grey instead of team color",
    checked: () => view.mono,
    run: () => toggle("mono"),
  },
  {
    id: "sidebar",
    group: "View",
    label: "Sidebar",
    keys: ["n"],
    checked: () => view.sidebar,
    run: () => toggle("sidebar"),
  },
];

const hull: Command[] = [
  ...SHIP_CLASSES.map(
    (cls, i): Command => ({
      id: `hull-${cls}`,
      group: "Hull",
      label: `Open ${cls}`,
      keys: [`${i + 1}`],
      checked: () => view.cls === cls,
      run: () => setCls(cls),
    }),
  ),
  {
    id: "rank-up",
    group: "Hull",
    label: "Rank up",
    keys: ["]"],
    enabled: () => view.level < 5,
    run: () => setLevel(view.level + 1),
  },
  {
    id: "rank-down",
    group: "Hull",
    label: "Rank down",
    keys: ["["],
    enabled: () => view.level > 1,
    run: () => setLevel(view.level - 1),
  },
];

export const COMMANDS: readonly Command[] = [
  ...file,
  ...edit,
  ...add,
  ...part,
  ...look,
  ...hull,
];

export const commandById = (id: string): Command => {
  const hit = COMMANDS.find((c) => c.id === id);
  if (!hit) throw new Error(`no command: ${id}`);
  return hit;
};

export const isEnabled = (c: Command): boolean => c.enabled?.() ?? true;

export const setTool = (tool: Tool): void => setView({ tool });

// --- chords -------------------------------------------------------------------

const isMac =
  typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

type KeyPress = Pick<
  KeyboardEvent,
  "key" | "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey"
>;

const NAMED: Record<string, string> = { " ": "space" };

const keyName = ({ key, code, altKey }: KeyPress): string => {
  if (code.startsWith("Numpad") && code !== "NumpadEnter")
    return `num${code.slice(6).toLowerCase()}`;
  // Alt types a symbol on a Mac, so read the key itself.
  const plain = altKey ? /^(?:Key|Digit)(.)$/.exec(code)?.[1] : undefined;
  return (plain ?? NAMED[key] ?? key).toLowerCase();
};

/** "mod+shift+z": mod is Cmd on a Mac and Ctrl elsewhere. */
export const chordOf = (e: KeyPress, mac = isMac): string => {
  const mod = mac ? e.metaKey : e.ctrlKey;
  const name = keyName(e);
  // A symbol such as "?" already says that Shift was down.
  const shift = e.shiftKey && !/^[^a-z0-9]$/.test(name);
  return [
    mod && "mod",
    mac && e.ctrlKey && "ctrl",
    e.altKey && "alt",
    shift && "shift",
    name,
  ]
    .filter(Boolean)
    .join("+");
};

const chordKeys = (mac: boolean): Map<string, Command> =>
  new Map(
    COMMANDS.flatMap((c) =>
      (c.keys ?? []).map(
        (chord) => [mac ? chord : chord.replace("ctrl+", "mod+"), c] as const,
      ),
    ),
  );
const byChord = chordKeys(isMac);

export const commandFor = (e: KeyPress): Command | undefined =>
  byChord.get(chordOf(e));

const SYMBOLS: Record<string, string> = {
  space: "Space",
  escape: "Esc",
  delete: "Del",
  backspace: "⌫",
  home: "Home",
  shift: "⇧",
  mod: isMac ? "⌘" : "Ctrl",
  ctrl: isMac ? "⌃" : "Ctrl",
  alt: isMac ? "⌥" : "Alt",
};

/** The keys of a chord, as they are printed on the keyboard. */
export const keyCaps = (chord: string): string[] =>
  chord.split("+").map((k) => SYMBOLS[k] ?? k.toUpperCase());

/** The keys to show next to a command. */
export const shortcutOf = ({ keys }: Command): string | undefined =>
  keys && keyCaps(keys[0]).join(" ");
