// A renderer that outlives its GPU device. A driver reset, or a tab that slept
// too long, takes the device and all it owns; this builds a new one in place.

import type { Renderer } from "./gpu";

/** One device's worth of renderer, and word of when that device is gone. */
export interface Built {
  readonly renderer: Renderer;
  readonly lost: Promise<unknown>;
}

export interface LastingRenderer extends Renderer {
  /** Called each time the device goes, before the rebuild starts. */
  onLost(cb: () => void): void;
  /** No device: nothing reaches the screen until this is false again. */
  isDown(): boolean;
}

interface Opts {
  build: () => Promise<Built>;
  /** The device did not come back. */
  onFail: () => void;
  wait?: (ms: number) => Promise<unknown>;
  now?: () => number;
}

const MAX_TRIES = 5;
const RETRY_MS = 400; // the browser needs a moment to restart its GPU process
// A device that lived this long was healthy, so its loss is a fresh accident.
const HEALTHY_MS = 30_000;

export const createLastingRenderer = async ({
  build,
  onFail,
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  now = () => performance.now(),
}: Opts): Promise<LastingRenderer> => {
  let live = await build();
  let bornAt = now();
  let down = false;
  let tries = 0;
  const listeners: (() => void)[] = [];

  const rebuild = async (): Promise<Built | null> => {
    while (tries < MAX_TRIES) {
      tries += 1;
      await wait(RETRY_MS * tries);
      const next = await build().catch(() => null);
      if (next) return next;
    }
    return null;
  };

  const watch = async (): Promise<void> => {
    await live.lost;
    // Listeners first: they may ask whether the match was already frozen.
    for (const cb of listeners) cb();
    down = true;
    live.renderer.dispose();
    if (now() - bornAt > HEALTHY_MS) tries = 0;
    const next = await rebuild();
    if (!next) return onFail();
    live = next;
    bornAt = now();
    down = false;
    return watch();
  };
  void watch();

  return {
    render: (...args) => {
      if (!down) live.renderer.render(...args);
    },
    resize: () => {
      if (!down) live.renderer.resize();
    },
    missing: (cast) => live.renderer.missing(cast),
    setCamera: (x, y) => live.renderer.setCamera(x, y),
    view: () => live.renderer.view(),
    dispose: () => live.renderer.dispose(),
    isDown: () => down,
    onLost: (cb) => {
      listeners.push(cb);
    },
  };
};
