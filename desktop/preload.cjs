// Runs before the game's own scripts. Puts the saved progress in the page's
// storage, then sends each change back to main.mjs, which owns the file.

const { ipcRenderer } = require("electron");

/** Progress only: graphics, sound and keys belong to one computer. */
const PROGRESS = /^ganymede\.(arcade\.scores|feats|run|coach)\b/;
const EVERY = 5000; // ms; a crash loses at most this much

const progress = () =>
  Object.fromEntries(
    Object.keys(localStorage)
      .filter((key) => PROGRESS.test(key))
      .sort()
      .map((key) => [key, localStorage.getItem(key)]),
  );

const kept = ipcRenderer.sendSync("saves:read");
if (kept) {
  for (const key of Object.keys(progress())) localStorage.removeItem(key);
  for (const [key, value] of Object.entries(kept)) {
    if (PROGRESS.test(key)) localStorage.setItem(key, value);
  }
}

let sent = JSON.stringify(kept);
const send = () => {
  const now = progress();
  const text = JSON.stringify(now);
  if (text === sent) return;
  sent = text;
  // Waits for the answer: the last call comes as the window closes.
  ipcRenderer.sendSync("saves:write", now);
};
setInterval(send, EVERY);
// The game saves the run on this event too, on the document. The window hears
// it after that, so the run is already in the storage.
window.addEventListener("visibilitychange", send);
