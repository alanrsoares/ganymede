// The page's half of the installed app: register the worker, change to a new
// version when that costs nothing, and tell the title screen what it can offer.

import { fitsRun } from "~/runtime/savedRun";
import { signal } from "~/ui/signal";

export type AppOffer =
  | "none"
  | "install"
  | "ios"
  | "update"
  | "updating"
  | "pad";

/** What the title screen should offer now. */
export const appOffer = signal<AppOffer>("none");

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/** The host can serve an old worker for this long, so do not ask sooner. */
const CHECK_MS = 600_000;
const ANSWER_MS = 1500;
let installPrompt: InstallPrompt | null = null;
/** The sim of a saved version that is not in play yet. */
let nextSim: string | null = null;
let registration: ServiceWorkerRegistration | null = null;
let checkedAt = 0;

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
  if (nextSim !== null) appOffer.val = "update";
  else if (isInstalled())
    appOffer.val = padIsDeaf(navigator.userAgent) ? "pad" : "none";
  else if (installPrompt) appOffer.val = "install";
  else appOffer.val = isIos() ? "ios" : "none";
};

/** Ask the worker which sim is next, or tell it to take that version. Null if
 * there is none, or if it does not answer in time. */
const ask = (question: "next" | "take"): Promise<string | null> =>
  new Promise((done) => {
    const { controller } = navigator.serviceWorker;
    if (!controller) return done(null);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => done(e.data);
    setTimeout(() => done(null), ANSWER_MS);
    controller.postMessage(question, [port2]);
  });

const lookForNext = async (): Promise<void> => {
  nextSim = await ask("next");
  if (appOffer.val !== "updating") refresh();
};

/** True if the offered version can not open the run that is kept. */
export const updateEndsRun = (): boolean =>
  nextSim !== null && !fitsRun(nextSim);

/** Run the offer on screen. Call it from a click. */
export const acceptOffer = async (): Promise<void> => {
  if (nextSim !== null) {
    appOffer.val = "updating";
    await ask("take");
    location.reload();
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

/** Look for a new version. It downloads beside the one in play. */
export const checkForUpdate = (): void => {
  if (!registration || Date.now() - checkedAt < CHECK_MS) return;
  checkedAt = Date.now();
  registration.update().catch(() => {});
};

const watchUpdates = (reg: ServiceWorkerRegistration) => {
  registration = reg;
  checkedAt = Date.now(); // to register is to check
  reg.addEventListener("updatefound", () => {
    const worker = reg.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "activated") void lookForNext();
    });
  });
  // An installed app can stay open for days, so look again on return.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkForUpdate();
  });
};

/** Call once, first of all. Only a production build ships a worker. True if the
 * page is about to load again, as a new version. */
export const startApp = async (production: boolean): Promise<boolean> => {
  if (!production || isDesktop() || !("serviceWorker" in navigator))
    return false;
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
  await lookForNext();
  if (nextSim !== null && !updateEndsRun() && (await ask("take")) !== null) {
    location.reload();
    return true;
  }
  if (isInstalled()) void settleIn();
  return false;
};

/** The mode an app shortcut asked for. Clears it, so a reload is a plain one. */
export const takeShortcut = (): "arcade" | "autobattle" | null => {
  const mode = new URLSearchParams(location.search).get("play");
  if (mode !== "arcade" && mode !== "autobattle") return null;
  history.replaceState(null, "", location.pathname);
  return mode;
};
