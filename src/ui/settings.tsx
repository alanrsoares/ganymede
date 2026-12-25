// The HUD settings cluster: one corner button that opens one panel holding both
// the audio mixer and the graphics tier picker. They used to be two stacked
// popovers fighting for the bottom-right corner (and, on a phone, for the same
// safe-area gutter) — one button, one surface, labelled sections.

import { Card } from "@ganymede/ui/components/card";
import { HudButton } from "@ganymede/ui/components/hud";
import { SlidersIcon } from "@ganymede/ui/components/icons";
import { Switch, SwitchLabel } from "@ganymede/ui/components/switch";
import { useRef, useState } from "react";
import type { Audio } from "~/runtime/audio";
import { MenuSection, mountReactDialog } from "./dialog";
import type { GraphicsPanelProps } from "./graphics";
import { GraphicsSettings } from "./graphics";
import { AudioSettings } from "./mixer";
import { type Signal, useSignal } from "./signal";

export interface SettingsPanelProps extends GraphicsPanelProps {
  audio: Audio;
  statusOn: Signal<boolean>;
}

export const HudStatusToggle = ({
  statusOn,
}: {
  statusOn: Signal<boolean>;
}) => (
  <SwitchLabel>
    Status readout
    <Switch
      checked={useSignal(statusOn)}
      onCheckedChange={(next) => {
        statusOn.val = next;
      }}
    />
  </SwitchLabel>
);

const SettingsPanel = ({
  audio,
  quality,
  frameMs,
  statusOn,
}: SettingsPanelProps) => {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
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
        <Card className="flex max-h-[calc(100dvh-5rem)] w-[min(330px,calc(100vw-1.5rem))] flex-col gap-5 overflow-y-auto bg-popover p-4 shadow-2xl">
          <MenuSection title="Sound">
            <AudioSettings audio={audio} />
          </MenuSection>
          <MenuSection title="Graphics">
            <GraphicsSettings quality={quality} frameMs={frameMs} />
          </MenuSection>
          <MenuSection title="HUD">
            <HudStatusToggle statusOn={statusOn} />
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

export const mountSettings = (props: SettingsPanelProps): void =>
  mountReactDialog(<SettingsPanel {...props} />);
