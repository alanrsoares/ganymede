// The press that ends the opening must do nothing else. A press is more than
// one event: a held key repeats and then goes up, and a finger clicks what is
// under it after it has left the glass.

import { canBindKey } from "~/runtime/bindings";

type Press = Pick<
  KeyboardEvent,
  "type" | "code" | "repeat" | "ctrlKey" | "metaKey" | "altKey" | "isTrusted"
>;

export const PRESS_EVENTS = [
  "keydown",
  "keyup",
  "pointerdown",
  "pointerup",
  "mousedown",
  "click",
] as const;

/** A reload or a switch to another window is not a press for the game. */
export const isOurs = (e: Omit<Press, "type" | "isTrusted">) =>
  !(e.ctrlKey || e.metaKey || e.altKey) &&
  (e.code === "Escape" || canBindKey(e.code));

/** Give it each event of PRESS_EVENTS. `takes` is true for one that must go no
 * further. */
export const createPressGate = (onPress: () => void) => {
  // "last": the opening is over, but the press that began in it is not.
  let state: "shut" | "last" | "open" = "shut";
  let down = false;
  const press = (next: typeof state) => {
    state = next;
    onPress();
  };
  const keyWhileShut = (e: Press): boolean => {
    if (!isOurs(e)) return false;
    // Down since before the opening: it is no answer to it.
    if (e.repeat) down = true;
    else press("last");
    return true;
  };
  const whileShut = (e: Press): boolean => {
    if (e.type === "keydown") return keyWhileShut(e);
    // A finger may start the sound when it leaves the glass, and not before.
    if (e.type === "pointerup") press("last");
    if (e.type === "click") press("open");
    if (e.type === "pointerdown") down = true;
    return !e.type.startsWith("pointer");
  };
  const whileLast = (e: Press): boolean => {
    // The pad clicks by script, and that is a press of its own.
    if (e.type === "pointerup" || !e.isTrusted) return false;
    // It would take the focus from the title. A finger's comes late.
    if (e.type === "mousedown" || (e.type === "keydown" && e.repeat))
      return true;
    state = "open";
    return e.type === "click" || e.type === "keyup";
  };
  return {
    takes: (e: Press): boolean =>
      state === "shut" ? whileShut(e) : state === "last" && whileLast(e),
    /** The opening is over, with a press or without one. */
    open: () => {
      if (state === "shut") state = down ? "last" : "open";
    },
  };
};
