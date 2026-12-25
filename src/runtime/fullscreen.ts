// The full screen, as one switch. The page asks for it itself in a browser and
// in the desktop app, so there is one state to read.

import { createHudPref } from "~/ui/hud";
import { signal } from "~/ui/signal";

const hasDom = typeof document !== "undefined";

/** An iPhone cannot do it. */
export const canFullscreen = hasDom && document.fullscreenEnabled === true;
export const isFullscreen = signal(false);
/** The player's own choice. The desktop app reads it when it starts. */
const wanted = createHudPref("fullscreen");

interface KeyLock {
  lock?: (keys: string[]) => Promise<void>;
}

if (hasDom)
  document.addEventListener("fullscreenchange", () => {
    isFullscreen.val = document.fullscreenElement !== null;
    if (!isFullscreen.val) return;
    // Else Escape leaves the full screen when the player asks for a pause.
    const { keyboard } = navigator as { keyboard?: KeyLock };
    keyboard?.lock?.(["Escape"]).catch(() => {});
  });

export const enterFullscreen = (): void => {
  // It needs a gesture; without one the game stays in its window.
  document.documentElement.requestFullscreen?.().catch(() => {});
};

export const toggleFullscreen = (): void => {
  if (!canFullscreen) return;
  wanted.val = !document.fullscreenElement;
  if (document.fullscreenElement) void document.exitFullscreen();
  else enterFullscreen();
};
