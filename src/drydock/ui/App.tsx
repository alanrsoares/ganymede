// The drydock window: a bar above, the viewport and the sidebar side by side,
// and a line of help below. Nothing covers the hull.

import { TooltipProvider } from "@ganymede/ui/components/tooltip";
import type { ReactElement } from "react";
import { view } from "~/drydock/store";
import { NoGpu } from "~/workbench/ui";
import { CommandSheets } from "./commands";
import { useDrydock } from "./hooks";
import { Outliner } from "./Outliner";
import { Properties } from "./Properties";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { Viewport } from "./Viewport";

/** `stage` holds the canvas and the gizmo, which the scene draws. */
export const App = ({ stage }: { stage: HTMLElement }): ReactElement => {
  useDrydock();
  if (view.gpuError)
    return (
      <div className="h-dvh">
        <NoGpu tool="drydock" reason={view.gpuError} />
      </div>
    );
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
      <CommandSheets />
    </TooltipProvider>
  );
};
