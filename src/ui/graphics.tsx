// Graphics settings: the player-facing face of `render/quality.ts`. A five-way
// segmented control (Auto + the four tiers), a live readout of what Auto
// currently resolves to and how fast frames are landing, and the frame limit.
//
// Rendered twice: in the corner settings panel (the only route into it from the
// attract screen / lobby, where ESC does nothing) and inside the pause menu.
// Both are pure views over the imperative `QualityStore` — every change calls
// straight through, and the store persists.

import { RadioGroup, RadioSegment } from "@ganymede/ui/components/radio-group";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  type FrameLimit,
  LIMITS,
  MODES,
  type QualityMode,
  type QualityStore,
} from "~/render/quality";

const LABELS: Record<QualityMode, string> = {
  auto: "Auto",
  low: "Low",
  medium: "Med",
  high: "High",
  ultra: "Ultra",
};

/** What each tier actually buys, so the choice isn't a guess. */
const BLURB: Record<QualityMode, string> = {
  auto: "Follows the frame rate.",
  low: "Lower resolution, no glow.",
  medium: "Lower resolution, soft glow.",
  high: "Full resolution, full glow.",
  ultra: "Sharpest picture, widest glow.",
};

const FrameLimitSetting = ({ quality }: { quality: QualityStore }) => (
  <div className="flex flex-col gap-1.5">
    <span id="frame-limit">Frame limit</span>
    <RadioGroup
      $layout="segments"
      aria-labelledby="frame-limit"
      value={useSyncExternalStore(quality.subscribe, quality.limit)}
      onValueChange={(next) => quality.setLimit(next as FrameLimit)}
    >
      {LIMITS.map((limit) => (
        <RadioSegment key={limit} value={limit}>
          {limit === "off" ? "Off" : limit}
        </RadioSegment>
      ))}
    </RadioGroup>
  </div>
);

export interface GraphicsPanelProps {
  quality: QualityStore;
  /** Smoothed frame time in ms from the governor; NaN before warm-up. */
  frameMs?: () => number;
}

/** Live smoothed frame time, sampled twice a second while the panel is open. */
const useFrameMs = (read?: () => number): number => {
  const [ms, setMs] = useState(() => read?.() ?? Number.NaN);
  useEffect(() => {
    if (!read) return;
    const id = setInterval(() => setMs(read()), 500);
    return () => clearInterval(id);
  }, [read]);
  return ms;
};

export const GraphicsSettings = ({ quality, frameMs }: GraphicsPanelProps) => {
  // The governor moves the effective tier behind React's back, so subscribe to
  // the store rather than mirroring it in state.
  const tier = useSyncExternalStore(quality.subscribe, quality.tier);
  const [mode, setMode] = useState<QualityMode>(quality.mode);
  const ms = useFrameMs(frameMs);

  const pick = (next: QualityMode) => {
    quality.setMode(next);
    setMode(next);
  };

  const fps = Number.isFinite(ms) ? ` · ${Math.round(1000 / ms)} fps` : "";
  return (
    <div className="flex flex-col gap-2">
      <RadioGroup
        $layout="segments"
        aria-label="Graphics quality"
        value={mode}
        onValueChange={(next) => pick(next as QualityMode)}
      >
        {MODES.map((m) => (
          <RadioSegment key={m} value={m}>
            {LABELS[m]}
          </RadioSegment>
        ))}
      </RadioGroup>
      <p className="text-xs text-muted-foreground tabular-nums">
        {mode === "auto" ? `Auto → ${LABELS[tier]}` : BLURB[mode]}
        {fps}
      </p>
      <FrameLimitSetting quality={quality} />
    </div>
  );
};
