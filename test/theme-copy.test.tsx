import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type Kv, kv } from "~/drydock/env";
import { buildRunConfig, Pilots, stageBlurb } from "~/ui/arcade-lobby";
import { createCoach } from "~/ui/coach";
import { Growing } from "~/ui/codex";
import { CREATURES } from "~/ui/creatures";
import { FEATS, featName } from "~/ui/feats";
import { keptPlan } from "~/ui/flightPlan";
import { readObjective } from "~/ui/hudState";
import { shown } from "~/ui/lines";
import {
  createMetLog,
  metControl,
  metCreature,
  metPaths,
  stageReached,
} from "~/ui/progress";
import { CardBody } from "~/ui/shipCard";
import {
  CORE_KIND,
  initArcadeWorld,
  initWorld,
  PATHS,
  pathsOf,
  STAGE_THREE,
  STAGES,
  type World,
} from "~/world";
import { DEFAULT_CONFIG } from "~/world/tuning";

const memory = (entries: Record<string, unknown> = {}): Kv => {
  const map = new Map(
    Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
};

const feats = (...ids: string[]) => memory({ "ganymede.feats.v1": ids });

const run = (wave: number) =>
  memory({
    "ganymede.arcade.scores.v1": {
      "stage-normal": [
        { score: 1, wave, kills: 0, archetype: "fighter", at: 0 },
      ],
    },
  });

describe("story gates", () => {
  test("a new pilot has reached the first stage and not met CONTROL", () => {
    expect(stageReached(memory())).toBe(1);
    expect(metControl(memory())).toBe(false);
    expect(metCreature("chaos", memory())).toBe(false);
    expect(metCreature("chaos", feats("radio-silence"))).toBe(true);
    expect(metCreature("byakhee", memory())).toBe(true);
  });

  test("feats and finished runs both open later stages", () => {
    expect(stageReached(feats("lullaby"))).toBe(3);
    expect(stageReached(run(3))).toBe(3);
    // Clearing the third lock is not yet meeting what is behind it.
    expect(metControl(feats("last-lock"))).toBe(false);
    expect(metControl(run(STAGES.length))).toBe(true);
    expect(metControl(feats("radio-silence"))).toBe(true);
  });

  test("the lobby and the codex hold their spoilers back", () => {
    const boss = STAGE_THREE.boss?.name ?? "";
    const blurb = (flown: number) => stageBlurb(STAGE_THREE, flown, run(flown));
    expect(blurb(2)).toBe("The light is close now. It moves when you do.");
    expect(blurb(3)).toBe(STAGE_THREE.subtitle ?? "");
    expect(blurb(4)).toBe(`${STAGE_THREE.subtitle} · ${boss}`);
    for (const stage of STAGES)
      expect(stageBlurb(stage, 1, memory())).not.toContain(stage.boss?.name);
    const lock = FEATS.find((f) => f.id === "last-lock");
    if (!lock) throw new Error("no last-lock feat");
    expect(featName(lock, false)).toBe("No record");
    expect(featName(lock, true)).toBe(lock.name);
  });

  test("no menu shows the last bodies of a hull before the third stage", () => {
    expect(metPaths(feats("callsign"))).toBe(false);
    expect(metPaths(run(2))).toBe(false);
    expect(metPaths(feats("lullaby"))).toBe(true);
    expect(metPaths(run(3))).toBe(true);
    // Five better runs can keep it off the board.
    const fell = (stage: string) =>
      memory({ "ganymede.last-flight.v1": { hull: "scout", stage } });
    expect(metPaths(fell(STAGES[1].name))).toBe(false);
    expect(metPaths(fell(STAGE_THREE.name))).toBe(true);

    const menus = () => {
      const lobby = <Pilots plan={keptPlan(memory())} change={() => {}} />;
      return [lobby, <Growing key="codex" a="fighter" />].map((menu) => {
        const html = renderToStaticMarkup(menu);
        return pathsOf("fighter").filter((id) =>
          html.includes(PATHS[id].label),
        );
      });
    };
    const kept = kv.getItem("ganymede.feats.v1") ?? "[]";
    kv.setItem("ganymede.feats.v1", '["callsign"]');
    expect(menus()).toEqual([[], []]);
    kv.setItem("ganymede.feats.v1", '["lullaby"]');
    expect(menus()).toEqual([
      ["cage", "storm"],
      ["cage", "storm"],
    ]);
    kv.setItem("ganymede.feats.v1", kept);
  });
});

test("a mini-boss has no record before it comes", () => {
  const storage = memory();
  const mini = STAGES[1].flips?.[0].mini;
  const watch = createMetLog(storage);
  watch({} as World);
  expect(metCreature("dagon", storage)).toBe(false);
  expect(metCreature("deepone", storage)).toBe(false);
  watch({ boss: { mini } } as unknown as World);
  expect(metCreature("dagon", storage)).toBe(true);
  expect(metCreature("deepone", storage)).toBe(true); // they come with him
  expect(metCreature("hound", storage)).toBe(false);
});

test("the first pilot has no record before the first boss comes", () => {
  const storage = memory();
  const watch = createMetLog(storage);
  const config = { run: { stage: STAGES[0] } };
  watch({ config } as unknown as World);
  expect(metCreature("seraph", storage)).toBe(false);
  watch({ config, boss: {} } as unknown as World);
  expect(metCreature("seraph", storage)).toBe(true);
});

test("the lobby asks who goes down, and says where the last one fell", () => {
  const words = () => {
    const lobby = <Pilots plan={keptPlan(memory())} change={() => {}} />;
    return renderToStaticMarkup(lobby).replace(/<[^>]+>/g, "|");
  };
  const kept = kv.getItem("ganymede.last-flight.v1") ?? "null";
  kv.setItem("ganymede.last-flight.v1", "null");
  for (const [who, said] of [
    ["scout", "Afraid. Goes anyway."],
    ["fighter", "Has done this before."],
    ["heavy", "Wants to bring somebody home."],
    ["interceptor", "Counts everything."],
  ])
    expect(words().replace(/\|+/g, "|")).toContain(`|${who}|${said}|`);
  expect(words()).not.toContain("The last one fell");
  const fell = { hull: "heavy", stage: STAGE_THREE.name, won: false };
  kv.setItem("ganymede.last-flight.v1", JSON.stringify(fell));
  expect(words()).toMatch(
    /bring somebody home\.\|+The last one fell in Ganymede Core\./,
  );
  expect(words().match(/The last one fell/g)).toHaveLength(1);
  kv.setItem("ganymede.last-flight.v1", kept);
});

test("a ship with a skin reads as its creature, with no fleet class", () => {
  const world = initArcadeWorld(7, buildRunConfig("fighter", "normal"));
  const [ship] = world.ships.items;
  if (!ship) throw new Error("no ship");
  const card = renderToStaticMarkup(
    <CardBody ship={{ ...ship, skin: "bloom" }} />,
  );
  expect(card).toContain(CREATURES.bloom.name);
  expect(card).not.toContain(ship.archetype);
  expect(card).not.toContain("Rank");
});

test("stage hints follow the basics, only on a stage", () => {
  const coach = createCoach(memory({}));
  const seen = new Set<string>();
  const done = createCoach({
    ...memory(),
    getItem: (k) => (k === "ganymede.coach.v1" ? "done" : null),
  });
  const world = initArcadeWorld(7, buildRunConfig("fighter", "normal"));
  const stage: World = {
    ...world,
    config: { ...world.config, format: "scroll" },
    controlKeys: { ...world.controlKeys, focus: true },
  };
  for (let i = 0; i < 2000; i += 1) seen.add(done(stage, "keys"));
  expect([...seen].join()).toContain("fire tight");
  expect([...seen].join()).toContain("puts out every shot");
  // The basics still come first for a new pilot.
  expect(coach(stage, "keys")).not.toContain("fire tight");
});

test("the hint on cores comes with the first core, whatever waits", () => {
  const coach = createCoach(memory({}));
  const world = initArcadeWorld(7, buildRunConfig("fighter", "normal"));
  const core = { kind: CORE_KIND, x: 0, y: 0 };
  const near = { ...world, stageDrops: [{ ...core, ids: [900] }] };
  const owed = { ...world, stageDrops: [{ ...core, ids: [] }] };
  expect(coach(owed, "keys")).toContain("Steer");
  expect(coach(near, "keys")).toContain("green light");
  // It stays until it can be read, and then it is gone for good.
  for (let i = 0; i < 300; i += 1) coach(world, "keys");
  expect(coach(world, "keys")).toContain("green light");
  for (let i = 0; i < 200; i += 1) coach(world, "keys");
  expect(coach(near, "keys")).toContain("Steer");
});

test("a stage opens on the radio order, then drops it", () => {
  const [stage] = STAGES;
  const world = initArcadeWorld(
    7,
    buildRunConfig("fighter", "normal", "stage", stage),
  );
  expect(readObjective({ ...world, scrollY: 0 })?.note).toBe(
    shown("approach-open"),
  );
  expect(readObjective({ ...world, scrollY: -500 })?.note).not.toContain(
    "CONTROL",
  );
});

test("the battle sliders learn each new match", () => {
  const config = { ...DEFAULT_CONFIG, tempo: 72, reinforceRate: 8 };
  const first = readObjective(initWorld(7, config))?.knobs;
  expect(first).toMatchObject({ tempo: 72, reinforce: 8 });
  const again = readObjective(initWorld(7, { ...config }))?.knobs;
  expect(again?.match).not.toBe(first?.match);
});
