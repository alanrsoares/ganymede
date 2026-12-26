// The design loop of a hull, in one step: each form now and before, what the
// numbers say about it next to its peers, and which parts nobody can see.
//
//   bun run design chaos              # every form, next to main
//   bun run design chaos/1 leech      # one form; a hull that has only one
//   bun run design chaos --vs=HEAD~3  # next to another commit
//   bun run design chaos --at=612,240 # the part at that pixel of the sheet
//
// The sheet goes to dist/design/<names>.png, one row for each form: before, now,
// then now in grey over now when you squint, then the outline that came (green)
// and went (red) over a map of the parts. dist/design/cold/ holds each form
// alone, under a name that gives nothing away, for a reader who has not seen
// it: .agents/skills/hull-critique says how to ask one.
//
// It needs a GPU and no browser. `bun run look --vs=main` shows it in play.

import { rm } from "node:fs/promises";
import { GREAT_HORRORS, HORROR_IDS } from "~/hull/horrors";
import type { HullId } from "~/hull/ids";
import { type Mesh, meshStride } from "~/render/mesh";
import {
  type Focus,
  focusOf,
  HUES,
  huesOf,
  likeness,
  litEdge,
  type Mask,
  maskOf,
  type Still,
  solidity,
} from "./lib/lens";
import { change, grey, paper, parts, sized, squinted } from "./lib/plate";
import { downsampleRgba } from "./lib/png";
import { CYAN, type Kit, kitOf, openStudio, packInstance } from "./lib/studio";
import { treeOf } from "./lib/tree";

const OUT = "dist/design";
const SIDE = 360;
const SS = 2;
const RAW = SIDE * SS;
const PAD = 12;
const HALF = (SIDE - PAD) / 2;
/** About as wide as a small horror in play. */
const TINY = 30;
const PLAY = { tilt: (28 * Math.PI) / 180, roll: 0, rgb: CYAN };

const args = process.argv.slice(2);
const flag = (name: string): string | undefined =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const ref = flag("vs") ?? "main";
const [now, before] = await Promise.all([kitOf(), treeOf(ref).then(kitOf)]);
const { SHIP_CLASSES, TIER_LEVELS } = now.catalog;
const { HULL_IDS, isHorror, tiersOf } = now.ids;

interface Form {
  readonly hull: HullId;
  readonly level: number;
}
const formsOf = (hull: HullId): Form[] =>
  tiersOf(hull).map((tier) => ({ hull, level: TIER_LEVELS[tier] }));
const hasHull = (kit: Kit, hull: HullId): boolean =>
  kit.ids.HULL_IDS.includes(hull);
const nameOf = ({ hull, level }: Form): string => `${hull}/${level}`;

const wanted = args
  .filter((a) => !a.startsWith("--"))
  .flatMap((arg) => {
    const [hull, level] = arg.split("/");
    if (!HULL_IDS.includes(hull as HullId))
      throw new Error(`no hull "${hull}": use ${HULL_IDS.join(", ")}`);
    const forms = formsOf(hull as HullId);
    return level ? forms.filter((f) => f.level === Number(level)) : forms;
  });
if (wanted.length === 0) throw new Error("name a hull: bun run design chaos");

using studio = await openStudio(RAW);

const shootAt = (
  kit: Kit,
  { hull, level }: Form,
  radius: number,
  look: { mesh?: Mesh; shader?: string } = {},
): Promise<Uint8Array> => {
  const { mesh = kit.bake.makeHullMesh(hull, level), shader } = look;
  studio.bend(kit, hull, level);
  const heading = isHorror(hull) ? 0 : Math.PI;
  const at = { x: RAW / 2, y: RAW / 2, radius, heading };
  return studio.shoot(studio.pass(kit, hull, mesh, { shader }), {
    instances: packInstance(kit, at, PLAY),
    count: 1,
  });
};

