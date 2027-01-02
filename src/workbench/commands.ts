// What the drydock and the gallery both do with a list of commands. The
// keyboard, the buttons, the palette and the sheet of keys all read that list,
// so a key shown is always the key that works.

import { chordOf, here, isTaken, keyCaps } from "./chords";

export interface Command {
  readonly id: string;
  readonly group: string;
  readonly label: string;
  /** Chords that run it, the one to show first. */
  readonly keys?: readonly string[];
  /** Works while typing in a field too. */
  readonly always?: boolean;
  /** Runs again while the key is down. */
  readonly repeats?: boolean;
  readonly enabled?: () => boolean;
  /** On or off, for commands that switch something. */
  readonly checked?: () => boolean;
  readonly run: () => void;
}

export const isEnabled = (c: Command): boolean => c.enabled?.() ?? true;

export const commandIn = (
  commands: readonly Command[],
  id: string,
): Command => {
  const hit = commands.find((c) => c.id === id);
  if (!hit) throw new Error(`no command: ${id}`);
  return hit;
};

/** The keys to show next to a command. */
export const shortcutOf = ({ keys }: Command): string | undefined =>
  keys && keyCaps(keys[0]).join(" ");

/** The dialogs of a tool: the palette, and the sheet of keys. */
export type Sheet = "palette" | "keys" | null;

export const sheetCommands = (
  group: string,
  show: (next: (now: Sheet) => Sheet) => void,
): readonly Command[] => [
  {
    id: "palette",
    group,
    label: "Find anything",
    keys: ["mod+k", "f3"],
    always: true,
    run: () => show((now) => (now === "palette" ? null : "palette")),
  },
  {
    id: "help",
    group,
    label: "Show the keys",
    keys: ["?"],
    run: () => show(() => "keys"),
  },
];

/** One press of a zoom key. */
const ZOOM_STEP = 1.15;

export interface Viewer {
  readonly playing: () => boolean;
  readonly play: () => void;
  readonly home: () => void;
  readonly zoom: (factor: number) => void;
  readonly enabled?: () => boolean;
}

/** What a hand does to any view of a thing that moves. */
export const viewCommands = ({
  playing,
  play,
  home,
  zoom,
  enabled,
}: Viewer): readonly Command[] => [
  {
    id: "home",
    group: "View",
    label: "Reset the view",
    keys: ["0", "home"],
    enabled,
    run: home,
  },
  {
    id: "zoom-in",
    group: "View",
    label: "Zoom in",
    keys: ["+", "="],
    repeats: true,
    enabled,
    run: () => zoom(ZOOM_STEP),
  },
  {
    id: "zoom-out",
    group: "View",
    label: "Zoom out",
    keys: ["-"],
    repeats: true,
    enabled,
    run: () => zoom(1 / ZOOM_STEP),
  },
  {
    id: "play",
    group: "View",
    label: "Play animation",
    keys: ["space"],
    enabled,
    checked: playing,
    run: play,
  },
];

const press = (e: KeyboardEvent, commands: readonly Command[]): void => {
  const chord = chordOf(e);
  const command = commands.find((c) => c.keys?.some((k) => here(k) === chord));
  if (!command || isTaken(e, command.always)) return;
  e.preventDefault();
  if (isEnabled(command) && (command.repeats || !e.repeat)) command.run();
};

/** One listener for all the keys. `first` may take a key before any command
 * does. An element that used the key has prevented its default. */
export const listen = (
  commands: () => readonly Command[],
  first: (e: KeyboardEvent) => boolean = () => false,
): (() => void) => {
  const onKey = (e: KeyboardEvent): void => {
    if (first(e)) e.preventDefault();
    else if (!e.defaultPrevented) press(e, commands());
  };
  addEventListener("keydown", onKey);
  return () => removeEventListener("keydown", onKey);
};
