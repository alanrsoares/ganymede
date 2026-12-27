// A hull in the gear that it wears, or in its two last forms, drawn from the mesh
// that the pilot flies, so a picture can never show an older body. A menu needs one still
// picture, so the CPU draws it and the renderer stays out of the menus.

import { useCallback, useEffect, useRef } from "react";
import { makePilotMesh } from "~/hull/bake";
import { GEAR_CHANNELS, type Gear, shownSpans } from "~/hull/gear";
import { meshStride } from "~/render/mesh";
import { seen } from "~/render/palette";
import {
  type Archetype,
  MAX_LEVEL,
  MAX_WEAPON,
  PATHS,
  type PathId,
  pathsOf,
  type Rgb,
  TEAMS,
} from "~/world";

type V3 = readonly [number, number, number];

/** Three corners, nine numbers each: place, normal, colour. */
type Corners = Float32Array;

const wearing = (worn: Partial<Gear>): Gear =>
  Object.fromEntries(GEAR_CHANNELS.map((c) => [c, worn[c] ?? 0])) as Gear;

/** A hull that has grown nothing yet. */
export const BARE = wearing({ rank: 1, weapon: 1 });

const lastForm = (id: PathId): Gear =>
  wearing({
    rank: MAX_LEVEL,
    weapon: MAX_WEAPON,
    [PATHS[id].side === "a" ? "pathA" : "pathB"]: 1,
  });

/** The hull in each of these gears. */
const bodies = (
  hull: Archetype,
  gears: readonly Gear[],
): readonly Corners[][] => {
  const mesh = makePilotMesh(hull);
  const stride = meshStride(mesh);
  return gears.map((held) =>
    shownSpans(hull, mesh.spans, held).flatMap(([first, count]) =>
      Array.from({ length: count / 3 }, (_, t) => {
        const tri = new Float32Array(27);
        for (let c = 0; c < 3; c++) {
          const at = (first + t * 3 + c) * stride;
          tri.set(mesh.data.subarray(at, at + 9), c * 9);
        }
        return tri;
      }),
    ),
  );
};

const unit = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The two lights of ship.wgsl. Here the nose points up.
const KEY = unit([-0.42, 0.52, 0.74]);
const FILL = unit([0.55, -0.35, 0.45]);

interface Light {
  readonly tint: Rgb;
  /** A dead hull has no light of its own, and little falls on it. */
  readonly dead?: boolean;
}
const DEAD_GLOW = 0.05;
const DEAD_HIDE = 0.2;

/** Writes the colour of a point of the hull, 0 to 255, in the tint of its team. */
const shade = (
  out: Uint8ClampedArray,
  at: number,
  n: V3,
  rgb: V3,
  { tint, dead }: Light,
): void => {
  const glows = Math.max(...rgb) > 1;
  const light =
    0.34 + 1.1 * Math.max(0, dot(n, KEY)) + 0.25 * Math.max(0, dot(n, FILL));
  const core = Math.max(0, n[2]);
  const rim = 0.16 * (1 - core) ** 3;
  const left = dead ? (glows ? DEAD_GLOW : DEAD_HIDE) : 1;
  for (let i = 0; i < 3; i++) {
    const lit = glows
      ? rgb[i] * (0.25 + 0.45 * core * core) + 0.5 * core ** 5
      : rgb[i] * (0.45 + 0.55 * tint[i]) * light + rim;
    out[at + i] = 255 * (left * lit) ** 0.8;
  }
  out[at + 3] = 255;
};

/** Half the size of a form, and the middle of its length. Its sides match. */
const extent = (tris: readonly Corners[]) => {
  let [wide, low, high] = [0, Infinity, -Infinity];
  for (const t of tris)
    for (let c = 0; c < 27; c += 9) {
      wide = Math.max(wide, Math.abs(t[c]));
      low = Math.min(low, t[c + 1]);
      high = Math.max(high, t[c + 1]);
    }
  return { half: Math.max(wide, (high - low) / 2), mid: (high + low) / 2 };
};

const blend = (t: Corners, [u, v, w]: V3, i: number): V3 => {
  const at = (k: number) => u * t[k] + v * t[9 + k] + w * t[18 + k];
  return [at(i), at(i + 1), at(i + 2)];
};

