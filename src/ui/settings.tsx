// The HUD settings cluster: one corner button for audio, graphics and HUD
// preferences. Audio and graphics used to be two stacked
// popovers fighting for the bottom-right corner (and, on a phone, for the same
// safe-area gutter) — one button, one surface, labelled sections.

import { Divider } from "@astryxdesign/core/Divider";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { VStack } from "@astryxdesign/core/Stack";
import { useState } from "react";
import type { Audio } from "~/runtime/audio";
import { mountReactDialog } from "./dialog";
import type { GraphicsPanelProps } from "./graphics";
import { GraphicsSettings } from "./graphics";
import { AudioSettings } from "./mixer";
import { type Signal, useSignal } from "./signal";

export interface SettingsPanelProps extends GraphicsPanelProps {
  audio: Audio;
  statusOn: Signal<boolean>;
}

const StatusSettings = ({ statusOn }: { statusOn: Signal<boolean> }) => {
  const shown = useSignal(statusOn);
  return (
    <SegmentedControl
      value={shown ? "shown" : "hidden"}
      onChange={(next) => {
        statusOn.val = next === "shown";
      }}
      label="Status overlay"
      size="sm"
      layout="fill"
    >
      <SegmentedControlItem value="shown" label="Shown" />
      <SegmentedControlItem value="hidden" label="Hidden" />
    </SegmentedControl>
  );
};

const SettingsPanel = ({
  audio,
  quality,
  frameMs,
  statusOn,
}: SettingsPanelProps) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="hud-settings fixed right-3 bottom-3 z-50 flex flex-col items-end gap-2">
      {open && (
        <Section variant="section" padding={3} width={330}>
          <VStack gap={2}>
            <AudioSettings audio={audio} />
            <Divider label="Graphics" />
            <GraphicsSettings quality={quality} frameMs={frameMs} />
            <Divider label="HUD" />
            <StatusSettings statusOn={statusOn} />
          </VStack>
        </Section>
      )}
      <IconButton
        icon="🎚️"
        label="Settings"
        variant="secondary"
        onClick={() => setOpen((o) => !o)}
      />
    </div>
  );
};

export const mountSettings = (props: SettingsPanelProps): void =>
  mountReactDialog(<SettingsPanel {...props} />);
