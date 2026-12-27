// The loader is in the page itself (index.html), so it shows before any code
// has come. This moves its bar and opens its eye, and takes it away.

const FADE_MS = 350;

export interface Loader {
  /** How much is ready, from 0 to 1. */
  at(share: number): void;
  done(): void;
}

export const createLoader = (): Loader => {
  const root = document.getElementById("loader");
  const bar = root?.querySelector("progress");
  return {
    at: (share) => {
      if (bar) bar.value = share;
      root?.style.setProperty("--open", String(share));
    },
    done: () => {
      if (!root) return;
      root.classList.add("loaded");
      setTimeout(() => root.remove(), FADE_MS);
    },
  };
};
