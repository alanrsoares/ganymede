// Growth by rewriting (an L-system). A grammar rewrites every letter at once, a
// few times over, and the brackets in the result say what branches off what.
//
//   F  grow one step     +  turn clockwise     -  turn the other way
//   [  begin a branch    ]  end it             any other letter is a bud

export type Rules = Readonly<Record<string, string>>;

/** One unbroken line of growth: a hull bakes it as one smooth tube. */
export interface Axis {
  /** Turns between its parent's line and its own. */
  readonly lean: number;
  readonly steps: number;
  /** Turns along the way: what makes it curl. */
  readonly turn: number;
  readonly twigs: readonly Twig[];
}
export interface Twig {
  /** Share of the parent's line at which it leaves, 0 root .. 1 tip. */
  readonly at: number;
  readonly axis: Axis;
}

export const rewrite = (axiom: string, rules: Rules, times: number): string =>
  times <= 0
    ? axiom
    : rewrite([...axiom].map((c) => rules[c] ?? c).join(""), rules, times - 1);

const turns = (word: string): number =>
  word.split("+").length - word.split("-").length;

/** Read one axis off the front of `words`, up to the bracket that ends it. A
 * word is a bracket, or all that stands between two of them. */
const read = (words: Iterator<string>): Axis => {
  let line = "";
  const buds: { step: number; axis: Axis }[] = [];
  const steps = (): number => line.split("F").length - 1;
  for (let w = words.next(); !w.done && w.value !== "]"; w = words.next()) {
    if (w.value === "[") buds.push({ step: steps(), axis: read(words) });
    else line += w.value;
  }
  const first = line.indexOf("F");
  return {
    lean: turns(line.slice(0, Math.max(first, 0))),
    steps: steps(),
    turn: turns(line.slice(first + 1)),
    twigs: buds
      .filter(({ axis }) => axis.steps > 0) // a bud that never grew
      .map(({ step, axis }) => ({ at: step / steps(), axis })),
  };
};

/** The branches that a grammar grows from `axiom`. */
export const grown = (axiom: string, rules: Rules, times: number): Axis =>
  read(
    rewrite(axiom, rules, times)
      .split(/([[\]])/)
      .values(),
  );
