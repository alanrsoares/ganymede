// Long work in slices, so the page can paint between them.

const SLICE_MS = 24;

const rest = () => new Promise<void>((done) => setTimeout(done));

/** Does each job in turn, and lets the page have a turn when a slice is full.
 * `onStep` hears the share that is done. */
export const inSlices = async (
  jobs: readonly (() => void)[],
  onStep: (share: number) => void = () => {},
): Promise<void> => {
  let from = performance.now();
  for (const [i, job] of jobs.entries()) {
    job();
    onStep((i + 1) / jobs.length);
    if (performance.now() - from < SLICE_MS) continue;
    await rest();
    from = performance.now();
  }
};
