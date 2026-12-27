// Pause menu: the one way out of a match, raised with ESC, a pad's Start or the
// button in the top-left corner. It carries the codex, the settings and the
// controls, so the HUD does not have to. The loop keeps drawing the frozen world
// behind the veil (`isPaused` in main.ts reads this store's `isOpen()`).

import { Button } from "@ganymede/ui/components/button";
import { HudButton } from "@ganymede/ui/components/hud";
import type { QualityStore } from "~/render/quality";
import type { Audio } from "~/runtime/audio";
import { padBinds } from "~/runtime/bindings";
import { BTN } from "~/runtime/gamepad";
import { ControlsButton } from "./controls";
import {
  createDialogStore,
  DialogShell,
  type DialogStore,
  MenuSection,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";
import { PauseIcon } from "./gameIcons";
import { GraphicsSettings } from "./graphics";
import { AudioSettings } from "./mixer";
import { isTouchPrimary } from "./mobileControls";
import {
  HelpRow,
  inputMode,
  keyGuide,
  padGuide,
  useKeyBinds,
  usePrompt,
} from "./padPrompts";
import { HudSettings, type HudSwitches } from "./settings";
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
  /** True when the run waits on the title screen after a quit. */
  keepsRun: () => boolean;
  /** Save the run so far to a file. Offered while `keepsRun`. */
  onSaveRecording: () => void;
  /** Raise the codex above this menu. */
  onCodex: () => void;
  /** Raise the controls menu above this menu. */
  onControls: () => void;
  audio: Audio;
  /** Graphics tier control, so a stuttering run can be fixed without quitting. */
  quality: QualityStore;
  /** Smoothed frame time from the governor, for the readout. */
  frameMs: () => number;
  hud: HudSwitches;
  /** True while the title screen owns the page. */
  chromeHidden: Signal<boolean>;
}

const Guide = ({ onControls }: { onControls: () => void }) => {
  const mode = useSignal(inputMode);
  const keys = useKeyBinds();
  const pad = useSignal(padBinds);
  // A phone has its controls on the screen.
  if (mode === "keys" && isTouchPrimary()) return null;
  return (
    <MenuSection title={mode === "keys" ? "Controls" : "Controller"}>
      <div className="flex flex-col gap-1.5">
        {(mode === "keys" ? keyGuide(keys) : padGuide(mode, pad)).map((row) => (
          <HelpRow key={row.action} {...row} />
        ))}
      </div>
      <ControlsButton onOpen={onControls} />
    </MenuSection>
  );
};

const MenuButton = ({
  store,
  chromeHidden,
}: {
  store: DialogStore;
  chromeHidden: Signal<boolean>;
}) =>
  useSignal(chromeHidden) ? null : (
    <HudButton
      aria-label="Pause"
      className="hud-menu grid place-items-center"
      // A later Space must fire, not press this again.
      onClick={(e) => {
        e.currentTarget.blur();
        store.open();
      }}
    >
      <PauseIcon className="size-5" />
    </HudButton>
  );

const PauseView = ({
  store,
  onRestart,
  onQuit,
  keepsRun,
  onSaveRecording,
  onCodex,
  audio,
  quality,
  frameMs,
  hud,
  onControls,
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
      ignore={["escape-key"]}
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
        <Button $variant="outline" $size="lg" onClick={leaveTo(onQuit)}>
          {open && keepsRun() ? "Save and quit" : "Quit to title"}
        </Button>
        <Button $variant="outline" $size="lg" onClick={leaveTo(onRestart)}>
          {open && keepsRun() ? "Restart run" : "Restart match"}
        </Button>
      </div>
      <MenuSection title="Sound">
        {/* It reads the levels when it mounts; M can change them in between. */}
        {open && <AudioSettings audio={audio} />}
      </MenuSection>
      <MenuSection title="Graphics">
        <GraphicsSettings quality={quality} frameMs={frameMs} />
      </MenuSection>
      <MenuSection title="Display">
        <HudSettings hud={hud} />
      </MenuSection>
      {open && keepsRun() && (
        <MenuSection title="Bug report">
          <p className="text-xs text-muted-foreground">
            Something wrong? Save this run to a file and send it with your
            report. It holds the run, the shape of your screen and the name of
            your browser.
          </p>
          <Button $variant="outline" onClick={onSaveRecording}>
            Save this run
          </Button>
        </MenuSection>
      )}
      <Guide onControls={onControls} />
    </DialogShell>
  );
};

export const mountPauseMenu = (opts: PauseMenuOpts): PauseMenu => {
  const store = createDialogStore(false);
  mountReactDialog(
    <>
      <MenuButton store={store} chromeHidden={opts.chromeHidden} />
      <PauseView store={store} {...opts} />
    </>,
  );
  return {
    open: () => store.open(),
    close: () => store.close(),
    toggle: () => (store.isOpen() ? store.close() : store.open()),
    isOpen: () => store.isOpen(),
  };
};
