// On/off choices about the HUD, kept between sessions.
import { type Kv, kv } from "~/drydock/env";
import { type Signal, signal } from "~/ui/signal";

const readPref = (storage: Kv, key: string): boolean => {
  try {
    return storage.getItem(key) !== "hidden";
  } catch {
    return true;
  }
};

/** A persistent switch that starts on. */
export const createHudPref = (
  name: string,
  storage: Kv = kv,
): Signal<boolean> => {
  const key = `ganymede.hud.${name}`;
  const shown = signal(readPref(storage, key));
  shown.subscribe(() => {
    try {
      storage.setItem(key, shown.val ? "shown" : "hidden");
    } catch {
      // Private-mode / quota failure: keep the live session working.
    }
  });
  return shown;
};
