// Lets the flown ship show through the HUD: what lies over it goes clear. The
// field has no edge under the instruments, so the ship can be behind any of them.

const COVERS =
  ".hud-cockpit, .hud-score, .hud-objective, .hud-boss, .hud-coach, .hud-toast, .banner, [data-mobile-controls] :is(button, [role=img])";

/** Room (px) around the middle of the ship: its shield, and a shot close by. */
const ROOM = 40;

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** Whether a ship at `spot` is behind this box, or about to be. */
export const isBehind = (
  spot: Spot | null,
  r: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
): boolean =>
  spot !== null &&
  spot.x > r.left - ROOM &&
  spot.x < r.right + ROOM &&
  spot.y > r.top - ROOM &&
  spot.y < r.bottom + ROOM;

/** Call each frame with the place of the flown ship on the page, if one flies. */
export const seeThrough = (spot: Spot | null): void => {
  for (const el of document.querySelectorAll(COVERS))
    el.toggleAttribute(
      "data-clear",
      isBehind(spot, el.getBoundingClientRect()),
    );
};
