// The properties that belong to the whole hull: engines, body motion, the
// ship it is for, and the recipe as code.

import { Accordion } from "@ganymede/ui/components/accordion";
import { Button } from "@ganymede/ui/components/button";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@ganymede/ui/components/toggle-group";
import type { ReactElement } from "react";
import { hullToCatalogTs } from "~/drydock/codegen";
import {
  addEngine,
  copyRecipe,
  delEngine,
  exportHull,
  hulls,
  importHull,
  setView,
  view,
} from "~/drydock/store";
import type { EngineAnchor, ShipClass } from "~/hull/catalog";
import { TEAMS } from "~/world/types";
import { Hint, NumberRow, Panel, Row, VectorRows } from "./fields";
import { teamSwatch } from "./swatch";

const EngineRows = ({
  engine,
  index,
}: {
  engine: EngineAnchor;
  index: number;
}): ReactElement => {
  const name = `Engine ${index + 1}`;
  return (
    <Panel title={name}>
      <VectorRows
        label="Position"
        value={engine.pos}
        range={[-1.8, 1.8, 0.01]}
        onChange={(axis, v) => {
          engine.pos[axis] = v;
        }}
      />
      <NumberRow
        of={name}
        label="Width"
        value={engine.w}
        range={[0.03, 0.4, 0.01]}
        onChange={(v) => {
          engine.w = v;
        }}
      />
      <NumberRow
        of={name}
        label="From rank"
        value={engine.minLevel ?? 1}
        range={[1, 5, 1]}
        onChange={(v) => {
          if (v <= 1) delete engine.minLevel;
          else engine.minLevel = v;
        }}
      />
      {hulls[view.cls].engines.length > 1 && (
        <Button
          $variant="ghost"
          $size="sm"
          className="self-end"
          onClick={() => delEngine(index)}
        >
          Remove
        </Button>
      )}
    </Panel>
  );
};

export const EnginesPanel = (): ReactElement => {
  const { engines } = hulls[view.cls];
  return (
    <>
      <Hint>Each engine burns from its own point on the hull.</Hint>
      <Accordion
        multiple
        defaultValue={engines.map((_, i) => `Engine ${i + 1}`)}
      >
        {engines.map((engine, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: engines are positional
          <EngineRows key={i} engine={engine} index={i} />
        ))}
      </Accordion>
      <Button $variant="outline" $size="sm" onClick={addEngine}>
        Add engine
      </Button>
    </>
  );
};

const MOTION = [
  ["amp", "Wave size", [0, 0.3, 0.005]],
  ["freq", "Wave count", [1, 8, 0.1]],
  ["speed", "Wave speed", [0, 3, 0.05]],
  ["headStiff", "Stiff from Y", [-0.5, 0.9, 0.05]],
  ["segLen", "Plate length", [0, 0.6, 0.05]],
] as const;

export const MotionPanel = (): ReactElement => {
  const { articulation } = hulls[view.cls];
  return (
    <div className="flex flex-col gap-1.5">
      {MOTION.map(([field, label, range]) => (
        <NumberRow
          key={field}
          label={label}
          value={articulation[field]}
          range={range}
          onChange={(v) => {
            articulation[field] = v;
          }}
        />
      ))}
      <Hint>
        How the body swims. The hull rests while you edit it, so open the flight
        preview to see this.
      </Hint>
    </div>
  );
};

const LORE: Record<ShipClass, readonly [name: string, role: string]> = {
  scout: ["Lamprey", "Fast recon. Eel body, sucker mouth and crescent fins."],
  fighter: [
    "Ossuary",
    "Quick guns, arc lightning at rank 5. Beaked skull and open ribcage.",
  ],
  heavy: [
    "Leviathan",
    "Tough rammer and carrier. Overlapping domes, tusks and flank guns.",
  ],
  interceptor: [
    "Stinger",
    "Seeking missiles from rank 3. Mantis scythes and a wasp waist.",
  ],
};

export const ShipPanel = (): ReactElement => {
  const [name, role] = LORE[view.cls];
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-sm font-semibold">{name}</p>
        <Hint>{role}</Hint>
      </div>
      <Row label="Team color">
        <ToggleGroup
          aria-label="Team color"
          value={String(view.team)}
          onValueChange={(team) => setView({ team: Number(team) })}
        >
          {TEAMS.map((team, i) => (
            <ToggleGroupItem
              key={team.name}
              value={String(i)}
              aria-label={team.name}
              title={team.name}
            >
              <span
                className="size-3 rounded-full"
                style={{ background: teamSwatch(team.rgb) }}
              />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
    </div>
  );
};

// A recipe is data, so its strings and numbers are all there is to pick out.
const VALUES = /("[^"]*"|-?\b\d[\d.]*\b)/;

export const CodePanel = (): ReactElement => (
  <div className="flex min-h-0 flex-col gap-2">
    <div className="flex gap-1">
      <Button $variant="outline" $size="sm" onClick={copyRecipe}>
        Copy TS
      </Button>
      <Button $variant="outline" $size="sm" onClick={exportHull}>
        Copy JSON
      </Button>
      <Button $variant="outline" $size="sm" onClick={importHull}>
        Paste JSON
      </Button>
    </div>
    <pre className="overflow-x-auto rounded-md border bg-background p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
      <code>
        {hullToCatalogTs(view.cls, hulls[view.cls])
          .split(VALUES)
          .map((text, i) => (
            // `split` puts the values at the odd places.
            // biome-ignore lint/suspicious/noArrayIndexKey: the pieces have no other identity
            <span key={i} className={i % 2 ? "text-primary" : undefined}>
              {text}
            </span>
          ))}
      </code>
    </pre>
  </div>
);
