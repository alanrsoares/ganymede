// Pre-game setup screen: a dialog that
// produces a MatchConfig and hands it to `onStart`. Shown at boot and
// re-openable as "New Game" when a match ends. The render loop keeps running
// behind it (a blurred live preview), so this module only owns the menu chrome.

import { Slider } from "@ganymede/ui/components/slider";
import { Switch, SwitchLabel } from "@ganymede/ui/components/switch";
import { useState } from "react";
import { MAX_TEAMS, type MatchConfig } from "~/world";
import { DEFAULT_CONFIG } from "~/world/tuning";
import {
  ChoiceGroup,
  createDialogStore,
  DialogShell,
  type DialogStore,
  MenuSection,
  mountReactDialog,
} from "./dialog";

const SIM_NOMINAL_FPS = 45; // gens/s used to show the match length in seconds.

export interface Setup {
  show: () => void;
  hide: () => void;
  isOpen: () => boolean;
}

export interface SetupOpts {
  startHidden?: boolean;
  /** Called when the player dismisses the dialog (✕ / Escape / backdrop). */
  onClose?: () => void;
}

// Named starting points that fill every field at once.
interface Preset {
  name: string;
  blurb: string;
  config: MatchConfig;
}

const PRESETS: readonly Preset[] = [
  {
    name: "Duel",
    blurb: "2 teams · quick finish",
    config: {
      teams: 2,
      initialShips: 4,
      reinforceRate: 4,
      tempo: 52,
      reinforceGens: 30 * SIM_NOMINAL_FPS,
      format: "standard",
    },
  },
  {
    name: "Standard",
    blurb: "4 teams · default rules",
    config: DEFAULT_CONFIG,
  },
  {
    name: "Chaos",
    blurb: "4 teams · no room to turn",
    config: {
      teams: 4,
      initialShips: 10,
      reinforceRate: 8,
      tempo: 72,
      reinforceGens: 60 * SIM_NOMINAL_FPS,
      format: "standard",
    },
  },
  {
    name: "Sandbox",
    blurb: "4 teams · no timer",
    config: {
      teams: 4,
      initialShips: 8,
      reinforceRate: 5,
      tempo: 45,
      reinforceGens: 60 * SIM_NOMINAL_FPS,
      format: "endless",
    },
  },
];

// Every field of the config as reactive component state, shared by the
// sliders, the preset cards, and `readConfig`.
interface Fields {
  teams: number;
  ships: number;
  tempo: number;
  reinforce: number;
  lengthSec: number;
  endless: boolean;
}

const fieldsFromConfig = (c: MatchConfig): Fields => ({
  teams: c.teams,
  ships: c.initialShips,
  tempo: c.tempo,
  reinforce: c.reinforceRate,
  lengthSec: Math.round(c.reinforceGens / SIM_NOMINAL_FPS),
  endless: c.format === "endless",
});

const readConfig = (f: Fields): MatchConfig => ({
  teams: f.teams,
  initialShips: f.ships,
  reinforceRate: f.reinforce,
  tempo: f.tempo,
  reinforceGens: f.lengthSec * SIM_NOMINAL_FPS,
  format: f.endless ? "endless" : "standard",
});

// A preset is "selected" when the live fields still match every value it sets —
// so clicking it highlights it, and nudging any slider afterward auto-deselects.
const matchesPreset = (f: Fields, c: MatchConfig): boolean =>
  f.teams === c.teams &&
  f.ships === c.initialShips &&
  f.tempo === c.tempo &&
  f.reinforce === c.reinforceRate &&
  f.lengthSec === Math.round(c.reinforceGens / SIM_NOMINAL_FPS) &&
  f.endless === (c.format === "endless");

// One numeric slider, bound to a single field via typed get/set — keeps the
// control list data-driven instead of five near-identical JSX blocks.
interface SliderSpec {
  label: string;
  min: number;
  max: number;
  step: number;
  fmt: (v: number, f: Fields) => string;
  get: (f: Fields) => number;
  set: (v: number) => Partial<Fields>;
}

