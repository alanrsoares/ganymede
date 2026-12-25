// The page's half of the installed app: register the worker, and tell the title
// screen what it can offer (install, or a waiting update).

import { signal } from "~/ui/signal";

export type AppOffer = "none" | "install" | "ios" | "update" | "pad";

/** What the title screen should offer now. */
export const appOffer = signal<AppOffer>("none");

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

const HOUR = 3_600_000;
let installPrompt: InstallPrompt | null = null;
let waiting: ServiceWorker | null = null;

/** The desktop app (desktop/main.mjs) serves the game from its own scheme. */
export const isDesktop = (): boolean => location.protocol === "app:";

export const isInstalled = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  // A browser tab in fullscreen also matches, but has a fullscreen element.
  (!document.fullscreenElement &&
    matchMedia("(display-mode: standalone), (display-mode: fullscreen)")
      .matches);

// iOS has no install prompt; only its share menu can add the app.
const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** macOS sends a controller only to the app in front. An installed web app is
 * not the browser that reads the pad, and Chromium asked for that input only
 * from version 153. Before that no pad can reach the game. */
export const padIsDeaf = (userAgent: string): boolean => {
  const version = /Macintosh.*Chrome\/(\d+)/.exec(userAgent)?.[1];
  return version !== undefined && Number(version) < 153;
};

const refresh = () => {
  if (waiting) appOffer.val = "update";
  else if (isInstalled())
    appOffer.val = padIsDeaf(navigator.userAgent) ? "pad" : "none";
  else if (installPrompt) appOffer.val = "install";
  else appOffer.val = isIos() ? "ios" : "none";
};

/** Run the offer on screen. Call it from a click. */
export const acceptOffer = async (): Promise<void> => {
  if (waiting) {
    // Reload only when we asked: the first install also changes the controller.
    navigator.serviceWorker.addEventListener("controllerchange", () =>
      location.reload(),
    );
    waiting.postMessage("update");
    return;
  }
  const p = installPrompt;
  installPrompt = null; // the browser lets each prompt open once
  await p?.prompt();
  refresh();
};

// Installed means "I want this offline": keep the storage, save the music.
const settleIn = async () => {
  void navigator.storage?.persist?.();
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  if (connection?.saveData) return;
  const reg = await navigator.serviceWorker.ready;
  reg.active?.postMessage("warm-music");
};

const watchUpdates = (reg: ServiceWorkerRegistration) => {
  const found = (w: ServiceWorker | null) => {
    // With no controller this is the first install, not an update.
    if (!w || !navigator.serviceWorker.controller) return;
    waiting = w;
    refresh();
  };
  found(reg.waiting);
  reg.addEventListener("updatefound", () => {
    const w = reg.installing;
    w?.addEventListener("statechange", () => {
      if (w.state === "installed") found(w);
    });
  });
  // An installed app can stay open for days, so look again on return.
  let checked = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || Date.now() - checked < HOUR) return;
    checked = Date.now();
    reg.update().catch(() => {});
  });
};

/** Call once at start-up. Only a production build ships a worker. */
export const startApp = (production: boolean): void => {
  if (!production || isDesktop() || !("serviceWorker" in navigator)) return;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    installPrompt = e as InstallPrompt;
    refresh();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    refresh();
    void settleIn();
  });
  navigator.serviceWorker
    .register("sw.js")
    .then(watchUpdates)
    .catch(() => {}); // the game still runs online
  if (isInstalled()) void settleIn();
  refresh();
};

/** The mode an app shortcut asked for. Clears it, so a reload is a plain one. */
export const takeShortcut = (): "arcade" | "autobattle" | null => {
  const mode = new URLSearchParams(location.search).get("play");
  if (mode !== "arcade" && mode !== "autobattle") return null;
  history.replaceState(null, "", location.pathname);
  return mode;
};
