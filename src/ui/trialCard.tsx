// A trial, to keep or to drop: the recorder of number three, in the chest of the
// first boss. The card stands on the way down. It changes words only, and "Go
// down" leaves it. To drop it, revert its commit.

import { Button } from "@ganymede/ui/components/button";
import type { Audio } from "~/runtime/audio";
import { STAGE_ONE, type World } from "~/world";
import { clipOf, type LineId, shown } from "./lines";
import { type Signal, signal, useSignal } from "./signal";

/** What is said to each answer, one line after the other. */
export const ANSWERS = {
  "Play it": ["approach-recorder", "approach-recorder-played"],
  "Break it": ["approach-recorder-broken"],
} as const satisfies Record<string, readonly LineId[]>;
export type Answer = keyof typeof ANSWERS;

/** From one line to the next. The clip of the first must end in it. */
export const LINE_MS = 5600;

export interface Trial {
  /** The lines that came so far. They stay, with or without the sound. */
  readonly said: Signal<readonly LineId[]>;
  /** Only the first one counts, and none after the end. */
  readonly answer: (answer: Answer) => void;
  /** The pilot leaves the page, and nobody speaks after that. */
  readonly end: () => void;
}

/** A new card each time that the first boss falls. The other bosses have none. */
export const trialOf = (
  { config: { run } }: World,
  { recall, hush }: Pick<Audio, "recall" | "hush">,
): Trial | null => {
  if (run?.stage !== STAGE_ONE) return null;
  const said = signal<readonly LineId[]>([]);
  let next: ReturnType<typeof setTimeout> | undefined;
  let over = false;
  const say = ([line, ...rest]: readonly LineId[]) => {
    said.val = [...said.val, line];
    recall(clipOf(line, run.playerArchetype));
    if (rest.length > 0) next = setTimeout(() => say(rest), LINE_MS);
  };
  return {
    said,
    answer: (answer) => {
      if (!over && said.val.length === 0) say(ANSWERS[answer]);
    },
    end: () => {
      over = true;
      clearTimeout(next);
      // Without an answer it is CONTROL who still speaks, and may go on.
      if (said.val.length > 0) hush();
    },
  };
};

export const TrialCard = ({
  trial,
  onAnswer,
}: {
  trial: Trial;
  onAnswer: (answer: Answer) => void;
}) => {
  const said = useSignal(trial.said);
  return (
    <div
      aria-live="polite"
      // High enough for all that it says, or "Go down" would move at the answer.
      className="grid min-h-24 content-center justify-items-center gap-2 border-t border-border/50 pt-3 text-center text-balance max-sm:min-h-27 short:min-h-14 short:grid-flow-col short:items-center short:justify-center short:gap-4 short:pt-2"
    >
      {said.map((line) => (
        <p key={line} className="text-mint">
          {shown(line)}
        </p>
      ))}
      {said.length === 0 && (
        <>
          <p>The recorder of number three is in its chest.</p>
          <div className="flex gap-2">
            {(Object.keys(ANSWERS) as Answer[]).map((answer) => (
              <Button
                key={answer}
                $variant="outline"
                className="max-sm:h-11 max-sm:px-3"
                onClick={() => onAnswer(answer)}
              >
                {answer}
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
