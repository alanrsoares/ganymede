import type { CSSProperties } from "react";

/** Gives a badge, a choice card, a tab or a meter its own identity colour. */
export const tint = (color: string | undefined): CSSProperties | undefined =>
  color ? ({ "--tint": color } as CSSProperties) : undefined;

/** Is every word of `query` somewhere in `text`? The order does not count. */
export const hasWords = (text: string, query: string): boolean => {
  const all = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word));
};
