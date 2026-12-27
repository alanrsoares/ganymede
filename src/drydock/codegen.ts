// Formats the working hull as catalog.ts-style TS literals — the dev-facing
// code preview in the designer's code tab. One part per line, optional fields
// (rot/mirror/seg) omitted at their defaults, floats rounded so slider noise
// never leaks into the paste-back diff.

import {
  type ArticulationDef,
  boundPrim,
  type EngineAnchor,
  type PartDef,
  type PrimDef,
  type ShipClass,
} from "~/hull/catalog";
import type { HullDef } from "./store";

const fmt = (n: number): string => {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? "0" : String(r);
};

const vec = (v: readonly number[]): string => `[${v.map(fmt).join(", ")}]`;

const primTs = (raw: PrimDef): string => {
  const p = boundPrim(raw);
  switch (p.kind) {
    case "slab": {
      const bevel = p.bevel ? `, bevel: ${fmt(p.bevel)}` : "";
      return `{ kind: "slab", tx: ${fmt(p.tx)}, tz: ${fmt(p.tz)}${bevel} }`;
    }
    case "hex":
      return `{ kind: "hex", taper: ${fmt(p.taper)} }`;
    case "tube":
      return `{ kind: "tube", length: ${fmt(p.length)}, width: ${fmt(p.width)}, curl: ${fmt(p.curl)}, lift: ${fmt(p.lift)}, from: ${fmt(p.from)}, to: ${fmt(p.to)}${p.barbs ? `, barbs: ${p.barbs}` : ""} }`;
    case "wing":
      return `{ kind: "wing", span: ${fmt(p.span)}, fingers: ${p.fingers}, spread: ${fmt(p.spread)}, torn: ${fmt(p.torn)}, skin: ${p.skin} }`;
    case "plumage":
      return `{ kind: "plumage", span: ${fmt(p.span)}, quills: ${p.quills}, long: ${fmt(p.long)}, torn: ${fmt(p.torn)} }`;
    case "drape":
      return `{ kind: "drape", length: ${fmt(p.length)}, line: ${vec(p.line)}, open: ${vec(p.open)}, deep: ${fmt(p.deep)}, folds: ${p.folds}, fold: ${fmt(p.fold)}, sag: ${fmt(p.sag)}, torn: ${fmt(p.torn)}, from: ${fmt(p.from)}, to: ${fmt(p.to)} }`;
    case "orb":
      return `{ kind: "orb" }`;
  }
};

const partTs = (p: PartDef): string => {
  const fields = [
    `prim: ${primTs(p.prim)}`,
    `scale: ${vec(p.scale)}`,
    ...(p.rot?.some((r) => r !== 0) ? [`rot: ${vec(p.rot)}`] : []),
    `pos: ${vec(p.pos)}`,
    `color: "${p.color}"`,
    ...(p.tip ? [`tip: "${p.tip}"`] : []),
    ...(p.mirror ? ["mirror: true"] : []),
    ...((p.seg ?? 1) > 1 ? [`seg: ${Math.round(p.seg ?? 1)}`] : []),
    ...(p.minLevel && p.minLevel > 1 ? [`minLevel: ${p.minLevel}`] : []),
    ...(p.maxLevel !== undefined ? [`maxLevel: ${p.maxLevel}`] : []),
  ];
  return `  { ${fields.join(", ")} },`;
};

const engineTs = (e: EngineAnchor): string => {
  const extra = [
    ...(e.minLevel && e.minLevel > 1 ? [`minLevel: ${e.minLevel}`] : []),
    ...(e.maxLevel !== undefined ? [`maxLevel: ${e.maxLevel}`] : []),
  ];
  return `{ pos: ${vec(e.pos)}, w: ${fmt(e.w)}${extra.length ? `, ${extra.join(", ")}` : ""} }`;
};

const articulationTs = (a: ArticulationDef): string =>
  `{ amp: ${fmt(a.amp)}, freq: ${fmt(a.freq)}, speed: ${fmt(a.speed)}, ` +
  `headStiff: ${fmt(a.headStiff)}, segLen: ${fmt(a.segLen)} }`;

/** The full paste-ready snippet: one `cls:` entry per catalog table. */
export const hullToCatalogTs = (cls: ShipClass, hull: HullDef): string =>
  [
    `// ${cls} — drydock export. Paste each entry into src/hull/catalog.ts.`,
    "",
    "// RECIPES",
    `${cls}: [`,
    ...hull.parts.map(partTs),
    "],",
    "",
    "// ENGINES",
    `${cls}: [${hull.engines.map(engineTs).join(", ")}],`,
    "",
    "// ARTICULATION",
    `${cls}: ${articulationTs(hull.articulation)},`,
  ].join("\n");
