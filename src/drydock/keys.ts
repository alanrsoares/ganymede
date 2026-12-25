// One keyboard listener. A running transform gets every key first; after that
// a chord looks up its command.

import { commandFor, isEnabled } from "./commands";
import { transformKey } from "./modal";

const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLInputElement ||
  t instanceof HTMLTextAreaElement ||
  t instanceof HTMLSelectElement;

/** An open menu or a dialog reads letters itself. The menu bar does not count:
 * it keeps the focus after its menu closes. */
const inPopup = (t: EventTarget | null): boolean =>
  t instanceof Element && t.closest('[role="menu"], [role="dialog"]') !== null;

/** Space presses a focused button, and letters belong to a field or a menu. */
const isTaken = ({ key, target }: KeyboardEvent, always = false): boolean =>
  (key === " " && target instanceof HTMLButtonElement) ||
  (!always && (isTyping(target) || inPopup(target)));

const onKey = (e: KeyboardEvent): void => {
  const steered = transformKey(e);
  const command = steered ? undefined : commandFor(e);
  if (!steered && (!command || isTaken(e, command.always))) return;
  e.preventDefault();
  if (command && isEnabled(command) && !e.repeat) command.run();
};

export const wireKeys = (): void => addEventListener("keydown", onKey);
