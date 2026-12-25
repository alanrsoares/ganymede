// The text size setting. The whole UI is in rem, so one root size scales it.
import { type Kv, kv } from "~/drydock/env";
import { signal } from "./signal";

const SCALE = { Normal: 1, Large: 1.15, Largest: 1.3 } as const;

export type TextSize = keyof typeof SCALE;
export const TEXT_SIZES = Object.keys(SCALE) as readonly TextSize[];

const KEY = "ganymede.text-size";

const isSize = (name: string | null): name is TextSize =>
  name !== null && Object.hasOwn(SCALE, name);

export const readTextSize = (storage: Kv = kv): TextSize => {
  try {
    const kept = storage.getItem(KEY);
    return isSize(kept) ? kept : "Normal";
  } catch {
    return "Normal";
  }
};

export const textSize = signal<TextSize>(readTextSize());

const apply = () => {
  // A percentage, so the size that the player gave the browser still counts.
  document.documentElement.style.fontSize = `${SCALE[textSize.val] * 100}%`;
};

/** Set the page to the kept size, and follow the setting. */
export const followTextSize = (storage: Kv = kv): void => {
  apply();
  textSize.subscribe(() => {
    apply();
    try {
      storage.setItem(KEY, textSize.val);
    } catch {
      // Private-mode / quota failure: keep the live session working.
    }
  });
};

/** One rem in pixels, for a place that is worked out in script. */
export const rootPx = (): number =>
  Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