/** How far from the middle a hull is drawn, in its own units. */
const reachOf = async (kit: Kit, form: Form): Promise<number> => {
  const radius = RAW / 6; // no body reaches past 3
  const raw = await shootAt(kit, form, radius);
  let far = 0;
  for (let i = 0; i < RAW * RAW; i++) {
    const [x, y] = [i % RAW, Math.floor(i / RAW)];
    if (raw[y * studio.rowBytes + x * 4 + 3])
      far = Math.max(far, Math.abs(x - RAW / 2), Math.abs(y - RAW / 2));
  }
  return far / radius;
};

/** One scale for all forms of a hull, and for all of its past. */
const radii = new Map<HullId, number>();
const radiusOf = async (hull: HullId): Promise<number> => {
  const known = radii.get(hull);
  if (known) return known;
  let far = 0;
  for (const kit of [now, before].filter((k) => hasHull(k, hull)))
    for (const form of formsOf(hull))
      far = Math.max(far, await reachOf(kit, form));
  const radius = (RAW * 0.48) / far;
  radii.set(hull, radius);
  return radius;
};

const shoot = async (kit: Kit, form: Form, mesh?: Mesh, shader?: string) =>
  shootAt(kit, form, await radiusOf(form.hull), { mesh, shader });

const still = async (kit: Kit, form: Form): Promise<Still> => {
  const raw = await shoot(kit, form);
  const rgba = downsampleRgba(raw, studio.rowBytes, SIDE, SIDE, SS);
  return { rgba, side: SIDE };
};

// --- which part is where -----------------------------------------------------

/** The hull with each vertex painted in the number of its part. */
const numbered = (form: Form): Mesh => {
  const mesh = now.bake.makeHullMesh(form.hull, form.level);
  const data = mesh.data.slice();
  const stride = meshStride(mesh);
  let v = 0;
  now.ids.formParts(form.hull, form.level).forEach((part, i) => {
    const digits = [i & 15, (i >> 4) & 15, i >> 8].map((d) => d / 15);
    const end = v + now.bake.assembleShipMesh([part]).vertexCount;
    for (; v < end; v++) data.set(digits, v * stride + 6);
  });
  return { ...mesh, data };
};

const FRAGMENT = "fn fs(in: VSOut) -> @location(0) vec4f {";
const PLAIN = now.shader.replace(
  FRAGMENT,
  `${FRAGMENT} return vec4f(in.baseCol, 1.0); }\nfn unused(in: VSOut) -> vec4f {`,
);
if (PLAIN === now.shader) throw new Error("ship.wgsl: `fs` has a new head");

/** The part under each pixel of the raw picture, or -1. */
const partMap = async (form: Form): Promise<Int16Array> => {
  const raw = await shoot(now, form, numbered(form), PLAIN);
  return Int16Array.from({ length: RAW * RAW }, (_, i) => {
    const o = Math.floor(i / RAW) * studio.rowBytes + (i % RAW) * 4;
    const [r, g, b] = [0, 1, 2].map((c) => Math.round((raw[o + c] * 15) / 255));
    return raw[o + 3] ? r + g * 16 + b * 256 : -1;
  });
};

const partsOf = ({ hull, level }: Form) =>
  now.ids.formParts(hull, level).filter((p) => p.moult !== "shed");

const partText = (form: Form, i: number): string => {
  const { prim, color, pos, scale, mirror } = partsOf(form)[i];
  const at = (v: readonly number[]) => v.map((n) => +n.toFixed(2)).join(", ");
  return `part ${i}: ${color} ${prim.kind} at [${at(pos)}], scale [${at(scale)}]${mirror ? ", mirrored" : ""}`;
};

// --- the report --------------------------------------------------------------

