// The desktop app (desktop/main.mjs).
//
//   bun run desktop         build the game and open it in the app
//   bun run desktop:pack    build a stand-alone app for this computer
//   bun run desktop:pack --platform=win32 --arch=x64    … or for another one

import { $ } from "bun";

const APP = "desktop";
const OUT = "dist/desktop";
/** macOS knows the app by this, so it must not change after a release. */
const BUNDLE_ID = "io.github.alanrsoares.ganymede";

/** An .icns file: a header, then PNG pictures by size. "ic09" is 512 px. */
const icns = (png: Uint8Array): Uint8Array => {
  const out = new Uint8Array(16 + png.length);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode("icns"), 0);
  view.setUint32(4, out.length);
  out.set(new TextEncoder().encode("ic09"), 8);
  view.setUint32(12, 8 + png.length);
  out.set(png, 16);
  return out;
};

/** An .ico file with one PNG picture in it. */
const ico = (png: Uint8Array, size: number): Uint8Array => {
  const HEAD = 22;
  const out = new Uint8Array(HEAD + png.length);
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true); // an icon, not a cursor
  view.setUint16(4, 1, true); // one picture
  out.set([size, size], 6);
  view.setUint16(10, 1, true); // colour planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, png.length, true);
  view.setUint32(18, HEAD, true);
  out.set(png, HEAD);
  return out;
};

/** The packager breaks the seal of Electron, and macOS calls a downloaded app
 * with a broken one damaged. This seal names nobody: macOS still warns. */
const sign = async () => {
  for (const name of new Bun.Glob("Ganymede-darwin-*/Ganymede.app").scanSync({
    cwd: OUT,
    onlyFiles: false,
  })) {
    await $`codesign --force --deep --sign - ${OUT}/${name}`;
    await $`codesign --verify --deep --strict ${OUT}/${name}`;
  }
};

const pack = async (args: string[]) => {
  const art = (px: number) => Bun.file(`src/assets/app/icon-${px}.png`).bytes();
  await Bun.write(`${APP}/dist/icon.icns`, icns(await art(512)));
  await Bun.write(`${APP}/dist/icon.ico`, ico(await art(192), 192));
  await $`bun x electron-packager . Ganymede --out=../${OUT} --overwrite --asar --icon=dist/icon --app-bundle-id=${BUNDLE_ID} ${args}`.cwd(
    APP,
  );
  if (process.platform === "darwin") await sign();
};

const [mode, ...args] = Bun.argv.slice(2);
await $`bun run build`;
await $`rm -rf ${APP}/dist`;
await $`cp -R dist ${APP}/dist`;
// The page never loads these in the app.
await $`rm -rf ${APP}/dist/tools ${APP}/dist/gallery.html`;
await $`rm -f ${APP}/dist/sw.js ${{ raw: `${APP}/dist/*.map` }}`;
await $`bun install`.cwd(APP);
if (mode === "pack") await pack(args);
else await $`bun x electron .`.cwd(APP);
