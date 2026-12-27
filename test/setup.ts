// Every test file shares one field and one storage. Each test starts with both
// clean, so the order of the files cannot change a result.

import { beforeEach } from "bun:test";
import { DEFAULT_GRID_H, DEFAULT_GRID_W, setGridBounds } from "~/world";

const kept = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  },
});

beforeEach(() => {
  setGridBounds(DEFAULT_GRID_W, DEFAULT_GRID_H);
  kept.clear();
});
