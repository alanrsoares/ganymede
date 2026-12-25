// Which sounds of a battle are heard, and as what.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { admit, BATTLE, type BattleSound, heft } from "~/runtime/crowd";
import {
  BURST_EXPLOSION,
  BURST_IMPACT,
  BURST_MUZZLE,
  BURST_RITE,
  BURST_SHIELD,
  BURST_SIGN,
  type Burst,
} from "~/world";

const PILOT = { x: 100, y: 200 };
const burst = (kind: number, more: Partial<Burst> = {}): Burst => ({
  id: 0,
  x: 100,
  y: 60,
  start: 0,
  variant: 0,
  kind,
  ...more,
});
const many = (n: number, kind: number) =>
  Array.from({ length: n }, () => burst(kind));
const quiet = () => 0;
const heard = (fresh: readonly Burst[], playing = quiet) =>
  admit(fresh, PILOT, playing).map((h) => h.sound);
const count = (sounds: readonly BattleSound[], sound: BattleSound) =>
  sounds.filter((s) => s === sound).length;

test("a Break is heard over the bullets it cancels", () => {
  const all = heard([
    ...many(39, BURST_SHIELD),
    burst(BURST_SIGN),
    ...many(5, BURST_EXPLOSION),
  ]);
  expect(all[0]).toBe("sign");
  expect(count(all, "kill")).toBe(BATTLE.kill.most);
  expect(count(all, "ward")).toBe(BATTLE.ward.most);
  // No kind of burst is without a sound, from the first to the last.
  for (let kind = BURST_EXPLOSION; kind <= BURST_RITE; kind++)
    expect(heard([burst(kind)])).toHaveLength(1);
});

test("a flash at the pilot is the pilot's gun, and once a salvo", () => {
  const own = burst(BURST_MUZZLE, { x: 104, y: 192 });
  expect(heard([own, own, own, burst(BURST_MUZZLE)])).toEqual(["gun", "spit"]);
  // An autobattle has no pilot.
  expect(admit([own], undefined, quiet)[0].sound).toBe("spit");
});

test("what already sounds leaves no room, and the largest body goes first", () => {
  const three = (sound: BattleSound) => (sound === "kill" ? 3 : 0);
  const [only, ...rest] = admit(
    [burst(BURST_EXPLOSION, { gore: 4 }), burst(BURST_EXPLOSION, { gore: 20 })],
    PILOT,
    three,
  );
  expect(rest).toEqual([]);
  expect(only).toMatchObject({ burst: { gore: 20 }, among: 3 });
  expect(heft(20).rate).toBeLessThan(heft(4).rate);
  expect(heft(20).gain).toBeGreaterThan(heft(4).gain);
  expect(heard(many(9, BURST_IMPACT))).toHaveLength(BATTLE.impact.most);
});

test("each take is a file", () => {
  for (const { takes } of Object.values(BATTLE))
    for (const take of takes)
      expect(existsSync(`src/assets/audio/sfx/${take}.ogg`)).toBe(true);
});
