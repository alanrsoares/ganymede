// The desktop app: one window around the production build. It is Electron
// because the game needs WebGPU, and the system web views on Linux and older
// macOS do not have it. `scripts/desktop.ts` puts the build in `dist/` here.

import path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, ipcMain, Menu, net, protocol } from "electron";
import { readSaves, writeSaves } from "./saves.mjs";

const ROOT = path.join(import.meta.dirname, "dist");
const HOME = "app://ganymede/";

// A scheme of our own counts as a secure origin, which WebGPU asks for, and
// gives the saves a home that a file:// page would not have.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);

// Chromium still holds WebGPU back on some Linux drivers, the Steam Deck's too.
if (process.platform === "linux") {
  app.commandLine.appendSwitch("enable-unsafe-webgpu");
  app.commandLine.appendSwitch("enable-features", "Vulkan");
}

const serve = async (request) => {
  const { pathname } = new URL(request.url);
  const name = pathname === "/" ? "index.html" : decodeURIComponent(pathname);
  const file = path.join(ROOT, name);
  if (!file.startsWith(ROOT + path.sep))
    return new Response(null, { status: 403 });
  try {
    return await net.fetch(pathToFileURL(file).href);
  } catch {
    return new Response(null, { status: 404 });
  }
};

// The page asks for the full screen itself, so its switch shows the truth. The
// `true` stands in for the click that a browser wants first.
const START_FULL = `
  localStorage.getItem("ganymede.hud.fullscreen") === "hidden" ||
    document.documentElement.requestFullscreen();
  0;
`;

const openWindow = () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 640,
    minHeight: 360,
    backgroundColor: "#04070a",
    show: false,
    webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs") },
  });
  win.once("ready-to-show", () => win.show());
  win.webContents.once("did-finish-load", () =>
    win.webContents.executeJavaScript(START_FULL, true).catch(() => {}),
  );
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(HOME)) e.preventDefault();
  });
  void win.loadURL(HOME);
  return win;
};

const keepSaves = () => {
  const file = path.join(app.getPath("userData"), "saves", "progress.json");
  ipcMain.on("saves:read", (e) => {
    e.returnValue = readSaves(file);
  });
  ipcMain.on("saves:write", (e, kept) => {
    try {
      writeSaves(file, kept);
    } catch (error) {
      console.error("could not write the save file:", error);
    }
    e.returnValue = null; // the page waits for this, also after a failure
  });
};

const start = async () => {
  keepSaves();
  await app.whenReady();
  protocol.handle("app", serve);
  // The stock menu has a reload key, and a reload would end a run.
  Menu.setApplicationMenu(
    process.platform === "darwin"
      ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "windowMenu" }])
      : null,
  );
  const win = openWindow();
  app.on("second-instance", () => win.focus());
  app.on("window-all-closed", () => app.quit());
};

// Two copies would fight over the same saves.
if (app.requestSingleInstanceLock()) void start();
else app.quit();
