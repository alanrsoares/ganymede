// What a phone needs around a match: the screen stays on, the sound stops and
// the match pauses when the app goes to the background.

import { isInstalled } from "~/pwa/app";
import { isTouchPrimary } from "~/ui/mobileControls";
import { enterFullscreen } from "./fullscreen";

export interface Session {
  /** Call from each launch: starts the sound, and takes the full screen on a
   * touch browser. */
  begin(): void;
  /** The sound may start, from here on. Call from a press. */
  hear(): void;
  /** Call each frame. `playing` holds the screen on. */
  sync(playing: boolean): void;
  /** Start the sound if it may start and the browser held it back. */
  wake(): void;
}

const createScreenLock = () => {
  let want = false;
  let asking = false;
  let lock: WakeLockSentinel | null = null;
  const grab = async () => {
    if (!want || asking || lock || document.hidden || !navigator.wakeLock)
      return;
    asking = true;
    try {
      const got = await navigator.wakeLock.request("screen");
      got.addEventListener("release", () => {
        lock = null;
      });
      lock = got;
      if (!want) void got.release();
    } catch {
      // Low battery can refuse it; the game plays on.
    }
    asking = false;
  };
  return {
    grab,
    set(next: boolean) {
      if (next === want) return;
      want = next;
      if (want) void grab();
      else void lock?.release();
    },
  };
};

export const createSession = (opts: {
  audio: { resume(): void; sleep(on: boolean): void };
  onHide: () => void;
}): Session => {
  const lock = createScreenLock();
  let heard = false;
  document.addEventListener("visibilitychange", () => {
    opts.audio.sleep(document.hidden);
    if (document.hidden) opts.onHide();
    else void lock.grab(); // the browser drops the lock when hidden
  });
  // A shortcut launch has no gesture, and a phone call can stop the sound.
  const wakeSound = () => {
    if (heard) opts.audio.resume();
  };
  const hear = () => {
    heard = true;
    wakeSound();
  };
  window.addEventListener("pointerdown", wakeSound);
  // A finger may start it when it leaves the glass, and not before. On the way
  // down, as the opening takes the click that ends it.
  window.addEventListener("click", wakeSound, true);
  window.addEventListener("keydown", wakeSound);
  return {
    begin() {
      hear();
      if (!isTouchPrimary() || isInstalled()) return;
      enterFullscreen();
    },
    hear,
    sync: (playing) => lock.set(playing),
    wake: wakeSound,
  };
};
