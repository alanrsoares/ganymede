// What chapter 0 puts over the scene: the light of the door, the dark wings that
// close in it, and then nothing. It lies under the HUD, whose lines go over it.

import { HudButton } from "@ganymede/ui/components/hud";
import { type CSSProperties, memo, useEffect, useState } from "react";
import { BTN } from "~/runtime/gamepad";
import { DOOR_WORDS, type LineId } from "./lines";
import { isTouchPrimary } from "./mobileControls";
import { usePrompt } from "./padPrompts";
import { type Signal, useSignal } from "./signal";

/** What is on the screen with each of the words. */
const SCENES = ["white", "wings", "dark"] as const;

/** One wing in a square of 100, from its shoulder at the edge of the screen: a fan
 * of long feathers that reach past the middle, and short ones over them. */
const fan = (count: number, long: number, wide: number) =>
  Array.from({ length: count }, (_, i) => {
    const turn = 84 - (168 * i) / (count - 1);
    return {
      turn,
      d: `M0 -1C${long * 0.4} ${-wide * 0.4} ${long * 0.7} ${-wide * 0.6} ${long * 0.9} ${-wide * 0.45}Q${long} ${-wide * 0.2} ${long} ${wide * 0.1}Q${long * 0.9} ${wide * 0.6} ${long * 0.6} ${wide * 0.5}T0 1Z`,
    };
  });
const FEATHERS = [...fan(21, 96, 13), ...fan(15, 58, 11), ...fan(11, 30, 8)];

const Wing = ({ side }: { side: "left" | "right" }) => (
  <svg
    className={`first-wing first-wing-${side}`}
    viewBox="0 0 100 100"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    {FEATHERS.map(({ turn, d }) => (
      <path
        key={d + turn}
        transform={`translate(-5 42) rotate(${turn})`}
        d={d}
      />
    ))}
  </svg>
);

export const FirstLight = memo(function FirstLight({
  light,
  line,
}: {
  light: Signal<number>;
  line: Signal<LineId | "">;
}) {
  const lit = useSignal(light);
  const said = useSignal(line);
  if (lit === 0) return null;
  const scene = said ? SCENES[DOOR_WORDS.indexOf(said)] : undefined;
  return (
    <div
      aria-hidden="true"
      className="first-light"
      data-scene={scene ?? "door"}
      style={{ "--lit": lit } as CSSProperties}
    >
      <Wing side="left" />
      <Wing side="right" />
    </div>
  );
});

/** Chapter 0 ends in the dark, and what comes after it comes up out of it. Only
 * chapter 0 can be skipped, so the end of that is its end. */
export const Dawn = memo(function Dawn({
  skip,
}: {
  skip: Signal<(() => void) | null>;
}) {
  const inZero = useSignal(skip) !== null;
  const [met, setMet] = useState(false);
  useEffect(() => {
    if (inZero) setMet(true);
  }, [inZero]);
  return met && !inZero ? (
    <div aria-hidden="true" className="first-dawn" />
  ) : null;
});

export const SkipButton = memo(function SkipButton({
  skip,
}: {
  skip: Signal<(() => void) | null>;
}) {
  const go = useSignal(skip);
  const press = usePrompt("ESC", BTN.START);
  if (!go) return null;
  return (
    <HudButton className="hud-skip px-3 text-2xs" onClick={go}>
      {isTouchPrimary() ? "Skip" : `Skip · ${press}`}
    </HudButton>
  );
});