const SLIDERS: readonly SliderSpec[] = [
  {
    label: "Teams",
    min: 2,
    max: MAX_TEAMS,
    step: 1,
    fmt: String,
    get: (f) => f.teams,
    set: (v) => ({ teams: v }),
  },
  {
    label: "Ships per team",
    min: 2,
    max: 12,
    step: 1,
    fmt: String,
    get: (f) => f.ships,
    set: (v) => ({ ships: v }),
  },
  {
    label: "Speed",
    min: 10,
    max: 90,
    step: 1,
    fmt: (v) => `${Math.round((v / SIM_NOMINAL_FPS) * 100)}%`,
    get: (f) => f.tempo,
    set: (v) => ({ tempo: v }),
  },
  {
    label: "Reinforcements",
    min: 0,
    max: 10,
    step: 1,
    fmt: (v) => (v === 0 ? "off" : String(v)),
    get: (f) => f.reinforce,
    set: (v) => ({ reinforce: v }),
  },
  {
    label: "Reinforcements stop after",
    min: 15,
    max: 180,
    step: 5,
    // The window is a count of generations, so a faster match closes it sooner.
    fmt: (v, f) => `${Math.ceil((v * SIM_NOMINAL_FPS) / f.tempo)} s`,
    get: (f) => f.lengthSec,
    set: (v) => ({ lengthSec: v }),
  },
];

type Patch = (p: Partial<Fields>) => void;

const MatchControls = ({ fields, patch }: { fields: Fields; patch: Patch }) => (
  <div className="grid gap-x-5 gap-y-1 sm:grid-cols-2">
    {SLIDERS.map((s) => (
      <Slider
        key={s.label}
        label={s.label}
        min={s.min}
        max={s.max}
        step={s.step}
        value={s.get(fields)}
        onValueChange={(v) => patch(s.set(v))}
        format={(v) => s.fmt(v, fields)}
      />
    ))}
    <SwitchLabel>
      <span>
        Endless
        <span className="block text-[11px] text-muted-foreground">
          No timer, no winner
        </span>
      </span>
      <Switch
        checked={fields.endless}
        onCheckedChange={(v) => patch({ endless: v })}
      />
    </SwitchLabel>
  </div>
);

const PRESET_CHOICES = PRESETS.map(({ name, blurb }) => ({
  value: name,
  title: name,
  blurb,
}));

const presetNamed = (name: string): Preset =>
  PRESETS.find((p) => p.name === name) ?? PRESETS[0];

const SetupView = ({
  store,
  onStart,
  onClose,
}: {
  store: DialogStore;
  onStart: (config: MatchConfig) => void;
  onClose: () => void;
}) => {
  const [fields, setFields] = useState<Fields>(() =>
    fieldsFromConfig(DEFAULT_CONFIG),
  );
  const preset = PRESETS.find((p) => matchesPreset(fields, p.config));
  const patch: Patch = (p) => setFields((f) => ({ ...f, ...p }));
  const start = () => {
    store.close();
    onStart(readConfig(fields));
  };
  const close = () => {
    store.close();
    onClose();
  };
  return (
    <DialogShell
      store={store}
      title="Autobattle"
      subtitle="Choose a preset, or set the match yourself."
      onClose={close}
      action={{ label: "Launch match", run: start }}
    >
      <MenuSection title="Presets">
        <ChoiceGroup
          label="Presets"
          value={preset?.name ?? null}
          choices={PRESET_CHOICES}
          onSelect={(name) =>
            setFields(fieldsFromConfig(presetNamed(name).config))
          }
        />
      </MenuSection>
      <MenuSection title="Match">
        <MatchControls fields={fields} patch={patch} />
      </MenuSection>
    </DialogShell>
  );
};

export const mountSetup = (
  onStart: (config: MatchConfig) => void,
  opts: SetupOpts = {},
): Setup => {
  const store = createDialogStore(!opts.startHidden);
  mountReactDialog(
    <SetupView
      store={store}
      onStart={onStart}
      onClose={() => opts.onClose?.()}
    />,
  );
  return {
    show: () => store.open(),
    hide: () => store.close(),
    isOpen: () => store.isOpen(),
  };
};
