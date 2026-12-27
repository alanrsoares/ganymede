// Everything about the active part: where it is, what shape it has, how it is
// repeated and coloured, and at which ranks a ship carries it.

import { Accordion } from "@ganymede/ui/components/accordion";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@ganymede/ui/components/toggle-group";
import type { ReactElement } from "react";
import { hasTip, PRIM_KINDS, primLabel, reshapePart } from "~/drydock/ops";
import {
  beginEdit,
  partsLabel,
  pushUndo,
  selection,
  touchHull,
} from "~/drydock/store";
import { POS_LIMIT, SCALE_LIMITS } from "~/drydock/transform";
import {
  PALETTE_KEYS,
  type PaletteKey,
  type PartDef,
  type PrimDef,
} from "~/hull/catalog";
import { Hint, NumberRow, Panel, Row, SwitchRow, VectorRows } from "./fields";
import { glows, swatch } from "./swatch";

const RAD = Math.PI / 180;
const degrees = (rad: number): number => Math.round((rad / RAD) * 10) / 10;

const Transform = ({ part }: { part: PartDef }): ReactElement => {
  // Read a missing rotation as zero, but never write it while rendering: a hull
  // would turn unsaved just from being looked at.
  const [x, y, z] = part.rot ?? [0, 0, 0];
  return (
    <Panel title="Transform">
      <VectorRows
        label="Position"
        value={part.pos}
        range={[-POS_LIMIT, POS_LIMIT, 0.01]}
        onChange={(axis, v) => {
          part.pos[axis] = v;
        }}
      />
      <VectorRows
        label="Rotation"
        value={[degrees(x), degrees(y), degrees(z)]}
        range={[-180, 180, 1]}
        onChange={(axis, v) => {
          part.rot ??= [0, 0, 0];
          part.rot[axis] = v * RAD;
        }}
      />
      <VectorRows
        label="Scale"
        value={part.scale}
        range={[...SCALE_LIMITS, 0.01]}
        onChange={(axis, v) => {
          part.scale[axis] = v;
        }}
      />
    </Panel>
  );
};

/** One number that sits straight on the shape. */
const PrimRow = <K extends string>({
  prim,
  field,
  label,
  range,
}: {
  prim: Record<K, number>;
  field: K;
  label: string;
  range: readonly [number, number, number];
}): ReactElement => (
  <NumberRow
    label={label}
    value={prim[field]}
    range={range}
    onChange={(v) => {
      prim[field] = v as Record<K, number>[K];
    }}
  />
);

type Prim<K extends PrimDef["kind"]> = Extract<PrimDef, { kind: K }>;

const HornRows = ({ prim }: { prim: Prim<"tube"> }): ReactElement => (
  <>
    <PrimRow
      prim={prim}
      field="length"
      label="Length"
      range={[0.05, 2, 0.01]}
    />
    <PrimRow
      prim={prim}
      field="width"
      label="Root width"
      range={[0.02, 1, 0.01]}
    />
    <NumberRow
      label="Curl °"
      value={degrees(prim.curl)}
      range={[-270, 270, 1]}
      onChange={(v) => {
        prim.curl = v * RAD;
      }}
    />
    <PrimRow prim={prim} field="lift" label="Lift" range={[-0.6, 0.6, 0.01]} />
    <NumberRow
      label="Barbs"
      value={prim.barbs ?? 0}
      range={[0, 14, 1]}
      onChange={(v) => {
        if (v > 0) prim.barbs = v;
        else delete prim.barbs;
      }}
    />
    <Hint>Scale Z below 0.5 flattens a horn into a blade.</Hint>
  </>
);

