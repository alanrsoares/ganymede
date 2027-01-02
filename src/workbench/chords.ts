// Key chords for the tools with a command list, the drydock and the gallery:
// how a key press reads, how it is printed, and who has the first right to it.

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

/** The chord as `chordOf` reads it here: only a Mac has a Ctrl beside mod. */
export const here = (chord: string): string =>
  isMac ? chord : chord.replace("ctrl+", "mod+");

const SYMBOLS: Record<string, string> = {
  space: "Space",
  escape: "Esc",
  delete: "Del",
  backspace: "⌫",
  home: "Home",
  numdecimal: "Num .",
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  shift: "⇧",
  mod: isMac ? "⌘" : "Ctrl",
  ctrl: isMac ? "⌃" : "Ctrl",
  alt: isMac ? "⌥" : "Alt",
};

/** The keys of a chord, as they are printed on the keyboard. */
export const keyCaps = (chord: string): string[] =>
  // A plus at either end is the key itself.
  chord
    .split(/(?<=.)\+(?=.)/)
    .map((k) => SYMBOLS[k] ?? k.toUpperCase().replace(/^NUM/, "Num "));

/** A field reads every key. A slider reads only the ones that move it, so the
 * letters still work after a drag on it. */
const isTyping = ({ key, target: t }: KeyboardEvent): boolean =>
  t instanceof HTMLInputElement
    ? t.type !== "range" || /^(Arrow|Page|Home$|End$)/.test(key)
    : t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

/** An open menu or a dialog reads letters itself. The menu bar does not count:
 * it keeps the focus after its menu closes. */
const inPopup = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest('[role="menu"], [role="dialog"]') !== null;

/** Space presses a focused button, and letters belong to a field or a menu. */
export const isTaken = (e: KeyboardEvent, always = false): boolean =>
  (e.key === " " && e.target instanceof HTMLButtonElement) ||
  (!always && (isTyping(e) || inPopup(e.target)));
