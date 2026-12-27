// Browser globals the drydock store depends on, behind a seam. `bun test` has
// no `localStorage` and no `matchMedia`, and the store touches both at module
// load — so importing it in a test used to throw before a single assertion ran.

export interface Kv {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

const memoryKv = (): Kv => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
};

/** Real localStorage in the browser; an in-memory stand-in everywhere else. */
export const kv: Kv =
  typeof localStorage === "undefined" ? memoryKv() : localStorage;

/** A set of ids that outlives the page. A corrupt value reads as none. */
export const keptIds = (key: string, storage: Kv = kv): ReadonlySet<string> => {
  try {
    const raw: unknown = JSON.parse(storage.getItem(key) ?? "[]");
    return new Set(
      Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
};

/** Private mode or a full disk costs the record, and not the game. */
export const keepIds = (
  key: string,
  ids: ReadonlySet<string>,
  storage: Kv = kv,
): void => {
  try {
    storage.setItem(key, JSON.stringify([...ids]));
  } catch {}
};

export const prefersReducedMotion = (): boolean =>
  typeof matchMedia === "function" &&
  matchMedia("(prefers-reduced-motion: reduce)").matches;
