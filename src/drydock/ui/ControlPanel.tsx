// Left panel: scene controls — ship class, team tint, tilt, view toggles,
// keyboard shortcuts and the class lore card. Pure astryx components over
// the store.

import { Kbd } from "@astryxdesign/core/Kbd";
import { Slider } from "@astryxdesign/core/Slider";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import type { ReactElement } from "react";
import {
  setCls,
  setDesign,
  setLevel,
  setTeam,
  setTiltDeg,
  toggleBank,
  toggleMono,
  togglePause,
  toggleSpin,
  view,
} from "~/drydock/store";
import { SHIP_CLASSES, type ShipClass } from "~/hull/catalog";
import { hullSilhouettePath } from "~/hull/silhouette";
import { TEAMS } from "~/world/types";
import { ConsoleButton, DeckHeader, SectionLabel } from "./chrome";

const ArchetypeGlyph = ({
  cls,
  isSelected,
}: {
  cls: ShipClass;
  isSelected: boolean;
}) => (
  <svg
    viewBox="0 0 24 24"
    className="h-4 w-4 shrink-0 transition-colors"
    fill="none"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path
      d={hullSilhouettePath(cls)}
      fill={isSelected ? "var(--color-accent)" : "rgba(255, 255, 255, 0.25)"}
      stroke={isSelected ? "var(--color-accent)" : "rgba(255, 255, 255, 0.6)"}
      strokeWidth="1.6"
    />
  </svg>
);

const GEAR: Record<ShipClass, { title: string; desc: string }> = {
  scout: {
    title: "scout · lamprey",
    desc: "speed 1.3× · recon · eel body, sucker mouth, crescent fins, twin gill engines",
  },
  fighter: {
    title: "fighter · ossuary",
    desc: "cadence 1.39× · L5 arc lightning · beaked skull, open ribcage, three finger bones a wing",
  },
  heavy: {
    title: "heavy · leviathan",
    desc: "hp 1.5× · rammer/carrier · overlapping domes, tusks, a gun on each flank",
  },
  interceptor: {
    title: "interceptor · stinger",
    desc: "speed 1.12× · seeking missiles L3+ · mantis scythes, lance, wasp waist",
  },
};

const SHORTCUTS: Array<[keys: string, action: string]> = [
  ["1", "ship class (1–4)"],
  ["d", "design mode"],
  ["space", "pause"],
  ["m", "mono tint"],
  ["b", "bank sweep"],
  ["c", "collapse control deck"],
  ["escape", "exit design"],
];

// Design-mode transforms live in gizmo.ts — they need the projected gizmo frame.
const DESIGN_SHORTCUTS: Array<[keys: string, action: string]> = [
  ["w", "gizmo move mode"],
  ["r", "gizmo scale mode"],
  ["shift+left", "nudge part in view plane (any arrow)"],
  ["shift+alt+up", "nudge part depth · z (up/down)"],
];

const ClassPicker = (): ReactElement => (
  <div className="class-grid">
    {SHIP_CLASSES.map((cls, i) => {
      const selected = view.cls === cls;
      const callsign = GEAR[cls].title.split(" · ")[1];
      return (
        <button
          key={cls}
          type="button"
          data-hull-class={cls}
          className={`class-card${selected ? " is-selected" : ""}`}
          aria-pressed={selected}
          onClick={() => setCls(cls)}
        >
          <span className="class-card__topline">
            <span className="class-card__glyph">
              <ArchetypeGlyph cls={cls} isSelected={selected} />
            </span>
            <span className="class-card__index">0{i + 1}</span>
          </span>
          <span className="class-card__name">{cls}</span>
          <span className="class-card__callsign">{callsign}</span>
        </button>
      );
    })}
  </div>
);

const TeamSwatches = (): ReactElement => (
  <div className="swatch-row">
    {TEAMS.map((team, i) => (
      <Tooltip key={team.name} content={`team ${team.name}`}>
        <button
          type="button"
          className={`swatch${i === view.team ? " on" : ""}`}
          style={{
            background: `rgb(${team.rgb.map((c) => Math.round(c * 255)).join(",")})`,
          }}
          aria-label={`team ${team.name}`}
          aria-pressed={i === view.team}
          onClick={() => setTeam(i)}
        />
      </Tooltip>
    ))}
  </div>
);

const RANKS = [
  { level: 1, label: "L1" },
  { level: 2, label: "L2" },
  { level: 3, label: "L3" },
  { level: 4, label: "L4" },
  { level: 5, label: "L5" },
] as const;

