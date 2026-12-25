// The installable half of the production build: manifest, page tags and the
// service worker with its list of files. Runs last, on a finished `dist`.

import { readdir } from "node:fs/promises";
import { SPRITE_URLS } from "~/render/sprites";

const APP = "assets/app";
const MUSIC = "assets/audio/music";
const SFX = "assets/audio/sfx";
const VOICE = "assets/audio/voice";

const icon = (file: string, size: number, purpose = "any") => ({
  src: `${APP}/${file}`,
  sizes: `${size}x${size}`,
  type: "image/png",
  purpose,
});
const shot = (file: string, sizes: string, form: string, label: string) => ({
  src: `${APP}/${file}`,
  sizes,
  type: "image/jpeg",
  form_factor: form,
  label,
});
const shortcut = (name: string, mode: string) => ({
  name,
  url: `./?play=${mode}`,
  icons: [icon("icon-192.png", 192)],
});

export const MANIFEST = {
  id: "./",
  name: "Ganymede",
  short_name: "Ganymede",
  description:
    "Cosmic horror arcade shooter. Fly down into a moon that is alive, asleep and dreaming.",
  start_url: "./",
  scope: "./",
  lang: "en",
  display: "fullscreen",
  display_override: ["fullscreen", "standalone"],
  orientation: "any",
  background_color: "#04070a",
  theme_color: "#050b0f",
  categories: ["games", "entertainment"],
  icons: [
    icon("icon-192.png", 192),
    icon("icon-512.png", 512),
    icon("icon-maskable-512.png", 512, "maskable"),
  ],
  shortcuts: [
    shortcut("Arcade", "arcade"),
    shortcut("Autobattle", "autobattle"),
  ],
  screenshots: [
    shot("shot-wide.jpg", "1280x720", "wide", "A boss changes its form"),
    shot("shot-narrow.jpg", "780x1688", "narrow", "Arcade stage on a phone"),
  ],
};

const TAGS = `<link rel="manifest" href="./manifest.webmanifest" />
    <link rel="apple-touch-icon" href="./${APP}/apple-touch-icon.png" />
  </head>`;

const hashOf = async (out: string, files: string[]): Promise<string> => {
  const h = new Bun.CryptoHasher("sha256");
  for (const f of files) {
    h.update(f);
    h.update(await Bun.file(`${out}/${f}`).bytes()); // throws on a missing file
  }
  return h.digest("hex").slice(0, 12);
};

const list = async (out: string, dir: string) =>
  (await readdir(`${out}/${dir}`)).sort().map((f) => `${dir}/${f}`);

export const buildPwa = async (out: string): Promise<void> => {
  await Bun.write(`${out}/manifest.webmanifest`, JSON.stringify(MANIFEST));
  const html = await Bun.file(`${out}/index.html`).text();
  if (!html.includes("</head>")) throw new Error("index.html has no </head>");
  await Bun.write(`${out}/index.html`, html.replace("</head>", TAGS));

  const root = (await readdir(out, { withFileTypes: true }))
    .filter((f) => f.isFile() && !/\.(map|html)$/.test(f.name))
    .map((f) => f.name)
    .sort();
  const shell = [
    ...root,
    ...new Set(SPRITE_URLS),
    ...(await list(out, SFX)),
    ...(await list(out, VOICE)),
    ...MANIFEST.icons.map((i) => i.src),
  ];
  const music = await list(out, MUSIC);
  const built = await Bun.build({
    entrypoints: ["src/pwa/sw.ts"],
    outdir: out,
    minify: true,
    define: {
      __SHELL__: JSON.stringify(shell),
      __MUSIC__: JSON.stringify(music),
      __SHELL_HASH__: JSON.stringify(
        await hashOf(out, ["index.html", ...shell]),
      ),
      __MUSIC_HASH__: JSON.stringify(await hashOf(out, music)),
    },
  });
  if (!built.success) throw new AggregateError(built.logs, "sw build failed");
};
