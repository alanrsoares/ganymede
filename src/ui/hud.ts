// On/off choices about the HUD, kept between sessions.
import { type Kv, kv } from "~/drydock/env";
import { type Signal, signal } from "~/ui/signal";

const readPref = (storage: Kv, key: string, first: boolean): boolean => {
  try {
    const kept = storage.getItem(key);
    return kept === null ? first : kept !== "hidden";
  } catch {
    return first;
  }
};

/** A persistent switch. It starts on, unless `first` says otherwise. */
export const createHudPref = (
  name: string,
  storage: Kv = kv,
  first = true,
): Signal<boolean> => {
  const key = `ganymede.hud.${name}`;
  const shown = signal(readPref(storage, key, first));
  shown.subscribe(() => {
    try {
      storage.setItem(key, shown.val ? "shown" : "hidden");
    } catch {
      // Private-mode / quota failure: keep the live session working.
    }
  });
  return shown;
};