/** Runs over the pixels in a triangle, with the share of each corner. */
const eachPixel = (
  [ax, ay, bx, by, cx, cy]: readonly number[],
  size: number,
  visit: (x: number, y: number, share: V3) => void,
): void => {
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (Math.abs(area) < 1e-6) return;
  const [left, right] = [Math.min(ax, bx, cx), Math.max(ax, bx, cx)];
  const [top, bottom] = [Math.min(ay, by, cy), Math.max(ay, by, cy)];
  for (let y = Math.ceil(top); y <= Math.min(size - 1, bottom); y++)
    for (let x = Math.ceil(left); x <= Math.min(size - 1, right); x++) {
      const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area;
      const w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area;
      if (Math.min(v, w, 1 - v - w) >= 0) visit(x, y, [1 - v - w, v, w]);
    }
};

/** The hull in each of these gears at one scale, as square pictures. */
export const drawHull = (
  hull: Archetype,
  gears: readonly Gear[],
  size: number,
  light: Light,
): readonly Uint8ClampedArray[] => {
  const forms = bodies(hull, gears);
  const extents = forms.map(extent);
  const scale = (size / 2 - 1) / Math.max(...extents.map((e) => e.half));
  return forms.map((tris, i) => {
    const rgba = new Uint8ClampedArray(size * size * 4);
    const depth = new Float32Array(size * size).fill(-Infinity);
    for (const t of tris) {
      const corners = [0, 9, 18].flatMap((c) => [
        size / 2 + t[c] * scale,
        size / 2 - (t[c + 1] - extents[i].mid) * scale,
      ]);
      eachPixel(corners, size, (x, y, share) => {
        const at = y * size + x;
        const [, , z] = blend(t, share, 0);
        if (z <= depth[at]) return;
        depth[at] = z;
        shade(
          rgba,
          at * 4,
          unit(blend(t, share, 3)),
          blend(t, share, 6),
          light,
        );
      });
    }
    return rgba;
  });
};

/** Both last forms of a hull. */
export const drawForms = (hull: Archetype, size: number, tint: Rgb) =>
  drawHull(hull, pathsOf(hull).map(lastForm), size, { tint });

/** Drawn large and shown small, which smooths the edges. */
const SIZE = 256;

const Picture = ({
  draw,
  className,
}: {
  draw: () => Uint8ClampedArray;
  className: string;
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    // A phone hides some pictures, and must not pay for one that it hides.
    const shows = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width === 0) return;
      shows.disconnect();
      const picture = new ImageData(SIZE, SIZE);
      picture.data.set(draw());
      el.getContext("2d")?.putImageData(picture, 0, 0);
    });
    shows.observe(el);
    return () => shows.disconnect();
  }, [draw]);
  return (
    <canvas
      ref={canvas}
      width={SIZE}
      height={SIZE}
      className={`shrink-0 ${className}`}
    />
  );
};

/** One hull as it flew. The words beside it say what it is. */
export const HullPicture = ({
  hull,
  gear,
  dead,
  className = "",
}: {
  hull: Archetype;
  gear: Gear;
  dead: boolean;
  className?: string;
}) => {
  const draw = useCallback(
    () => drawHull(hull, [gear], SIZE, { tint: seen(TEAMS[0].rgb), dead })[0],
    [hull, gear, dead],
  );
  return <Picture draw={draw} className={className} />;
};

const drawn = new Map<string, readonly Uint8ClampedArray[]>();

/** The last form of a hull on a path. The words beside it say what it is. */
export const HullForm = ({
  path,
  className = "size-20",
}: {
  path: PathId;
  className?: string;
}) => {
  const draw = useCallback(() => {
    const { hull } = PATHS[path];
    const tint = seen(TEAMS[0].rgb);
    const key = `${hull} ${tint}`;
    const forms = drawn.get(key) ?? drawForms(hull, SIZE, tint);
    drawn.set(key, forms);
    return forms[pathsOf(hull).indexOf(path)];
  }, [path]);
  return <Picture draw={draw} className={className} />;
};

/** What a hull can become, for a menu that only tells. */
export const BothPaths = ({
  hull,
  className = "",
}: {
  hull: Archetype;
  className?: string;
}) => (
  <ul
    className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3 ${className}`}
  >
    {pathsOf(hull).map((id) => (
      <li key={id} className="flex min-w-0 items-center gap-2">
        <HullForm path={id} className="size-16 short:size-12" />
        <div className="min-w-0">
          <h4 className="text-xs font-bold">{PATHS[id].label}</h4>
          <p className="text-2xs leading-snug text-muted-foreground">
            {PATHS[id].blurb}
          </p>
        </div>
      </li>
    ))}
  </ul>
);
