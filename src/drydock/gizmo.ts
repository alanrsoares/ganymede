// The drawing over the viewport: handles for the current tool, guide lines for
// a running transform, and the axis ball. It is redrawn on every frame from the
// pose the hull was drawn with. The keyboard reaches all of it through G, R, S
// and the View menu, so it is hidden from assistive technology.

import type { V3 } from "~/hull/catalog";
import {
  type AxisView,
  type Pose,
  project,
  type V2,
  viewLabel,
} from "~/workbench/camera";
import { lookOrFlip } from "./commands";
import { mulV } from "./mat3";
import { pivotOf, running } from "./modal";
import { selection, view, viewPose } from "./store";
import { AXES, AXIS_NAME, type Axis, type Lock } from "./transform";
import { grabHandle, type Handle } from "./viewport";

const SVG = "http://www.w3.org/2000/svg";
const AXIS_COLOR = ["var(--axis-x)", "var(--axis-y)", "var(--axis-z)"] as const;
const REACH = 86;
const UNIT: readonly V3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

type Attrs = Record<string, string | number>;

const set = (el: Element, attrs: Attrs): void => {
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
};
const make = (tag: string, parent: Element, attrs: Attrs = {}): SVGElement => {
  const el = document.createElementNS(SVG, tag);
  set(el, attrs);
  parent.append(el);
  return el;
};
const path = (points: readonly V2[], closed = false): string =>
  points.length
    ? `M${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}${closed ? "Z" : ""}`
    : "";

/** Two parts of one handle: an open line and a filled tip. */
interface Shape {
  readonly line: string;
  readonly tip: string;
  /** Points almost at the viewer, so it cannot be dragged sensibly. */
  readonly faded?: boolean;
}

const from = (o: V2, d: V3, k: number): V2 => ({
  x: o.x + d[0] * k,
  y: o.y + d[1] * k,
});

const arrow = (o: V2, d: V3, square: boolean): Shape => {
  const flat = Math.hypot(d[0], d[1]);
  const [x, y] = [d[0] / (flat || 1), d[1] / (flat || 1)];
  const end = from(o, d, REACH);
  const back = square ? -5 : -4;
  const front = square ? 5 : 11;
  const wide = 5;
  const corner = (along: number, side: number): V2 => ({
    x: end.x + x * along - y * side,
    y: end.y + y * along + x * side,
  });
  return {
    faded: flat < 0.16,
    line: path([from(o, d, 14), end]),
    tip: path(
      square
        ? [
            corner(back, -wide),
            corner(front, -wide),
            corner(front, wide),
            corner(back, wide),
          ]
        : [corner(back, -wide), corner(front, 0), corner(back, wide)],
      true,
    ),
  };
};

const planeTile = (o: V2, a: V3, b: V3): Shape => {
  const at = (i: number, j: number): V2 => from(from(o, a, i), b, j);
  return {
    line: "",
    tip: path([at(28, 28), at(44, 28), at(44, 44), at(28, 44)], true),
    faded: Math.abs(a[0] * b[1] - a[1] * b[0]) < 0.2,
  };
};

const RING = Array.from({ length: 65 }, (_, i) => (i / 64) * Math.PI * 2);

/** The half of the ring that is nearer the viewer. */
const ring = (o: V2, a: V3, b: V3): Shape => {
  const near: V2[] = [];
  // Start behind, so the near half is one unbroken run.
  const start = Math.atan2(b[2], a[2]) + Math.PI;
  for (const turn of RING) {
    const [c, s] = [Math.cos(start + turn), Math.sin(start + turn)];
    if (c * a[2] + s * b[2] < -0.02) continue;
    near.push(from(from(o, a, c * REACH), b, s * REACH));
  }
  return { line: path(near), tip: "" };
};

