// The drydock window: a bar above, the viewport and the sidebar side by side,
// and a line of help below. Nothing covers the hull.

import { TooltipProvider } from "@ganymede/ui/components/tooltip";
import type { ReactElement } from "react";
import { view } from "~/drydock/store";
import { CommandPalette } from "./commands";
import { useDrydock } from "./hooks";
import { Outliner } from "./Outliner";
import { Properties } from "./Properties";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { Viewport } from "./Viewport";

const NoGpu = ({ reason }: { reason: string }): ReactElement => (
  <div className="grid h-dvh place-content-center gap-2 p-8 text-center text-sm">
    <h1 className="text-base font-semibold">The drydock needs WebGPU</h1>
    <p className="text-muted-foreground">
      Open it in a current Chrome, Edge or Safari. The browser said: {reason}
    </p>
  </div>
);

/** `stage` holds the canvas and the gizmo, which the scene draws. */
export const App = ({ stage }: { stage: HTMLElement }): ReactElement => {
  useDrydock();
  if (view.gpuError) return <NoGpu reason={view.gpuError} />;
  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh flex-col bg-background text-foreground">
        <TopBar />
        <div className="flex min-h-0 flex-1 gap-1 px-1">
          <Viewport stage={stage} />
          {view.sidebar && (
            <aside className="flex w-80 shrink-0 flex-col gap-1">
              <Outliner />
              <Properties />
            </aside>
          )}
        </div>
        <StatusBar />
      </div>
      <CommandPalette />
    </TooltipProvider>
  );
};
