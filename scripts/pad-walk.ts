// Walk the game with a controller that is not there, and print which control
// has the focus after each step. Keys and the mouse can walk it too.
//
//   bun run pad D D A          # down, down, A from the title screen
//   bun run pad A wait:300 A   # a menu ignores the pad while it comes up
//   bun run pad A stick:0,-1 wait:2000 START
//   bun run pad A --size=360x640   # a menu at the size of a phone
//   bun run pad key:Enter 'click:Start run'
//   bun run pad --from=1:clear+285 A wait:3000 START   # A resumes this moment, START skips the passage
//   bun run pad --from=1:clear+285 --marks=bones A     # with marks of the pilot
//
// Buttons: A B X Y LB RB LT RT SELECT START LS RS U D L R. The last view goes
// to dist/pad.png. Needs a GPU and belt-webdriver, as scripts/look.ts does.

import { stageWindow } from "~/render/view";
import { call, openPage, type Page, serve } from "./lib/browser";
import { flyTo, having, packed } from "./lib/moment";

const BUTTONS = "A B X Y LB RB LT RT SELECT START LS RS U D L R".split(" ");
const args = process.argv.slice(2);
const steps = args.filter((a) => !a.startsWith("--"));
const size = args.find((a) => a.startsWith("--size="))?.slice(7) ?? "1280x800";
const [width, height] = size.split("x").map(Number);
const from = args.find((a) => a.startsWith("--from="))?.slice(7);
const marks = args
  .find((a) => a.startsWith("--marks="))
  ?.slice(8)
  .split(",");

/** Stands in for the browser's own list of controllers. */
const plugIn = () => {
  const pad = {
    id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)",
    index: 0,
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({
      pressed: false,
      value: 0,
      touched: false,
    })),
    vibrationActuator: { playEffect: async () => "complete" },
  };
  Object.assign(window, { pretendPad: pad });
  navigator.getGamepads = () => [pad] as unknown as (Gamepad | null)[];
};

type Pretend = {
  pretendPad: {
    axes: number[];
    buttons: { pressed: boolean; value: number }[];
  };
};

const hold = (page: Page, index: number, pressed: boolean) =>
  page.evaluate(
    ({ index, pressed }) => {
      const { buttons } = (window as unknown as Pretend).pretendPad;
      Object.assign(buttons[index], { pressed, value: Number(pressed) });
    },
    { index, pressed },
  );

const take = async (page: Page, step: string) => {
  const [kind, value = ""] = step.split(":");
  if (kind === "wait") return Bun.sleep(Number(value));
  if (kind === "stick")
    return page.evaluate((axes) => {
      Object.assign((window as unknown as Pretend).pretendPad.axes, axes);
    }, value.split(",").map(Number));
  if (kind === "key") return page.step("press", value);
  if (kind === "click") return page.step("click", `role=button:${value}`);
  const index = BUTTONS.indexOf(step);
  if (index < 0) throw new Error(`no button ${step}`);
  await hold(page, index, true);
  await Bun.sleep(60);
  await hold(page, index, false);
};

const focus = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    const box = at?.closest("[data-slot=slider], [data-slot=switch-label]");
    const text = at?.getAttribute("aria-label") || (box ?? at)?.textContent;
    const inside = [
      ...document.querySelectorAll("[role$=dialog][data-open]"),
    ].at(-1);
    const title = inside?.getAttribute("aria-labelledby");
    const where = title && document.getElementById(title)?.textContent;
    const on = !at || at === document.body ? "nothing" : text?.slice(0, 40);
    // The mouse of whoever sits at the machine can take the prompts back.
    const lost = document.body.dataset.input === "pad" ? "" : " (keys)";
    return `${where || "page"} > ${on}${lost}`;
  });

using server = await serve();
const run = from && flyTo(from, stageWindow(width, height));
const kept = run && packed({ ...run, memory: having(marks ?? [], run.world) });
const keep = ([key, text]: readonly string[]) =>
  localStorage.setItem(key, text);
await using page = await openPage(
  { width, height },
  [call(plugIn), ...(kept ? [call(keep, kept)] : [])].join(";"),
);
await page.step("goto", server.url);
await Bun.sleep(2600); // the title screen's intro
console.log(`${"start".padEnd(12)} ${await focus(page)}`);
for (const step of steps) {
  await take(page, step);
  await Bun.sleep(400); // a dialog opens or closes
  console.log(`${step.padEnd(12)} ${await focus(page)}`);
}
// A page with no window has no `:focus`, so the picture draws the ring itself.
await page.evaluate(() => {
  const at = document.activeElement;
  if (at instanceof HTMLElement && at !== document.body)
    at.style.outline = "3px solid #fff";
});
await page.screenshot("dist/pad.png");
