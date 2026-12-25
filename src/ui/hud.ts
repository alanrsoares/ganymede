// The visibility of the top-right HUD status readout, kept between sessions.
import { type Kv, kv } from "~/drydock/env";
import { type Signal, signal } from "~/ui/signal";

const STATUS_KEY = "ganymede.hud.status";

const readStatusPref = (storage: Kv): boolean => {
  try {
    return storage.getItem(STATUS_KEY) !== "hidden";
  } catch {
    return true;
  }
};

const syncStatusAttr = (shown: boolean) => {
  if (typeof document !== "undefined") {
    document.body.dataset.statusHidden = shown ? "0" : "1";
  }
};

/** Persistent visibility signal for the top-right HUD status readout (#39). */
export const createStatusVisibility = (storage: Kv = kv): Signal<boolean> => {
  const shown = signal(readStatusPref(storage));
  syncStatusAttr(shown.val);
  shown.subscribe(() => {
    syncStatusAttr(shown.val);
    try {
      storage.setItem(STATUS_KEY, shown.val ? "shown" : "hidden");
    } catch {
      // Private-mode / quota failure: keep the live session working.
    }
  });
  return shown;
};
