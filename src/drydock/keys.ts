// One keyboard listener. A running transform gets every key first; after that
// a chord looks up its command.

import { isTaken } from "~/ui/chords";
import { commandFor, isEnabled } from "./commands";
import { transformKey } from "./modal";

const onKey = (e: KeyboardEvent): void => {
  const steered = transformKey(e);
  const command = steered ? undefined : commandFor(e);
  if (!steered && (!command || isTaken(e, command.always))) return;
  e.preventDefault();
  if (command && isEnabled(command) && !e.repeat) command.run();
};

export const wireKeys = (): void => addEventListener("keydown", onKey);