interface Reading {
  readonly name: string;
  readonly mask: Mask;
  readonly solid: number;
  readonly lit: number;
  readonly focus: Focus;
  readonly hues: string;
}
const read = (form: Form, picture: Still): Reading => {
  const mask = maskOf(picture);
  const hues = huesOf(picture, mask);
  return {
    name: nameOf(form),
    mask,
    solid: solidity(mask, SIDE),
    lit: litEdge(picture, mask),
    focus: focusOf(picture),
    hues: HUES.filter((h) => hues[h] >= 0.05)
      .toSorted((a, b) => hues[b] - hues[a])
      .map((h) => `${h} ${Math.round(hues[h] * 100)}%`)
      .join(", "),
  };
};

const peersOf = ({ hull, level }: Form): Form[] => {
  const kinds: readonly (readonly HullId[])[] = [
    SHIP_CLASSES,
    GREAT_HORRORS,
    HORROR_IDS.filter((id) => !GREAT_HORRORS.includes(id)),
  ];
  const kind = kinds.find((ids) => ids.includes(hull)) ?? [];
  return kind
    .flatMap(formsOf)
    .filter((f) => f.hull !== hull || f.level !== level);
};

const readings = new Map<string, Reading>();
const readingOf = async (form: Form): Promise<Reading> => {
  const known = readings.get(nameOf(form));
  if (known) return known;
  const fresh = read(form, await still(now, form));
  readings.set(fresh.name, fresh);
  return fresh;
};

const twinOf = (mine: Reading, peers: readonly Reading[]) =>
  peers
    .map((p) => ({ name: p.name, like: likeness(mine.mask, p.mask) }))
    .reduce((a, b) => (b.like > a.like ? b : a), { name: "none", like: 0 });

/** Parts that show no more than a speck, one line for each kind. What turns in
 * play may still come into sight. */
const hiddenIn = (form: Form, map: Int16Array): string[] => {
  const seen = new Map<number, number>();
  for (const i of map) seen.set(i, (seen.get(i) ?? 0) + 1);
  const lost = partsOf(form)
    .map(({ color, prim }, i) => ({ kind: `${color} ${prim.kind}`, i }))
    .filter(({ i }) => (seen.get(i) ?? 0) < 8);
  return Object.entries(Object.groupBy(lost, (p) => p.kind)).map(
    ([kind, all = []]) =>
      `  never seen: ${all.length} ${kind}, part ${all.map((p) => p.i).join(" ")}`,
  );
};

const focusText = (form: Form, { x, y }: Focus, map: Int16Array): string => {
  const [px, py] = [x, y].map((v) => Math.floor((v + 0.5) * RAW));
  const part = map[py * RAW + px];
  return part < 0 ? "a gap" : partText(form, part);
};

const report = async ({ form, was, is, map }: Row): Promise<void> => {
  const mine = read(form, is);
  const old = was && read(form, was);
  const peers: Reading[] = [];
  for (const peer of peersOf(form)) peers.push(await readingOf(peer));
  const line = (what: string, of: (r: Reading) => number, hint: string) => {
    const [low, high] = [Math.min, Math.max].map((f) => f(...peers.map(of)));
    const from = old ? of(old).toFixed(2) : "new";
    return `  ${what.padEnd(9)}${from.padStart(5)} → ${of(mine).toFixed(2)}   peers ${low.toFixed(2)}–${high.toFixed(2)}   ${hint}`;
  };
  const twin = twinOf(mine, peers);
  const { vertexCount } = now.bake.makeHullMesh(form.hull, form.level);
  console.log(
    [
      `\n${mine.name}: ${partsOf(form).length} parts, ${Math.round(vertexCount / 3)} triangles`,
      line("solid", (r) => r.solid, "less has more air in the outline"),
      line("lit edge", (r) => r.lit, "less is lost on a dark stage"),
      line(
        "focus",
        (r) => r.focus.lead,
        "1 is a tie, more has one place to look",
      ),
      `  looks first at ${focusText(form, mine.focus, map)}`,
      `  colours  ${old ? `${old.hues}  →  ` : ""}${mine.hues}`,
      `  outline is ${twin.like.toFixed(2)} like ${twin.name}${old ? ` and ${likeness(mine.mask, old.mask).toFixed(2)} like itself before` : ""}`,
      ...hiddenIn(form, map),
    ].join("\n"),
  );
};