const RankPicker = (): ReactElement => (
  <div className="rank-row">
    {RANKS.map(({ level, label }) => (
      <ConsoleButton
        key={level}
        label={label}
        active={view.level === level}
        ariaPressed={view.level === level}
        onClick={() => setLevel(level)}
      />
    ))}
  </div>
);

const ViewToggles = (): ReactElement => (
  <div className="toggle-row">
    <ConsoleButton
      label="spin"
      active={view.spin}
      ariaPressed={view.spin}
      onClick={toggleSpin}
    />
    <ConsoleButton
      label="bank sweep"
      active={view.bank}
      ariaPressed={view.bank}
      onClick={toggleBank}
    />
    <ConsoleButton
      label="mono tint"
      active={view.mono}
      ariaPressed={view.mono}
      onClick={toggleMono}
    />
    <ConsoleButton
      label={view.paused ? "resume" : "pause"}
      active={view.paused}
      ariaPressed={view.paused}
      onClick={togglePause}
    />
  </div>
);

const DesignLaunch = (): ReactElement => (
  <button
    type="button"
    className={`design-launch${view.design ? " is-active" : ""}`}
    aria-pressed={view.design}
    onClick={() => setDesign(!view.design)}
  >
    <span className="design-launch__mark" aria-hidden="true">
      {view.design ? "●" : "↗"}
    </span>
    <span className="design-launch__copy">
      <strong>{view.design ? "designer open" : "open hull designer"}</strong>
      <small>
        {view.design ? "esc to return to inspection" : "shape, tune, export"}
      </small>
    </span>
    <span className="design-launch__key" aria-hidden="true">
      D
    </span>
  </button>
);

const Shortcuts = (): ReactElement => (
  <details className="shortcut-drawer">
    <summary>
      <span>keymap</span>
      <span className="shortcut-drawer__hint">
        {SHORTCUTS.length + DESIGN_SHORTCUTS.length} shortcuts
      </span>
    </summary>
    <VStack gap={1} className="shortcut-list">
      {SHORTCUTS.map(([keys, action]) => (
        <HStack key={keys} gap={2} vAlign="center">
          <Kbd keys={keys} />
          <Text type="supporting">{action}</Text>
        </HStack>
      ))}
      <div className="shortcut-group__label">design mode</div>
      {DESIGN_SHORTCUTS.map(([keys, action]) => (
        <HStack key={keys} gap={2} vAlign="center">
          <Kbd keys={keys} />
          <Text type="supporting">{action}</Text>
        </HStack>
      ))}
      <Text type="supporting" display="block" className="orbit-note">
        drag hull to orbit · x yaw · y pitch
      </Text>
    </VStack>
  </details>
);

export const ControlPanel = (): ReactElement => {
  const gear = GEAR[view.cls];
  return (
    <div className="control-column">
      <DeckHeader
        eyebrow="hull lab"
        title="drydock"
        code="01 / 02"
        subtitle="Inspect the silhouette. Then make it strange."
      />

      <DesignLaunch />

      <section className="control-section control-section--class">
        <SectionLabel index="01">hull class</SectionLabel>
        <ClassPicker />
        <div className="class-readout">
          <span className="class-readout__title">{gear.title}</span>
          <span className="class-readout__desc">{gear.desc}</span>
        </div>
      </section>

      <section className="control-section">
        <SectionLabel index="02">presentation</SectionLabel>
        <div className="presentation-grid">
          <div className="presentation-control">
            <div className="field-header">
              <span className="field-caption">team tint</span>
              <span className="swatch-name">
                {TEAMS[view.team]?.name ?? "unknown"}
              </span>
            </div>
            <TeamSwatches />
          </div>
          <div className="presentation-control tilt-control">
            <Slider
              label="tilt"
              min={0}
              max={60}
              step={1}
              value={view.tiltDeg}
              onChange={setTiltDeg}
              formatValue={(v) => `${v}°`}
              valueDisplay="text"
            />
          </div>
        </div>
        <div className="presentation-control">
          <div className="field-header">
            <span className="field-caption">ship rank</span>
            <span className="swatch-name">
              {view.level >= 5
                ? "ace (tier 3)"
                : view.level >= 3
                  ? "veteran (tier 2)"
                  : "stock (tier 1)"}
            </span>
          </div>
          <RankPicker />
        </div>
      </section>

      <section className="control-section">
        <SectionLabel index="03">camera & playback</SectionLabel>
        <ViewToggles />
      </section>

      <Shortcuts />
    </div>
  );
};
