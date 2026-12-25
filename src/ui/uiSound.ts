// Menus answer in sound and in the hand: a tick when the focus moves, two notes
// for a press. One pair of listeners on the page, so no button has to ask for it.
import type { Audio } from "~/runtime/audio";

const MENU =
  '[role="dialog"], [role="alertdialog"], [data-pad-root], .hud-menu';
const CONTROL = 'button, [href], [role="radio"], [role="tab"], [role="switch"]';
/** A press on a radio card also clicks its hidden input. */
const SAME_PRESS_MS = 60;

const inMenu = (target: EventTarget | null): boolean =>
  target instanceof Element &&
  target.closest(CONTROL) !== null &&
  target.closest(MENU) !== null;

// The pad moves the focus by script, which `:focus-visible` does not count.
const isSteered = (target: EventTarget | null): boolean =>
  document.body.dataset.input === "pad" ||
  (target instanceof Element && target.matches(":focus-visible"));

export const wireUiSound = (
  { chime }: Pick<Audio, "chime">,
  feel: (cue: "focus" | "confirm") => void,
): void => {
  const answer = (cue: "focus" | "confirm") => {
    chime(cue);
    feel(cue);
  };
  let last = 0;
  document.addEventListener(
    "click",
    (e) => {
      if (!inMenu(e.target) || e.timeStamp - last < SAME_PRESS_MS) return;
      last = e.timeStamp;
      answer("confirm");
    },
    true,
  );
  document.addEventListener("focusin", (e) => {
    if (inMenu(e.target) && isSteered(e.target)) answer("focus");
  });
};
