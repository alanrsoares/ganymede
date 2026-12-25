// Pause menu: a dialog raised with ESC or a pad's Start mid-match. It carries
// the codex and the mixer too, because a pad cannot reach the HUD corners that
// open them. The render loop keeps drawing the frozen world behind the veil (see `wirePause`
// in main.ts, which ORs this store's `isOpen()` into the sim-freeze predicate),
// so this module only owns the menu chrome. The keyboard equivalent of the
// touch pause button (`makePauseButton`, src/ui/mobileControls.ts).

import { Button } from "@ganymede/ui/components/button";
import type { QualityStore } from "~/render/quality";
import type { Audio } from "~/runtime/audio";
import { BTN } from "~/runtime/gamepad";
import {
  createDialogStore,
  DialogShell,
  type DialogStore,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import { GraphicsSettings } from "./graphics";
import { AudioSettings } from "./mixer";
import { HelpRow, inputMode, padGuide, usePrompt } from "./padPrompts";
import { HudStatusToggle } from "./settings";
import { type Signal, useSignal } from "./signal";

export interface PauseMenu {
  open: () => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
}

export interface PauseMenuOpts {
  /** Restart the current match from the start (same config). */
  onRestart: () => void;
  /** Abandon the match and return to the title splash. */
  onQuit: () => void;
  /** Raise the codex above this menu. */
  onCodex: () => void;
  audio: Audio;
  /** Graphics tier control, so a stuttering run can be fixed without quitting. */
  quality: QualityStore;
  /** Smoothed frame time from the governor, for the readout. */
  frameMs: () => number;
  /** Persistent visibility signal for the top-right HUD status readout. */
  statusOn: Signal<boolean>;
}

const PadGuide = () => {
  const mode = useSignal(inputMode);
  if (mode === "keys") return null;
  return (
    <MenuSection title="Controller">
      <div className="flex flex-col gap-1">
        {padGuide(mode).map((row) => (
          <HelpRow key={row.action} {...row} />
        ))}
      </div>
    </MenuSection>
  );
};

const PauseView = ({
  store,
  onRestart,
  onQuit,
  onCodex,
  audio,
  quality,
  frameMs,
  statusOn,
}: {
  store: DialogStore;
} & PauseMenuOpts) => {
  const open = useDialogOpen(store);
  const resumeKey = usePrompt("ESC", BTN.START);
  const resume = () => store.close();
  const leaveTo = (next: () => void) => () => {
    store.close();
    next();
  };
  return (
    <DialogShell
      store={store}
      title="Paused"
      subtitle={`The battle is frozen. Press ${resumeKey} to resume.`}
      onClose={resume}
      // The input layer owns ESC: it also has to know when the codex is above.
      ignoreEscape
      padStart="Resume"
      wide
    >
      <div className="grid gap-2">
        <Button $size="lg" onClick={resume}>
          Resume
        </Button>
        <Button $variant="outline" $size="lg" onClick={onCodex}>
          Codex
        </Button>
        <Button $variant="outline" $size="lg" onClick={leaveTo(onRestart)}>
          Restart game
        </Button>
        <Button $variant="outline" $size="lg" onClick={leaveTo(onQuit)}>
          Quit to title
        </Button>
      </div>
      <MenuSection title="Sound">
        {/* It reads the levels when it mounts; M can change them in between. */}
        {open && <AudioSettings audio={audio} />}
      </MenuSection>
      <MenuSection title="Graphics">
        <GraphicsSettings quality={quality} frameMs={frameMs} />
      </MenuSection>
      <MenuSection title="HUD">
        <HudStatusToggle statusOn={statusOn} />
      </MenuSection>
      <PadGuide />
    </DialogShell>
  );
};

export const mountPauseMenu = (opts: PauseMenuOpts): PauseMenu => {
  const store = createDialogStore(false);
  mountReactDialog(<PauseView store={store} {...opts} />);
  return {
    open: () => store.open(),
    close: () => store.close(),
    toggle: () => (store.isOpen() ? store.close() : store.open()),
    isOpen: () => store.isOpen(),
  };
};
