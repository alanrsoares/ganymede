// Drydock entry: mount the React window, wire the keyboard and the pointer,
// boot the WebGPU scene. GPU failure surfaces through the store so the UI
// can swap to an error screen.

import { createRoot } from "react-dom/client";
import { App } from "~/drydock/ui/App";
import { listen } from "~/workbench/commands";
import { startAgentBridge } from "./agent-bridge";
import { COMMANDS } from "./commands";
import { createGizmo } from "./gizmo";
import { transformKey } from "./modal";
import { startScene } from "./scene";
import { installUnloadGuard, setGpuError } from "./store";
import { wireViewport } from "./viewport";

const stage = document.getElementById("stage") as HTMLElement;
const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;
const uiRoot = document.getElementById("ui-root") as HTMLElement;

wireViewport(stage);
// A running transform gets every key first.
listen(() => COMMANDS, transformKey);
installUnloadGuard();
const drawGizmo = createGizmo(stage);
createRoot(uiRoot).render(<App stage={stage} />);
startScene(canvas, drawGizmo).catch((err) => {
  setGpuError(err instanceof Error ? err.message : String(err));
});
startAgentBridge(canvas);
