// Take the frames of a page away from the browser, to draw them on demand.

export interface Held {
  device: GPUDevice;
  errors: number;
  hold: boolean;
  queue: FrameRequestCallback[];
  clock: number;
}

/** Runs before the page: keeps its device, and its frames once `hold` is set. */
export const holdFrames = () => {
  const held = {
    errors: 0,
    hold: false,
    queue: [],
    clock: 0,
  } as unknown as Held;
  Object.assign(window, { held });
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    held.device = await request.apply(this, args);
    held.device.addEventListener("uncapturederror", () => held.errors++);
    return held.device;
  };
  const raf = window.requestAnimationFrame.bind(window);
  const keep = (f: FrameRequestCallback) => held.queue.push(f);
  window.requestAnimationFrame = (f) =>
    held.hold ? keep(f) : raf((t) => void (held.hold ? keep(f) : f(t)));
};

export const median = (all: readonly number[]): number =>
  all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)];
