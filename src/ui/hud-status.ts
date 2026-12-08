// The optional HUD telemetry is a player preference, not part of the World.
import { type Kv, kv } from "~/drydock/env";
import { type Signal, signal } from "./signal";

const KEY = "ganymede.hud.status";

const loadStatus = (storage: Kv): boolean => {
  try {
    return storage.getItem(KEY) !== "hidden";
  } catch {
    return true;
  }
};

/** The shared HUD/settings signal; the current choice survives a reload. */
export const createStatusVisibility = (storage: Kv = kv): Signal<boolean> => {
  const shown = signal(loadStatus(storage));
  shown.subscribe(() => {
    try {
      storage.setItem(KEY, shown.val ? "shown" : "hidden");
    } catch {
      // Private-mode / quota failure: the current session still works.
    }
  });
  return shown;
};
