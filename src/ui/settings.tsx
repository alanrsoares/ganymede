// The HUD settings cluster: one corner button that opens one panel holding both
// the audio mixer and the graphics tier picker. They used to be two stacked
// popovers fighting for the bottom-right corner (and, on a phone, for the same
// safe-area gutter) — one button, one surface, labelled sections.

import { Card } from "@ganymede/ui/components/card";
import { HudButton } from "@ganymede/ui/components/hud";
import { SlidersIcon } from "@ganymede/ui/components/icons";
import { RadioGroup, RadioSegment } from "@ganymede/ui/components/radio-group";
import { Switch, SwitchLabel } from "@ganymede/ui/components/switch";
import { useRef, useState } from "react";
import type { Audio } from "~/runtime/audio";
import {
  canFullscreen,
  isFullscreen,
  toggleFullscreen,
} from "~/runtime/fullscreen";
import { ControlsButton } from "./controls";
import { MenuSection, mountReactDialog } from "./dialog";
import type { GraphicsPanelProps } from "./graphics";
import { GraphicsSettings } from "./graphics";
import { AudioSettings } from "./mixer";
import { type Signal, useSignal } from "./signal";
import {
  followTextSize,
  TEXT_SIZES,
  type TextSize,
  textSize,
} from "./textSize";

export interface HudSwitches {
  statusOn: Signal<boolean>;
  hpOn: Signal<boolean>;
  shakeOn: Signal<boolean>;
  vibrateOn: Signal<boolean>;
  safeColoursOn: Signal<boolean>;
  /** Only in a match: each format opens on its own stick. */
  directOn?: Signal<boolean>;
}

export interface SettingsPanelProps extends GraphicsPanelProps {
  audio: Audio;
  hud: HudSwitches;
  onControls: () => void;
  /** The corner shows with the title screen; the pause menu has it in a match. */
  shown: Signal<boolean>;
}

const Toggle = ({ label, on }: { label: string; on: Signal<boolean> }) => (
  <SwitchLabel>
    {label}
    <Switch
      checked={useSignal(on)}
      onCheckedChange={(next) => {
        on.val = next;
      }}
    />
  </SwitchLabel>
);

const FullscreenToggle = () => (
  <SwitchLabel>
    Full screen
    <Switch
      checked={useSignal(isFullscreen)}
      onCheckedChange={toggleFullscreen}
    />
  </SwitchLabel>
);

const TextSizeSetting = () => (
  <div className="flex flex-col gap-1.5">
    <span id="text-size">Text size</span>
    <RadioGroup
      $layout="segments"
      aria-labelledby="text-size"
      value={useSignal(textSize)}
      onValueChange={(next) => {
        textSize.val = next as TextSize;
      }}
    >
      {TEXT_SIZES.map((size) => (
        <RadioSegment key={size} value={size}>
          {size}
        </RadioSegment>
      ))}
    </RadioGroup>
  </div>
);

export const HudSettings = ({ hud }: { hud: HudSwitches }) => (
  <>
    {canFullscreen && <FullscreenToggle />}
    <Toggle label="Score and objective" on={hud.statusOn} />
    <Toggle label="Hull bars on ships" on={hud.hpOn} />
    <Toggle label="Screen shake" on={hud.shakeOn} />
    <Toggle label="Vibration" on={hud.vibrateOn} />
    <Toggle label="Colour-blind palette" on={hud.safeColoursOn} />
    <TextSizeSetting />
    {hud.directOn && <Toggle label="Ship stops, no drift" on={hud.directOn} />}
  </>
);

const SettingsPanel = ({
  audio,
  quality,
  frameMs,
  hud,
  onControls,
  shown,
}: SettingsPanelProps) => {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (!useSignal(shown)) return null;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only catches Escape from the controls inside.
    <div
      data-pad-root="corner"
      className="hud-settings fixed right-3 bottom-3 z-50 flex flex-col items-end gap-2"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        setOpen(false);
        opener.current?.focus();
      }}
    >
      {open && (
        <Card className="flex max-h-[calc(100dvh-5rem)] w-[min(20.625rem,calc(100vw-1.5rem))] flex-col gap-5 overflow-y-auto bg-popover p-4 shadow-2xl">
          <MenuSection title="Sound">
            <AudioSettings audio={audio} />
          </MenuSection>
          <MenuSection title="Graphics">
            <GraphicsSettings quality={quality} frameMs={frameMs} />
          </MenuSection>
          <MenuSection title="Display">
            <HudSettings hud={hud} />
            <ControlsButton onOpen={onControls} />
          </MenuSection>
        </Card>
      )}
      <HudButton
        ref={opener}
        aria-label="Settings"
        aria-expanded={open}
        className="grid size-10 place-items-center"
        onClick={() => setOpen((o) => !o)}
      >
        <SlidersIcon className="size-5" />
      </HudButton>
    </div>
  );
};

export const mountSettings = (props: SettingsPanelProps): void => {
  followTextSize();
  mountReactDialog(<SettingsPanel {...props} />);
};
