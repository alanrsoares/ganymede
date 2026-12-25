import type { CSSProperties } from "react";

/** Gives a badge, a choice card, a tab or a meter its own identity colour. */
export const tint = (color: string | undefined): CSSProperties | undefined =>
  color ? ({ "--tint": color } as CSSProperties) : undefined;
