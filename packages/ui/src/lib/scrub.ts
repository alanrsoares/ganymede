export interface ScrubRange {
  readonly step: number;
  readonly min?: number;
  readonly max?: number;
}

/** The value after a sideways drag of `px`: one step a pixel, on whole steps. */
export const scrub = (
  from: number,
  px: number,
  { step, min = -Infinity, max = Infinity }: ScrubRange,
): number => {
  const steps = Math.round(from / step + px);
  // Steps such as 0.01 leave float dust behind.
  const value = Number((steps * step).toFixed(6));
  return Math.min(max, Math.max(min, value));
};
