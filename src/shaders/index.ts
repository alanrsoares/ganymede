// The finished text of each shader. WGSL has no imports, so what several of them
// share is joined in front here, and no pass has to know of it.

import background from "./background.wgsl" with { type: "text" };
import base from "./base.wgsl" with { type: "text" };
import bloom from "./bloom.wgsl" with { type: "text" };
import grid from "./drydock-grid.wgsl" with { type: "text" };
import outline from "./drydock-outline.wgsl" with { type: "text" };
import frame from "./frame.wgsl" with { type: "text" };
import noise from "./noise.wgsl" with { type: "text" };
import overlay from "./overlay.wgsl" with { type: "text" };
import plume from "./plume.wgsl" with { type: "text" };
import rock from "./rock.wgsl" with { type: "text" };
import shield from "./shield.wgsl" with { type: "text" };
import ship from "./ship.wgsl" with { type: "text" };

const join = (...parts: string[]): string => parts.join("\n");

export const baseWGSL = join(frame, base);
export const outlineWGSL = join(frame, outline);
export const overlayWGSL = join(frame, noise, overlay);
export const plumeWGSL = join(frame, plume);
export const rockWGSL = join(frame, noise, rock);
export const shieldWGSL = join(frame, noise, shield);
export const shipWGSL = join(frame, ship);
// It has uniforms of its own, with the camera and the scene in them.
export const backgroundWGSL = join(noise, background);
export const bloomWGSL = bloom;
export const gridWGSL = grid;