const WingRows = ({ prim }: { prim: Prim<"wing"> }): ReactElement => (
  <>
    <PrimRow prim={prim} field="span" label="Span" range={[0.2, 2, 0.01]} />
    <PrimRow prim={prim} field="fingers" label="Fingers" range={[2, 6, 1]} />
    <PrimRow
      prim={prim}
      field="spread"
      label="Spread"
      range={[0.3, 2.6, 0.01]}
    />
    <PrimRow prim={prim} field="torn" label="Torn" range={[0, 1, 0.01]} />
    <SwitchRow
      label="Skin"
      checked={prim.skin}
      onChange={(skin) => {
        prim.skin = skin;
      }}
    />
    <Hint>
      A wing is two parts in one place: the skin, and the bones without it.
    </Hint>
  </>
);

const PlumageRows = ({ prim }: { prim: Prim<"plumage"> }): ReactElement => (
  <>
    <PrimRow prim={prim} field="span" label="Span" range={[0.2, 2, 0.01]} />
    <PrimRow prim={prim} field="quills" label="Feathers" range={[1, 24, 1]} />
    <PrimRow
      prim={prim}
      field="long"
      label="Longest"
      range={[0.1, 0.8, 0.01]}
    />
    <PrimRow prim={prim} field="torn" label="Torn" range={[0, 1, 0.01]} />
    <Hint>
      A wing is two or three layers in one place, the short ones on top.
    </Hint>
  </>
);

const StopRows = ({
  prim,
  field,
  label,
}: {
  prim: Prim<"drape">;
  field: "line" | "open";
  label: string;
}): ReactElement => (
  <>
    {prim[field].map((value, i) => (
      <NumberRow
        // biome-ignore lint/suspicious/noArrayIndexKey: a stop is its place
        key={i}
        label={`${label} ${i + 1}`}
        value={value}
        range={[0, 1, 0.01]}
        onChange={(v) => {
          prim[field] = prim[field].with(i, v);
        }}
      />
    ))}
  </>
);

const DrapeRows = ({ prim }: { prim: Prim<"drape"> }): ReactElement => (
  <>
    <PrimRow
      prim={prim}
      field="length"
      label="Length"
      range={[0.05, 2, 0.01]}
    />
    <StopRows prim={prim} field="line" label="Width" />
    <StopRows prim={prim} field="open" label="Opening" />
    <PrimRow prim={prim} field="deep" label="Depth" range={[0.1, 2, 0.01]} />
    <PrimRow prim={prim} field="folds" label="Folds" range={[0, 24, 1]} />
    <PrimRow prim={prim} field="fold" label="Fold" range={[0, 0.4, 0.01]} />
    <PrimRow prim={prim} field="sag" label="Sag" range={[0, 2, 0.01]} />
    <PrimRow prim={prim} field="torn" label="Torn" range={[0, 1, 0.01]} />
    <Hint>Widths run from the top to the hem.</Hint>
  </>
);

const SlabRows = ({ prim }: { prim: Prim<"slab"> }): ReactElement => (
  <>
    <PrimRow prim={prim} field="tx" label="Taper X" range={[0.02, 1, 0.01]} />
    <PrimRow prim={prim} field="tz" label="Taper Z" range={[0.02, 1, 0.01]} />
    <NumberRow
      label="Bevel"
      value={prim.bevel ?? 0}
      range={[0, 0.24, 0.01]}
      onChange={(v) => {
        prim.bevel = v;
      }}
    />
  </>
);

const PrimRows = ({ prim }: { prim: PrimDef }): ReactElement | null => {
  switch (prim.kind) {
    case "slab":
      return <SlabRows prim={prim} />;
    case "hex":
      return (
        <PrimRow
          prim={prim}
          field="taper"
          label="Taper"
          range={[0.02, 1, 0.01]}
        />
      );
    case "tube":
      return <HornRows prim={prim} />;
    case "wing":
      return <WingRows prim={prim} />;
    case "plumage":
      return <PlumageRows prim={prim} />;
    case "drape":
      return <DrapeRows prim={prim} />;
    case "orb":
      return null;
  }
};

