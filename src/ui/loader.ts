// The loader is in the page itself (index.html), so it shows before any code
// has come. This moves its bar and opens its eye, and takes it away.

export interface Loader {
  /** How much is ready, from 0 to 1. Shows the loader again if it is away. */
  at(share: number): void;
  done(): void;
}

export const createLoader = (): Loader => {
  const root = document.getElementById("loader");
  const bar = root?.querySelector("progress");
  return {
    at: (share) => {
      root?.classList.remove("loaded");
      if (bar) bar.value = share;
      root?.style.setProperty("--open", String(share));
    },
    done: () => root?.classList.add("loaded"),
  };
};
