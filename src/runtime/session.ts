// What a phone needs around a match: the screen stays on, the sound stops and
// the match pauses when the app goes to the background.

import { isInstalled } from "~/pwa/app";
import { isTouchPrimary } from "~/ui/mobileControls";
import { enterFullscreen } from "./fullscreen";

export interface Session {
  /** Call from each launch: starts the sound, and takes the full screen on a
   * touch browser. */
  begin(): void;
  /** Call each frame. `playing` holds the screen on. */
  sync(playing: boolean): void;
  /** Start the sound if the match has begun and the browser held it back. */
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
  let begun = false;
  document.addEventListener("visibilitychange", () => {
    opts.audio.sleep(document.hidden);
    if (document.hidden) opts.onHide();
    else void lock.grab(); // the browser drops the lock when hidden
  });
  // A shortcut launch has no gesture, and a phone call can stop the sound.
  const wakeSound = () => {
    if (begun) opts.audio.resume();
  };
  window.addEventListener("pointerdown", wakeSound);
  window.addEventListener("keydown", wakeSound);
  return {
    begin() {
      begun = true;
      wakeSound();
      if (!isTouchPrimary() || isInstalled()) return;
      enterFullscreen();
    },
    sync: (playing) => lock.set(playing),
    wake: wakeSound,
  };
};