const circle = (o: V2, r: number): string =>
  `M${o.x - r} ${o.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

interface Part extends Handle {
  readonly axis: Axis | null;
  readonly shape: (o: V2, d: readonly V3[]) => Shape;
}

const others = (axis: Axis): [Axis, Axis] =>
  AXES.filter((a) => a !== axis) as [Axis, Axis];

const lockTo = (axis: Axis, plane = false): Lock => ({ axis, plane });

const HANDLES: readonly Part[] = [
  ...AXES.flatMap((axis): Part[] => {
    const [a, b] = others(axis);
    return [
      {
        op: "move",
        axis,
        lock: lockTo(axis),
        shape: (o, d) => arrow(o, d[axis], false),
      },
      {
        op: "move",
        axis,
        lock: lockTo(axis, true),
        shape: (o, d) => planeTile(o, d[a], d[b]),
      },
      {
        op: "rotate",
        axis,
        lock: lockTo(axis),
        shape: (o, d) => ring(o, d[a], d[b]),
      },
      {
        op: "scale",
        axis,
        lock: lockTo(axis),
        shape: (o, d) => arrow(o, d[axis], true),
      },
    ];
  }),
  {
    op: "move",
    axis: null,
    lock: null,
    shape: (o) => ({ line: circle(o, 9), tip: "" }),
  },
  {
    op: "rotate",
    axis: null,
    lock: null,
    shape: (o) => ({ line: circle(o, REACH + 12), tip: "" }),
  },
  {
    op: "scale",
    axis: null,
    lock: null,
    shape: (o) => ({ line: circle(o, 9), tip: "" }),
  },
];

const createHandles = (root: SVGElement) =>
  HANDLES.map((part) => {
    const g = make("g", root, { class: "gizmo-handle" });
    g.style.color = part.axis === null ? "#fff" : AXIS_COLOR[part.axis];
    const line = make("path", g, { class: "gizmo-line" });
    const tip = make("path", g, { class: "gizmo-tip" });
    const hit = make("path", g, { class: "gizmo-hit" });
    g.addEventListener("pointerdown", (e) => grabHandle(e, part));
    return (o: V2, dirs: readonly V3[] | null): void => {
      const show = dirs !== null && view.tool === part.op;
      g.style.display = show ? "" : "none";
      if (!show) return;
      const shape = part.shape(o, dirs);
      set(line, { d: shape.line });
      set(tip, { d: shape.tip });
      set(hit, { d: shape.line + shape.tip });
      g.classList.toggle("is-faded", shape.faded ?? false);
    };
  });

/** Long lines along the axes that a running transform may use. */
const createGuides = (root: SVGElement) => {
  const lines = AXES.map((axis) =>
    make("path", root, { class: "gizmo-guide", stroke: AXIS_COLOR[axis] }),
  );
  return (o: V2, dirs: readonly V3[]): void => {
    const lock = running()?.gesture.lock;
    lines.forEach((line, axis) => {
      const on = lock ? (lock.axis === axis) !== lock.plane : false;
      const ends = [from(o, dirs[axis], -3000), from(o, dirs[axis], 3000)];
      set(line, { d: on ? path(ends) : "" });
    });
  };
};

/** A dashed line from the pivot to the pointer, for a turn or a resize. */
const createTether = (root: SVGElement) => {
  const line = make("path", root, { class: "gizmo-tether" });
  return (): void => {
    const run = running();
    const free = run && run.gesture.op !== "move" && !run.gesture.typed;
    set(line, { d: free ? path([run.lens.pivot, run.gesture.now]) : "" });
  };
};

const BALL = 46;

const createAxisBall = (root: SVGElement) => {
  const g = make("g", root, { class: "axis-ball" });
  const stems = AXES.map((axis) =>
    make("path", g, { class: "axis-stem", stroke: AXIS_COLOR[axis] }),
  );
  const balls = AXES.flatMap((axis) =>
    ([1, -1] as const).map((sign) => {
      const ball = make("g", g, { class: sign > 0 ? "axis-pos" : "axis-neg" });
      ball.style.color = AXIS_COLOR[axis];
      make("circle", ball, { r: sign > 0 ? 9 : 7 });
      const name = AXIS_NAME[axis];
      if (sign > 0)
        make("text", ball, { dy: "0.36em", "text-anchor": "middle" }).append(
          name,
        );
      ball.addEventListener("pointerdown", (e) => e.stopPropagation());
      ball.addEventListener("click", () =>
        lookOrFlip(`${sign > 0 ? "+" : "-"}${name.toLowerCase()}` as AxisView),
      );
      return { ball, axis, sign };
    }),
  );
  let order = "";
  return (width: number, dirs: readonly V3[]): void => {
    set(g, { transform: `translate(${width - BALL - 24} ${BALL + 22})` });
    stems.forEach((stem, axis) => {
      set(stem, {
        d: path([{ x: 0, y: 0 }, from({ x: 0, y: 0 }, dirs[axis], BALL - 11)]),
      });
    });
    for (const { ball, axis, sign } of balls) {
      const at = from({ x: 0, y: 0 }, dirs[axis], (BALL - 10) * sign);
      set(ball, {
        transform: `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`,
      });
    }
    const sorted = [...balls].sort(
      (p, q) => dirs[p.axis][2] * p.sign - dirs[q.axis][2] * q.sign,
    );
    const next = sorted.map((b) => b.axis * b.sign + b.sign).join();
    if (next === order) return;
    order = next;
    g.append(...sorted.map((b) => b.ball)); // near ones on top
  };
};

const directions = ({ mat }: Pose): V3[] => UNIT.map((v) => mulV(mat, v));

/** Draw over `host`. Call the result after every frame. */
export const createGizmo = (host: HTMLElement): (() => void) => {
  const root = document.createElementNS(SVG, "svg");
  root.classList.add("gizmo");
  root.setAttribute("aria-hidden", "true");
  host.append(root);
  const guides = createGuides(root);
  const tether = createTether(root);
  const dot = make("circle", root, { class: "gizmo-dot", r: 3 });
  const handles = createHandles(root);
  const axisBall = createAxisBall(root);
  const label = make("text", root, { class: "gizmo-label", y: 2 * BALL + 40 });
  return () => {
    const pose = viewPose(host.clientWidth, host.clientHeight);
    const dirs = directions(pose);
    const picked = view.design ? selection() : [];
    const pivot = running()?.pivot ?? pivotOf(picked);
    const o = picked.length ? project(pose, pivot) : { x: -999, y: -999 };
    set(dot, { cx: o.x, cy: o.y });
    guides(o, dirs);
    tether();
    const grab = picked.length && !running() ? dirs : null;
    for (const draw of handles) draw(o, grab);
    axisBall(host.clientWidth, dirs);
    set(label, { x: host.clientWidth - BALL - 24 });
    label.textContent = viewLabel(view);
  };
};
