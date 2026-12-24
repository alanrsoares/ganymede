// The HUD settings cluster: one corner button that opens one panel holding both
// the audio mixer and the graphics tier picker. They used to be two stacked
// popovers fighting for the bottom-right corner (and, on a phone, for the same
// safe-area gutter) — one button, one surface, two labelled sections.

import { Divider } from "@astryxdesign/core/Divider";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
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

export const HudStatusToggle = ({
  statusOn,
}: {
  statusOn: Signal<boolean>;
}) => {
  const shown = useSignal(statusOn);
  return (
    <HStack justify="between" vAlign="center">
      <Text size="xsm" weight="semibold">
        Status readout
      </Text>
      <ToggleButton
        label={shown ? "Shown" : "Hidden"}
        isPressed={shown}
        onPressedChange={(next) => {
          statusOn.val = next;
        }}
        size="sm"
      />
    </HStack>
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
        <Section
          variant="section"
          padding={3}
          width="min(330px, calc(100vw - 1.5rem))"
          className="max-h-[calc(100dvh-5rem)] overflow-y-auto"
        >
          <VStack gap={2}>
            <AudioSettings audio={audio} />
            <Divider label="Graphics" />
            <GraphicsSettings quality={quality} frameMs={frameMs} />
            <Divider label="HUD" />
            <HudStatusToggle statusOn={statusOn} />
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
