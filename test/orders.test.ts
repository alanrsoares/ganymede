import { expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { CRIES } from "~/runtime/audio";
import { readCues } from "~/runtime/rewards";
import { createVoice } from "~/runtime/voice";
import { buildRunConfig } from "~/ui/arcade-lobby";
import { readObjective } from "~/ui/hudState";
import { ORDERS, type OrderId, orderFor } from "~/ui/orders";
import {
  initArcadeWorld,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_TWO,
  STAGES,
  type World,
} from "~/world";

const start = (stage: typeof STAGE_ONE): World =>
  initArcadeWorld(5, buildRunConfig("fighter", "normal", "stage", stage));
const one = start(STAGE_ONE);
const flown = (world: World, cells: number): World => ({
  ...world,
  scrollY: -cells,
});
const boss = (world: World, dying?: number): World => ({
  ...world,
  boss: { dying } as World["boss"],
});

const four = start(STAGE_FOUR);
const orders = STAGE_FOUR.landing?.orders ?? [];

test("each order comes on, and the HUD shows what is said", () => {
  const cells = Array.from({ length: 229 }, (_, i) => i * 10);
  const walks = [
    ...cells.map((c) => flown(one, c)),
    boss(flown(one, 2290), 150),
    ...cells.map((c) => flown(four, c)),
    ...cells.map((c) => ({ ...flown(four, 1958), landed: c })),
  ];
  const seen = new Set<OrderId>();
  for (const world of walks) {
    const order = orderFor(world);
    if (!order?.id) continue;
    seen.add(order.id);
    if (!world.boss) expect(readObjective(world)?.note).toBe(order.text);
  }
  expect([...seen].sort()).toEqual((Object.keys(ORDERS) as OrderId[]).sort());
});

test("CONTROL says where to stand as the columns fill, and lies once", () => {
  const said = orders.map(({ at, side }) => {
    const { text = "" } = orderFor({ ...four, landed: at }) ?? {};
    const to = text.match(/left|right/i)?.[0].toLowerCase();
    return to ? (to === side ? "lie" : "truth") : "silence";
  });
  expect(said.join(" ")).toBe("truth truth truth lie silence silence");
});

test("CONTROL is silent while a boss fights, and on a stage nobody recorded", () => {
  expect(orderFor(boss(flown(one, 2200)))).toBeNull();
  expect(orderFor(start(STAGE_TWO))).toEqual({ text: STAGE_TWO.radio ?? "" });
});

test("the last order waits for the burst, and stays over a cleared stage", () => {
  const end = flown(one, 2290);
  const over = (winner: string): World => ({
    ...end,
    winner,
    run: end.run && { ...end.run, over: true },
  });
  expect(orderFor(boss(end, 100))).toBeNull();
  expect(orderFor(boss(end, 150))?.id).toBe("approach-clear");
  expect(orderFor(over("cyan"))?.id).toBe("approach-clear");
  expect(readObjective(over("cyan"))?.note).toBe(ORDERS["approach-clear"].text);
  expect(orderFor(over("orange"))).toBeNull();
  expect(readObjective(over("orange"))).toBeNull();
});

test("the files, the orders and the bosses agree", () => {
  const files = (dir: string) =>
    readdirSync(`src/assets/audio/${dir}`).filter((f) => f.endsWith(".ogg"));
  expect(files("voice").sort()).toEqual(
    Object.keys(ORDERS)
      .map((id) => `${id}.ogg`)
      .sort(),
  );
  for (const id of CRIES) expect(files("sfx")).toContain(`cry-${id}.ogg`);
  expect(STAGES.map((s) => String(s.boss?.skin))).toEqual([...CRIES]);
});

test("a boss cries as it comes, as it changes and as it dies", () => {
  const cries = (a: World, b: World) =>
    readCues(a, { ...b, age: a.age + 1 }, 0).flatMap((c) =>
      c.kind === "boss" ? [c.when] : [],
    );
  const ship = one.ships.items[0];
  const fight: World = { ...one, boss: { shipId: ship.id } as World["boss"] };
  const moult: World = {
    ...fight,
    ships: { ...one.ships, items: [{ ...ship, moult: 1 }] },
  };
  expect(cries(one, fight)).toEqual(["arrive"]);
  expect(cries(fight, fight)).toEqual([]);
  expect(cries(fight, moult)).toEqual(["change"]);
  expect(cries(moult, moult)).toEqual([]);
  expect(cries(fight, boss(one, 0))).toEqual(["death"]);
  expect(cries(boss(one, 0), boss(one, 1))).toEqual([]);
});

test("a line is spoken once, never over another, and the music gives way", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("x")) as unknown as typeof fetch;
  const starts: number[] = [];
  const ducks: number[] = [];
  const ctx = {
    currentTime: 0,
    decodeAudioData: async () => ({ duration: 2 }),
    createBufferSource: () => ({
      connect: () => {},
      start: (at: number) => starts.push(at),
    }),
  };
  const duck = { gain: { setTargetAtTime: (v: number) => ducks.push(v) } };
  try {
    const voice = createVoice(ctx as unknown as AudioContext, {} as GainNode, [
      { node: duck as unknown as GainNode, share: 0.45 },
    ]);
    const say = (at: number, id?: OrderId) => {
      ctx.currentTime = at;
      voice.hear(id ? { id, text: "" } : null);
    };
    say(0, "approach-open"); // still loading
    await Bun.sleep(1);
    say(1, "approach-open");
    say(1.1, "approach-open");
    say(2, "approach-bones"); // the first still speaks
    say(3.1, "approach-bones");
    say(9, "approach-open"); // a retry
    say(9);
  } finally {
    globalThis.fetch = realFetch;
  }
  expect(starts).toEqual([1, 3.1]);
  expect(ducks).toEqual([0.45, 1, 0.45, 1]);
});