const Shape = ({ part }: { part: PartDef }): ReactElement => (
  <Panel title="Shape">
    <ToggleGroup
      aria-label="Shape"
      value={part.prim.kind}
      onValueChange={(kind) => {
        pushUndo(`shape ${primLabel(kind)}`);
        reshapePart(part, kind);
        touchHull();
      }}
    >
      {PRIM_KINDS.map((kind) => (
        <ToggleGroupItem key={kind} value={kind} className="capitalize">
          {primLabel(kind)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
    <PrimRows prim={part.prim} />
  </Panel>
);

const Repeat = ({ part }: { part: PartDef }): ReactElement => (
  <Panel title="Repeat">
    <SwitchRow
      label="Mirror X"
      checked={part.mirror ?? false}
      onChange={(mirror) => {
        part.mirror = mirror;
      }}
    />
    {(part.prim.kind === "slab" || part.prim.kind === "hex") && (
      <NumberRow
        label="Plates"
        value={part.seg ?? 1}
        range={[1, 9, 1]}
        onChange={(v) => {
          part.seg = v;
        }}
      />
    )}
  </Panel>
);

const ColorRow = ({
  label,
  value,
  onPick,
}: {
  label: string;
  value: PaletteKey;
  onPick: (key: PaletteKey) => void;
}): ReactElement => (
  <Row label={label}>
    {/* Radios: one of N, and the arrow keys walk the palette for free. */}
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">{label}</legend>
      {PALETTE_KEYS.map((key) => (
        <label
          key={key}
          title={glows(key) ? `${key}, glows` : key}
          className="relative size-5 cursor-pointer rounded-sm outline-offset-1 outline-primary has-checked:outline-2 has-focus-visible:outline-2 has-focus-visible:outline-foreground"
          style={{ background: swatch(key) }}
        >
          <input
            type="radio"
            className="sr-only"
            name={label}
            aria-label={key}
            checked={value === key}
            onChange={() => {
              // A walk across the palette is one undo step, not one per color.
              beginEdit(label.toLowerCase());
              onPick(key);
              touchHull();
            }}
          />
          {glows(key) && (
            <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-white" />
          )}
        </label>
      ))}
    </fieldset>
  </Row>
);

const Material = ({ part }: { part: PartDef }): ReactElement => (
  <Panel title="Material">
    <ColorRow
      label="Color"
      value={part.color}
      onPick={(key) => {
        // An unset tip follows the part, so only a real fade is stored.
        if (part.tip === key) delete part.tip;
        part.color = key;
      }}
    />
    {hasTip(part.prim.kind) && (
      <ColorRow
        label="Tip color"
        value={part.tip ?? part.color}
        onPick={(key) => {
          if (key === part.color) delete part.tip;
          else part.tip = key;
        }}
      />
    )}
    <Hint>Colors with a dot glow in play.</Hint>
  </Panel>
);

const Ranks = ({ part }: { part: PartDef }): ReactElement => (
  <Panel title="Ranks">
    <NumberRow
      label="From rank"
      value={part.minLevel ?? 1}
      range={[1, 5, 1]}
      onChange={(v) => {
        if (v <= 1) delete part.minLevel;
        else part.minLevel = v;
      }}
    />
    <NumberRow
      label="To rank"
      value={part.maxLevel ?? 5}
      range={[1, 5, 1]}
      onChange={(v) => {
        if (v >= 5) delete part.maxLevel;
        else part.maxLevel = v;
      }}
    />
  </Panel>
);

export const PartPanel = ({
  part,
}: {
  part: PartDef | undefined;
}): ReactElement => {
  if (!part)
    return (
      <Hint>
        Nothing is selected. Click a part in the viewport or in the list above.
      </Hint>
    );
  return (
    <>
      {selection().length > 1 && (
        <Hint>
          {partsLabel()} are selected. These fields change only the active one.
        </Hint>
      )}
      <Accordion
        multiple
        defaultValue={["Transform", "Shape", "Repeat", "Material"]}
      >
        <Transform part={part} />
        <Shape part={part} />
        <Repeat part={part} />
        <Material part={part} />
        <Ranks part={part} />
      </Accordion>
    </>
  );
};
