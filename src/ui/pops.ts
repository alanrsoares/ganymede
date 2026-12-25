// Words that rise from a spot on the field: points, pickups, grazes. A small
// ring of DOM nodes driven by hand, because a firefight makes many each second.

/** World cells to CSS pixels. */
export type ToScreen = (x: number, y: number) => { x: number; y: number };

export interface Pops {
  show(x: number, y: number, text: string, className: string): void;
}

const NODES = 24;
/** Pickups come in handfuls to one spot, so a new name takes the place of the
 * last one. */
const ONE_AT_A_TIME = "pop-word";

export const mountPops = (toScreen: ToScreen): Pops => {
  const layer = document.createElement("div");
  layer.className = "hud-pops";
  layer.setAttribute("aria-hidden", "true");
  const nodes = Array.from({ length: NODES }, () => {
    const node = document.createElement("span");
    layer.append(node);
    return node;
  });
  document.body.append(layer);
  let next = 0;
  return {
    show(x, y, text, className) {
      if (className === ONE_AT_A_TIME)
        layer.querySelector(`.${className}.pop`)?.classList.remove("pop");
      const node = nodes[next++ % NODES];
      const at = toScreen(x, y);
      node.textContent = text;
      node.className = className;
      node.style.left = `${at.x}px`;
      node.style.top = `${at.y}px`;
      // The oldest node may still be rising: start its animation again.
      for (const a of node.getAnimations()) a.cancel();
      node.classList.remove("pop");
      void node.offsetWidth;
      node.classList.add("pop");
    },
  };
};