// --- the sheet ---------------------------------------------------------------

interface Row {
  readonly form: Form;
  readonly was?: Still;
  readonly is: Still;
  readonly map: Int16Array;
}

const drawRow = async (form: Form): Promise<Row> => {
  const was = hasHull(before, form.hull) && (await still(before, form));
  return {
    form,
    ...(was ? { was } : {}),
    is: await still(now, form),
    map: await partMap(form),
  };
};

const COLUMN = [0, 1, 2].map((k) => PAD + k * (SIDE + PAD));

const drawSheet = (rows: readonly Row[]): Uint8Array => {
  const page = paper(PAD + 3 * (SIDE + PAD), PAD + rows.length * (SIDE + PAD));
  for (const [r, { was, is, map }] of rows.entries()) {
    const y = PAD + r * (SIDE + PAD);
    if (was) page.paste(was, COLUMN[0], y);
    page.paste(is, COLUMN[1], y);
    const mask = maskOf(is);
    const quarters = [
      grey(is),
      change(mask, was ? maskOf(was) : mask, SIDE),
      squinted(is, TINY),
      parts(map, RAW),
    ];
    for (const [q, picture] of quarters.entries())
      page.paste(
        sized(picture, HALF),
        COLUMN[2] + (q % 2) * (HALF + PAD),
        y + (q >> 1) * (HALF + PAD),
      );
  }
  return page.png();
};

/** Each picture alone, in no order, so that a reader cannot tell what it should
 * be or which one is new. The key stays out of their folder. */
const writeCold = async (rows: readonly Row[]): Promise<void> => {
  const all = rows
    .flatMap(({ form, was, is }) => [
      { name: `${nameOf(form)} now`, picture: is },
      ...(was && !Bun.deepEquals(was.rgba, is.rgba)
        ? [{ name: `${nameOf(form)} before`, picture: was }]
        : []),
    ])
    .map((entry) => ({ entry, lot: Math.random() }))
    .toSorted((a, b) => a.lot - b.lot);
  await rm(`${OUT}/cold`, { recursive: true, force: true });
  const key: Record<string, string> = {};
  for (const [i, { entry }] of all.entries()) {
    const letter = String.fromCharCode(97 + i);
    const page = paper(SIDE, SIDE);
    page.paste(entry.picture, 0, 0);
    await Bun.write(`${OUT}/cold/${letter}.png`, page.png());
    key[letter] = entry.name;
  }
  await Bun.write(`${OUT}/cold-key.json`, JSON.stringify(key, null, 2));
};

/** The part at a pixel of the sheet, from either of its two large pictures. */
const pick = async (at: string): Promise<string> => {
  const [px, py] = at.split(",").map(Number);
  const form = wanted[Math.floor((py - PAD) / (SIDE + PAD))];
  const x = px - (px < COLUMN[1] ? COLUMN[0] : COLUMN[1]);
  const y = (py - PAD) % (SIDE + PAD);
  if (!form || !(x >= 0 && x < SIDE && y >= 0 && y < SIDE))
    throw new Error(`--at=${at} is not on a large picture`);
  const part = (await partMap(form))[y * SS * RAW + x * SS];
  return `${nameOf(form)}: ${part < 0 ? "nothing there" : partText(form, part)}`;
};

const at = flag("at");
if (at) console.log(await pick(at));
else {
  const rows: Row[] = [];
  for (const form of wanted) rows.push(await drawRow(form));
  for (const row of rows) await report(row);
  const file = `${OUT}/${[...new Set(wanted.map((f) => f.hull))].join("-")}.png`;
  await Bun.write(file, drawSheet(rows));
  await writeCold(rows);
  console.log(`\nbefore is ${ref} → ${file}`);
}
