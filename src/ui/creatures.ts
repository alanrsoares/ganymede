// What the codex says about the things from the moon. It gives the bosses only
// their fleet callsigns: the fight itself reveals what they are.

import type { HorrorId } from "~/hull/horrors";

export const PREMISE =
  "Ganymede is not a moon. It is a thing asleep, and the light in its core is its dream. Four fleets came to fight over that light. The ones that stayed too long were grown over. Your own hull is already bone.";

export const ELDER_SIGN_NOTE =
  "It keeps them out. Your base stands on one: inside it your shields mend and intruders are pushed away. Break casts one from your ship, and their shots go out.";

export interface Creature {
  readonly name: string;
  readonly note: string;
}

/** Why there are stars and doors inside a moon, and what stands in a fight. */
export const PLACES: readonly Creature[] = [
  { name: "Dead star", note: "It went out in the dream and still pulls." },
  { name: "Pulsar", note: "It turns in its sleep. Keep out of its look." },
  {
    name: "Elder gate",
    note: "Someone built these to keep the way shut, and never left.",
  },
  {
    name: "Base",
    note: "One for each fleet. Yours mends the shield, and gives fuel and mines. You can break the others.",
  },
  {
    name: "Healing wheel",
    note: "It wears a cross. It mends the hull of any ship over it.",
  },
  {
    name: "Middle light",
    note: "Green mends the hull, gold gives fuel, blue mends the shield. Shoot it, and take what falls out: it raises your rank.",
  },
  { name: "Whirl", note: "There are two. Go into one and out of the other." },
];

export const CREATURES: Record<HorrorId, Creature> = {
  mite: { name: "Mite", note: "An eye that grew a tail. It comes in swarms." },
  gaunt: {
    name: "Jawbone",
    note: "A jaw on a spine. It stops, spits three times, then dives.",
  },
  fanshell: {
    name: "Fanshell",
    note: "Five throats in one shell. It lays its breath across the lane.",
  },
  mantle: {
    name: "Mantle",
    note: "Two torn wings. It crosses above you and rains.",
  },
  bloom: {
    name: "Bloom",
    note: "Ten petals round a throat of teeth. It opens in rings.",
  },
  whorl: {
    name: "Whorl",
    note: "It turns the wrong way, and its fire turns with it.",
  },
  cairn: {
    name: "Cairn",
    note: "Four pilots, one skull. They fire in a cross.",
  },
  gullet: {
    name: "Gullet",
    note: "A mouth that learned to fly. Do not let it come close.",
  },
  leech: {
    name: "Leech",
    note: "It swims down the lane, mouth first. Some still fly in formation.",
  },
  seer: {
    name: "Seer",
    note: "A brain under a crown of eyes. It aims where you are.",
  },
  cantor: {
    name: "Cantor",
    note: "It has no eyes and no weapon. It sings until something hears. Kill it before the song ends.",
  },
  shoggoth: {
    name: "Shoggoth",
    note: "It makes eyes when it wants to look, and mouths when it is near.",
  },
  darkyoung: {
    name: "Dark Young",
    note: "It stands like a tree. There are no trees here.",
  },
  byakhee: {
    name: "Byakhee",
    note: "It flies where there is no air. Somebody once rode one.",
  },
  nightgaunt: {
    name: "Night-gaunt",
    note: "It has no face. It serves whoever takes its sign, and never asks why.",
  },
  deepone: {
    name: "Deep One",
    note: "They kept their hands. Nothing else is left of the crew.",
  },
  dagon: {
    name: "Father Dagon",
    note: "The water here is his. He holds it still for the one that sleeps.",
  },
  hound: {
    name: "Hound of Tindalos",
    note: "It comes only out of corners. It has your scent, and you have never met.",
  },
  piper: {
    name: "Piper of Azathoth",
    note: "It plays so that something does not wake. It has no ears.",
  },
  migo: {
    name: "Mi-Go",
    note: "It collects what pilots leave behind: plates, engines, voices.",
  },
  bud: {
    name: "Bud",
    note: "It came off the big one. It carries the small pieces.",
  },
  dancer: {
    name: "Dancer",
    note: "It moves when the note moves.",
  },
  seraph: {
    name: "VALKYRIE-01",
    note: "First ship to reach the ice. It still answers to its callsign.",
  },
  dreamer: {
    name: "HYPERION-02",
    note: "Sent to find the first. Its last report was a lullaby.",
  },
  elder: {
    name: "NEMESIS-03",
    note: "No fleet ever launched a ship with this number.",
  },
  chaos: {
    name: "CONTROL",
    note: "The voice that gave you your orders. Nobody remembers its face.",
  },
};
