// Audio mixer: per-bus faders (master / music / sfx / voice), a sound switch and a
// track-skip. Pure view over the imperative `Audio` port — every change calls
// straight through to it (which persists + smooths the gain).
//
// Shown in the settings corner (settings.tsx) and in the pause menu.

import { Button } from "@ganymede/ui/components/button";
import { SkipIcon } from "@ganymede/ui/components/icons";
import { Slider } from "@ganymede/ui/components/slider";
import { Switch, SwitchLabel } from "@ganymede/ui/components/switch";
import { useState } from "react";
import type { Audio, Bus } from "~/runtime/audio";

const pct = (v: number) => `${Math.round(v * 100)}%`;

const BUSES: readonly { bus: Bus; label: string }[] = [
  { bus: "master", label: "Master" },
  { bus: "music", label: "Music" },
  { bus: "sfx", label: "Effects" },
  { bus: "voice", label: "Voice" },
];

export const AudioSettings = ({ audio }: { audio: Audio }) => {
  const init = audio.getLevels();
  const [muted, setMuted] = useState(init.muted);
  const [levels, setLevels] = useState<Record<Bus, number>>({
    master: init.master,
    music: init.music,
    sfx: init.sfx,
    voice: init.voice,
  });

  const setBus = (bus: Bus) => (v: number) => {
    setLevels((l) => ({ ...l, [bus]: v }));
    audio.setLevel(bus, v);
  };
  const onMute = () => {
    audio.toggleMute();
    setMuted(audio.getLevels().muted);
  };

  return (
    <div className="flex flex-col gap-1">
      <SwitchLabel className="pb-1">
        Sound
        <Switch checked={!muted} onCheckedChange={onMute} />
      </SwitchLabel>
      {BUSES.map(({ bus, label }) => (
        <Slider
          key={bus}
          label={label}
          min={0}
          max={1}
          step={0.01}
          value={levels[bus]}
          onValueChange={setBus(bus)}
          format={pct}
        />
      ))}
      <Button
        $variant="outline"
        $size="sm"
        className="self-start"
        title="Next track (.)"
        onClick={() => audio.skip()}
      >
        <SkipIcon />
        Next track
      </Button>
    </div>
  );
};
