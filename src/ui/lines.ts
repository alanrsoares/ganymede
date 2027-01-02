// Who says what in the game, and when (docs/stages.md). The HUD shows the line
// and the audio plays its clip, both from here, so nothing is ever said without
// its text.
//
// `bun run gen-voice` records the lines. They live outside src/world, since a
// change there would make every saved run unreadable.
import type { Deed, Memory, Need } from "~/runtime/marks";
import { STAGE_ZERO } from "~/story/zero";
import {
  type Archetype,
  bossForm,
  type RunConfig,
  STAGE_FOUR,
  STAGE_ONE,
  STAGE_THREE,
  STAGE_TWO,
  type StageScript,
  type World,
} from "~/world";
import { TIDE_GENS } from "~/world/mini-boss";
import { SCROLL_RATE } from "~/world/scroll";
import { MOULT_GENS } from "~/world/tuning";

/** `inside` is CONTROL once the radio is known to be dead: a voice in the head,
 * as those of the locks are. `three` is on the recorder of the trial card
 * (trialCard.tsx), in the voice of the pilot who plays it. Only chapter 0 has
 * the last four: `home` and its radio as it dies, the first pilot, and CONTROL
 * before it learned to wear static. */
export type Speaker =
  | "control"
  | "pilot"
  | "seraph"
  | "dreamer"
  | "elder"
  | "dagon"
  | "inside"
  | "three"
  | "home"
  | "fading"
  | "valkyrie"
  | "clear";

type When =
  /** Cells of stage flown. */
  | { readonly at: number }
  /** Gens since the window began to stop for the orders. */
  | { readonly landed: number }
  /** The form that the boss comes in, or changes to. */
  | { readonly form: number }
  /** The form that a mini-boss comes up in, or changes to. */
  | { readonly mini: number }
  /** Gens since the boss took its killing blow. */
  | { readonly dying: number }
  /** From when to when it is up, in gens since a voice began to answer this. */
  | { readonly reply: Deed; readonly from: number; readonly to: number }
  /** Over the held scene, after the last stage (`endingOf`). */
  | "ending"
  /** Over the cleared stage of a chapter: its pilot stays there (`lastOf`). */
  | "last"
  /** In the light of the door of chapter 0 (`DOOR_WORDS`). */
  | "door"
  /** Only when a press asks for it (trialCard.tsx). */
  | "asked";

export interface Line {
  readonly stage: StageScript;
  readonly by: Speaker;
  readonly when: When;
  readonly text: string;
  /** What the run must remember for it (src/runtime/marks.ts). */
  readonly needs: readonly Need[];
  /** The one pilot who says it. The others are silent then. */
  readonly hull?: Archetype;
  /** Whose voice it is, if not that of the pilot who hears it. */
  readonly voice?: Archetype;
  /** The clip of the line that it says again at another place, in the story. */
  readonly clip?: string;
  /** The cell at which the story says it, if not that of the stage mode. A
   * chapter has a shorter cruise, and its pilots say some memos later. */
  readonly inStory?: number;
}

const line = (
  stage: StageScript,
  by: Speaker,
  when: When,
  text: string,
  ...needs: Need[]
): Line => ({ stage, by, when, text, needs });

/** A memo of one pilot alone. The Door is behind the ship then, and its light is
 * out. The next base comes in with its guns still far away. */
const alone = (hull: Archetype, text: string, at = 1730): Line => ({
  ...line(STAGE_TWO, "pilot", { at }, text),
  hull,
});

/** A line of the pilot of a chapter (src/story/relay.ts). */
const told = (
  hull: Archetype,
  stage: StageScript,
  when: When,
  text: string,
): Line => ({ ...line(stage, "pilot", when, text, "story"), hull });

/** Each line of a stage comes after those above it. Those of stage 1 are clear
 * of the notes on its gates and its bases. A line that needs something stands
 * after the one that it takes the place of. What a line recalls of an earlier
 * one is bound in src/story/plot.ts: `bun run plot` prints the whole script. */
export const LINES = {
  "zero-hear": line(
    STAGE_ZERO,
    "home",
    { at: 45 },
    "Valkyrie one, we hear you. What do you see?",
  ),
  "zero-ice": line(
    STAGE_ZERO,
    "valkyrie",
    { at: 150 },
    "Ice. Clean ice. And a light under it.",
  ),
  "zero-first": line(
    STAGE_ZERO,
    "home",
    { at: 290 },
    "You are the first. Take your time.",
  ),
  "zero-warm": line(
    STAGE_ZERO,
    "valkyrie",
    { at: 430 },
    "It is warm. It should not be warm.",
  ),
  "zero-losing": line(
    STAGE_ZERO,
    "fading",
    { at: 560 },
    "Valkyrie one, say again. We are losing you.",
  ),
  // Three seconds of silence, and then another voice has the radio.
  "zero-answer": line(
    STAGE_ZERO,
    "clear",
    { landed: 190 },
    "I hear you. Go down.",
  ),
  "zero-there": line(
    STAGE_ZERO,
    "valkyrie",
    { landed: 340 },
    "There you are. I thought I lost you.",
  ),
  "zero-door": line(
    STAGE_ZERO,
    "clear",
    { landed: 520 },
    "There is a door. Break it.",
  ),
  // CONTROL says it, in the voice of the pilot. Nothing may give that away.
  "zero-light": line(
    STAGE_ZERO,
    "valkyrie",
    "door",
    "Valkyrie one to home. There is light here. Send more.",
  ),
  "zero-seraph": line(STAGE_ZERO, "seraph", "door", "Be not afraid, child."),
  "zero-order": line(STAGE_ZERO, "control", "door", "Number four. Go down."),
  "approach-memo-1": {
    ...line(
      STAGE_ONE,
      "pilot",
      { at: -1170 },
      "Memo one. This is number four. One, two and three do not report.",
    ),
    inStory: -690,
  },
  "approach-memo-1-follows": line(
    STAGE_ONE,
    "pilot",
    { at: -1170 },
    "Memo one. The others went down before me. They do not report.",
    "follows",
  ),
  "approach-memo-1b": line(
    STAGE_ONE,
    "pilot",
    { at: -970 },
    "The corridor is dark for fifty miles. Nothing on radar, only drift.",
    "dream",
  ),
  "approach-memo-1c": line(
    STAGE_ONE,
    "pilot",
    { at: -770 },
    "Whatever met the first three is still down here. Waiting.",
    "dream",
  ),
  "approach-memo-1d": line(
    STAGE_ONE,
    "pilot",
    { at: -570 },
    "Jupiter is behind my shoulder now. Only cold stars ahead of the glass.",
    "dream",
  ),
  "relay-fighter-alone": {
    ...told(
      "fighter",
      STAGE_ONE,
      { at: -440 },
      "Memo, not for the log. I have done this before. I came back.",
    ),
    clip: "trench-alone-fighter",
  },
  "approach-memo-1e": line(
    STAGE_ONE,
    "pilot",
    { at: -370 },
    "My instruments say the channel is empty. They said that for number three.",
    "dream",
  ),
  "relay-fighter-alone-2": {
    ...told(
      "fighter",
      STAGE_ONE,
      { at: 500 },
      "Nobody asked what I left down there. Nobody wants to know.",
    ),
    clip: "trench-alone-fighter-2",
  },
  "approach-memo-1f": line(
    STAGE_ONE,
    "pilot",
    { at: -180 },
    "Lights are coming up out of the dark. White shapes in the drift.",
  ),
  "approach-open": line(
    STAGE_ONE,
    "control",
    { at: 0 },
    "Go down. Break what you find.",
  ),
  "relay-fighter-open": line(
    STAGE_ONE,
    "control",
    { at: 0 },
    "Your wing is down there. Go and get them.",
    "story",
  ),
  "approach-bones": line(
    STAGE_ONE,
    "control",
    { at: 215 },
    "Do not stop for the bones.",
  ),
  "approach-memo-2": line(
    STAGE_ONE,
    "pilot",
    { at: 900 },
    "Memo two. The guns here are made of bone. Somebody's bone.",
  ),
  "approach-move": line(
    STAGE_ONE,
    "control",
    { at: 1025 },
    "Some still move. Shoot them.",
  ),
  "approach-move-bones": line(
    STAGE_ONE,
    "control",
    { at: 1025 },
    "You stopped. Some still move. Shoot them.",
    "bones",
  ),
  "approach-patrol": line(
    STAGE_ONE,
    "control",
    { at: 1230 },
    "They were lost before you came.",
  ),
  "approach-memo-3": line(
    STAGE_ONE,
    "pilot",
    { at: 1870 },
    "Memo three. That patrol flew our formation. I have flown it.",
  ),
  "approach-mi-go": line(
    STAGE_ONE,
    "control",
    { mini: 0 },
    "Do not mind that one. It only collects.",
  ),
  "approach-boss": line(
    STAGE_ONE,
    "control",
    { at: 2215 },
    "That was one of ours. Break it.",
  ),
  "approach-boss-mercy": line(
    STAGE_ONE,
    "control",
    { at: 2215 },
    "You spared the others. Do not spare this one.",
    "mercy",
  ),
  "approach-seraph-1": line(
    STAGE_ONE,
    "seraph",
    { form: 0 },
    // It takes its wings from its face as it says this (UNVEIL, horror-pose.ts).
    "Be not afraid, child.",
  ),
  "approach-seraph-2": line(
    STAGE_ONE,
    "seraph",
    { form: 1 },
    "We were never yours. We were only watching.",
  ),
  "approach-seraph-2-mercy": line(
    STAGE_ONE,
    "seraph",
    { form: 1 },
    "We were never yours. We saw you spare them.",
    "mercy",
  ),
  "approach-seraph-3": line(
    STAGE_ONE,
    "seraph",
    { form: 2 },
    "We burn to keep it in the dark. Turn back.",
  ),
  "approach-seraph-heard": line(
    STAGE_ONE,
    "seraph",
    { reply: "heard", from: 0, to: 170 },
    "You heard us.",
  ),
  "approach-lies": line(
    STAGE_ONE,
    "control",
    { reply: "heard", from: 170, to: 330 },
    "Do not answer it. Break it.",
  ),
  "approach-seraph-again": line(
    STAGE_ONE,
    "seraph",
    { reply: "again", from: 0, to: 330 },
    "You held again. Go home.",
  ),
  "approach-seraph-4": line(
    STAGE_ONE,
    "seraph",
    { dying: 0 },
    "Now nobody is watching.",
  ),
  "approach-clear": line(
    STAGE_ONE,
    "control",
    { dying: 280 },
    "Good. One is open. Go down.",
  ),
  "relay-fighter-last": told(
    "fighter",
    STAGE_ONE,
    "last",
    "My wing is here. I did not know them.",
  ),
  "relay-fighter-last-mercy": {
    ...told(
      "fighter",
      STAGE_ONE,
      "last",
      "My wing is here. They kept my place.",
    ),
    needs: ["story", "mercy"],
  },
  "approach-recorder": line(
    STAGE_ONE,
    "three",
    "asked",
    "Memo. This is number three. I am still here.",
  ),
  "approach-recorder-played": line(
    STAGE_ONE,
    "control",
    "asked",
    "Number three never reported. Go down.",
  ),
  "approach-recorder-broken": line(
    STAGE_ONE,
    "control",
    "asked",
    "Good. Go down.",
  ),

  "trench-memo-4": line(
    STAGE_TWO,
    "pilot",
    { at: -1170 },
    "Memo four. Control says one is open. I thought I killed it.",
    "dream",
  ),
  "trench-memo-4b": line(
    STAGE_TWO,
    "pilot",
    { at: -970 },
    "The ice walls go down forever. My hull is ticking in the cold.",
    "dream",
  ),
  "trench-memo-4c": line(
    STAGE_TWO,
    "pilot",
    { at: -770 },
    "Something down there is breathing. I can feel it through the stick.",
    "dream",
  ),
  "relay-heavy-recorder": told(
    "heavy",
    STAGE_TWO,
    { at: -440 },
    "Memo four. This recorder says number four. So do my orders.",
  ),
  "trench-memo-4d": line(
    STAGE_TWO,
    "pilot",
    { at: -570 },
    "The trenches are too straight for ice. Someone cut them in the dark.",
    "dream",
  ),
  "trench-memo-4e": line(
    STAGE_TWO,
    "pilot",
    { at: -370 },
    "Frost is crawling across the canopy. Even the thrusters sound muffled here.",
    "dream",
  ),
  "trench-memo-4f": {
    ...line(
      STAGE_TWO,
      "pilot",
      { at: -180 },
      "The water ahead is moving on its own. Something is waking up.",
    ),
    inStory: 560,
  },
  "relay-heavy-alone": {
    ...told(
      "heavy",
      STAGE_TWO,
      { at: -290 },
      "Memo, not for the log. I keep one seat empty. Somebody is coming home.",
    ),
    clip: "trench-alone-heavy",
  },
  "trench-open": line(
    STAGE_TWO,
    "control",
    { at: 0 },
    "Do not listen to it. Go down.",
  ),
  "relay-heavy-open": line(
    STAGE_TWO,
    "control",
    { at: 0 },
    "Hyperion two is alive. Go down.",
    "story",
  ),
  "trench-dreamer-0": line(
    STAGE_TWO,
    "dreamer",
    { at: 290 },
    "Sleep. It is asleep. Sleep.",
  ),
  "trench-dreamer-carried": line(
    STAGE_TWO,
    "dreamer",
    { reply: "carried", from: 0, to: 300 },
    "There. Now it carries you.",
  ),
  "trench-steer": line(
    STAGE_TWO,
    "control",
    // No longer: the note of the first base comes on next.
    { reply: "carried", from: 300, to: 430 },
    "Steer. Go down.",
  ),
  "trench-memo-5": line(
    STAGE_TWO,
    "pilot",
    { at: 870 },
    "Memo five. I hear singing. The radio is off.",
  ),
  "trench-nobody": line(
    STAGE_TWO,
    "control",
    { at: 981 },
    "Nobody is singing. Go down.",
  ),
  "trench-nobody-listened": line(
    STAGE_TWO,
    "control",
    { at: 981 },
    "You stayed to listen. Nobody is singing. Go down.",
    "listened",
  ),
  "trench-memo-6": line(
    STAGE_TWO,
    "pilot",
    { at: 1205 },
    "Memo six. I never told Control about the singing.",
  ),
  "trench-alone-scout": alone(
    "scout",
    "Memo, not for the log. I am afraid. I fly faster then.",
  ),
  "trench-alone-fighter": alone(
    "fighter",
    "Memo, not for the log. I have done this before. I came back.",
  ),
  // The story says it before "Hyperion two is alive."
  "trench-alone-heavy": {
    ...alone(
      "heavy",
      "Memo, not for the log. I keep one seat empty. Somebody is coming home.",
    ),
    needs: ["dream"],
  },
  "trench-alone-interceptor": alone(
    "interceptor",
    "Memo, not for the log. I count everything. Nobody is counting me.",
  ),
  "trench-alone-scout-2": alone(
    "scout",
    "My hands do not shake when the throttle is open. Only in the quiet.",
    1880,
  ),
  "trench-alone-fighter-2": alone(
    "fighter",
    "Nobody asked what I left down there. Nobody wants to know.",
    1880,
  ),
  "trench-alone-heavy-2": alone(
    "heavy",
    "I have hauled dead iron for twenty years. This hull feels heavier.",
    1880,
  ),
  "trench-alone-interceptor-2": alone(
    "interceptor",
    "Fourteen shots in a belt. Three ships ahead of me. None coming back.",
    1880,
  ),
  "trench-boss": line(
    STAGE_TWO,
    "control",
    { at: 2560 },
    "It only sleeps. Break it.",
  ),
  "trench-dagon": line(
    STAGE_TWO,
    "dagon",
    { mini: 1 },
    "You are not drowned yet. Turn back.",
  ),
  "trench-dreamer-1": line(
    STAGE_TWO,
    "dreamer",
    { form: 0 },
    "Hush, little one. You will wake it.",
  ),
  "trench-dreamer-1-listened": line(
    STAGE_TWO,
    "dreamer",
    { form: 0 },
    "You listened. Hush now. You will wake it.",
    "listened",
  ),
  "trench-dreamer-2": line(
    STAGE_TWO,
    "dreamer",
    { form: 1 },
    "We wrote it in the ice. Do not wake it.",
  ),
  "trench-dreamer-3": line(
    STAGE_TWO,
    "dreamer",
    { form: 2 },
    "If I stop, it remembers.",
  ),
  "trench-dreamer-4": line(
    STAGE_TWO,
    "dreamer",
    { dying: 0 },
    "Who will sing to it now?",
  ),
  "trench-clear": line(
    STAGE_TWO,
    "control",
    { dying: 280 },
    "Good. Two are open. You are growing well.",
  ),
  "relay-heavy-last": told(
    "heavy",
    STAGE_TWO,
    "last",
    "I kept the seat. Nobody is coming home.",
  ),

  // The pilot has just chosen a path, and has a new body.
  "core-memo-7": line(
    STAGE_THREE,
    "pilot",
    { at: -1170 },
    "Memo seven. I cannot tell where I end and the ship starts.",
    "dream",
  ),
  "core-memo-7b": line(
    STAGE_THREE,
    "pilot",
    { at: -970 },
    "The hull answers before I move my hand. The glass is warm.",
    "dream",
  ),
  "core-memo-7c": line(
    STAGE_THREE,
    "pilot",
    { at: -770 },
    "There is no stone left under the ice. Something is looking up.",
    "dream",
  ),
  "relay-interceptor-recorder": told(
    "interceptor",
    STAGE_THREE,
    { at: -440 },
    "I am number four. So were the last two.",
  ),
  "core-memo-7d": line(
    STAGE_THREE,
    "pilot",
    { at: -570 },
    "Two of them begged me to stop. Control did not even pause.",
    "dream",
  ),
  "relay-interceptor-alone": {
    ...told(
      "interceptor",
      STAGE_THREE,
      { at: 380 },
      "Memo, not for the log. I count everything. Nobody is counting me.",
    ),
    clip: "trench-alone-interceptor",
  },
  "core-memo-7e": line(
    STAGE_THREE,
    "pilot",
    { at: -370 },
    "The walls down here have no seams. They are smoother than metal.",
    "dream",
  ),
  "relay-interceptor-seven": told(
    "interceptor",
    STAGE_THREE,
    { at: -340 },
    "Memo seven. I do not remember the first six.",
  ),
  "core-memo-7f": line(
    STAGE_THREE,
    "pilot",
    { at: -180 },
    "The dark ahead is opening. Like an eyelid turning toward the ship.",
  ),
  "core-open": line(STAGE_THREE, "control", { at: 0 }, "One more."),
  "relay-interceptor-open": line(
    STAGE_THREE,
    "control",
    { at: 0 },
    "Number three is down there. Find it.",
    "story",
  ),
  // The Elder's, in the pilot's voice and on the pilot's recorder.
  "core-memo-8": line(
    STAGE_THREE,
    "pilot",
    { at: 790 },
    "Memo eight. Do not break the last one.",
  ),
  "core-memo-9": line(
    STAGE_THREE,
    "pilot",
    { at: 885 },
    "Memo nine. I did not record memo eight.",
  ),
  "core-squadron": line(
    STAGE_THREE,
    "control",
    { at: 1030 },
    "They came to stop you. Do not ask why.",
  ),
  "core-squadron-mercy": line(
    STAGE_THREE,
    "control",
    { at: 1030 },
    "They came to stop you. Do not spare these.",
    "mercy",
  ),
  "core-memo-10": line(
    STAGE_THREE,
    "pilot",
    { at: 1545 },
    "Memo ten. No fleet ever launched a number three. So what is it?",
  ),
  "core-boss": line(
    STAGE_THREE,
    "control",
    { at: 2235 },
    "This is the last one. Break it.",
  ),
  "core-hound": line(
    STAGE_THREE,
    "pilot",
    { mini: 1 },
    "It knows me. I have never been here.",
  ),
  "core-elder-1": line(
    STAGE_THREE,
    "elder",
    { form: 0 },
    "Do you hear yourself?",
  ),
  "core-elder-2": line(
    STAGE_THREE,
    "elder",
    { form: 1 },
    "Break me, and nothing holds it.",
  ),
  "core-elder-3": line(
    STAGE_THREE,
    "elder",
    { form: 2 },
    "I am not the master here. I am the lock.",
  ),
  "core-elder-4": line(
    STAGE_THREE,
    "elder",
    { dying: 0 },
    "Who told you to do this?",
  ),
  "core-clear": line(
    STAGE_THREE,
    "control",
    { dying: 280 },
    "Good. It is open. Come in.",
  ),
  "core-clear-listened": line(
    STAGE_THREE,
    "control",
    { dying: 280 },
    "Good. It is open. Follow the singing. Come in.",
    "listened",
  ),
  "relay-interceptor-last": told(
    "interceptor",
    STAGE_THREE,
    "last",
    "I found number three. It had my voice.",
  ),

  "court-cruise-1": line(
    STAGE_FOUR,
    "pilot",
    { at: -1170 },
    "Memo. The three are gone. The way down is wide open.",
    "dream",
  ),
  "court-cruise-2": line(
    STAGE_FOUR,
    "pilot",
    { at: -970 },
    "No ice, no bone, no wind. Only the columns and the dark.",
    "dream",
  ),
  "court-cruise-3": line(
    STAGE_FOUR,
    "pilot",
    { at: -770 },
    "Control is still talking. I cannot remember when it last gave a reason.",
    "dream",
  ),
  "relay-scout-recorder": told(
    "scout",
    STAGE_FOUR,
    { at: -480 },
    "They were all number four.",
  ),
  // The Elder said it to the Interceptor, whose recorder has it.
  "relay-scout-lock": {
    ...line(
      STAGE_FOUR,
      "elder",
      { at: -385 },
      "I am not the master here. I am the lock.",
      "story",
    ),
    hull: "scout",
    voice: "interceptor",
  },
  "court-cruise-4": line(
    STAGE_FOUR,
    "pilot",
    { at: -570 },
    "The stars are gone behind me. There is no sky left to climb.",
    "dream",
  ),
  "relay-scout-alone": {
    ...told(
      "scout",
      STAGE_FOUR,
      { at: -255 },
      "Memo, not for the log. I am afraid. I fly faster then.",
    ),
    clip: "trench-alone-scout",
  },
  "court-cruise-5": line(
    STAGE_FOUR,
    "pilot",
    { at: -370 },
    "Every ship we sent came down this road. Not one turned back.",
    "dream",
  ),
  "court-cruise-6": {
    ...line(
      STAGE_FOUR,
      "pilot",
      { at: -180 },
      "The pillars ahead are lit from within. Something is waiting at the end.",
    ),
    inStory: 505,
  },
  "court-open": line(STAGE_FOUR, "control", { at: 0 }, "It is open. Walk."),
  "relay-scout-open": line(
    STAGE_FOUR,
    "inside",
    { at: 0 },
    "The way out is down. Walk.",
    "story",
  ),
  "court-memo-11": line(
    STAGE_FOUR,
    "pilot",
    { at: 1052 },
    "Memo eleven. I opened the radio. It has been dead since the bones.",
  ),
  "court-piper": line(
    STAGE_FOUR,
    "inside",
    { mini: 0 },
    "That is the last song. Break it.",
  ),
  // In the empty stretch before the window stops, so it has under four seconds.
  "court-grown": line(
    STAGE_FOUR,
    "inside",
    { at: 1862 },
    "You have grown enough.",
  ),
  "court-stop": line(
    STAGE_FOUR,
    "inside",
    { landed: 0 },
    "Stop. Stand where I say.",
  ),
  // Each of these comes on as the columns of STAGE_FOUR.landing begin to fill.
  "court-left": line(STAGE_FOUR, "inside", { landed: 230 }, "Stand left."),
  "court-right": line(STAGE_FOUR, "inside", { landed: 430 }, "Stand right."),
  "court-left-two": line(STAGE_FOUR, "inside", { landed: 630 }, "Stand left."),
  // The lie: the left side burns.
  "court-lie": line(STAGE_FOUR, "inside", { landed: 830 }, "Good. Left again."),
  "court-last": line(
    STAGE_FOUR,
    "inside",
    { landed: 1010 },
    "That was the last order.",
  ),
  "court-last-obeyed": line(
    STAGE_FOUR,
    "inside",
    { landed: 1010 },
    "You obey well. That was the last order.",
    "obeyed",
  ),
  // To this pilot the boss says "You disobeyed me twice.", so no praise here.
  "court-last-disobeyed": line(
    STAGE_FOUR,
    "inside",
    { landed: 1010 },
    "That was the last order.",
    "obeyed",
    "bones",
    "mercy",
  ),
  "court-seen": line(STAGE_FOUR, "inside", { at: 2060 }, "I can see you now."),
  "court-seen-bones": line(
    STAGE_FOUR,
    "inside",
    { at: 2060 },
    "I can see you now. You stopped for the bones.",
    "bones",
  ),
  "court-mask-1": line(
    STAGE_FOUR,
    "inside",
    { form: 0 },
    "You did everything I asked.",
  ),
  "court-mask-1-obeyed": line(
    STAGE_FOUR,
    "inside",
    { form: 0 },
    "You stood where I said. You did everything I asked.",
    "obeyed",
  ),
  "court-mask-1-disobeyed": line(
    STAGE_FOUR,
    "inside",
    { form: 0 },
    "You disobeyed me twice. It opened all the same.",
    "bones",
    "mercy",
  ),
  "relay-scout-mask": line(
    STAGE_FOUR,
    "inside",
    { form: 0 },
    "They did everything I asked.",
    "story",
  ),
  "court-mask-2": line(
    STAGE_FOUR,
    "inside",
    { form: 1 },
    "You preferred the voice with static.",
  ),
  // Its clip is cut from zero-light and from an older clip of this mask: it has
  // two voices, and gen-voice would give it one.
  "relay-scout-mask-2": line(
    STAGE_FOUR,
    "inside",
    { form: 1 },
    "Valkyrie one to home. I have a thousand masks.",
    "story",
  ),
  "court-mask-2-listened": line(
    STAGE_FOUR,
    "inside",
    { form: 1 },
    "You listened to every voice I wore.",
    "listened",
  ),
  "court-mask-3": line(
    STAGE_FOUR,
    "inside",
    { form: 2 },
    "I was never on your radio.",
  ),
  "court-mask-4": line(
    STAGE_FOUR,
    "inside",
    { dying: 0 },
    "Thank you. It is awake.",
  ),

  "end-1": line(
    STAGE_FOUR,
    "pilot",
    "ending",
    "Last memo. The three were locks.",
  ),
  "end-2": line(
    STAGE_FOUR,
    "pilot",
    "ending",
    "I broke them because a voice told me to.",
    "dream",
  ),
  "relay-end-2": told(
    "scout",
    STAGE_FOUR,
    "ending",
    "We broke them because a voice told us to.",
  ),
  "end-3": line(
    STAGE_FOUR,
    "pilot",
    "ending",
    "Somebody has to hold it shut. I am staying.",
    "dream",
  ),
  "relay-end-3": told(
    "scout",
    STAGE_FOUR,
    "ending",
    "Somebody has to hold it shut. I am afraid. I am staying.",
  ),
  "end-4": line(
    STAGE_FOUR,
    "pilot",
    "ending",
    "Number five, if you hear this, do not come down.",
    "dream",
  ),
  "relay-end-4": told(
    "scout",
    STAGE_FOUR,
    "ending",
    "If you are number four, do not come down.",
  ),
  "relay-end-home": line(
    STAGE_FOUR,
    "home",
    "ending",
    "We hear you. What do you see?",
    "story",
  ),
  "end-5": line(
    STAGE_FOUR,
    "control",
    "ending",
    "Number five. Go down. Break what you find.",
    "dream",
  ),
  "relay-end-5": line(
    STAGE_FOUR,
    "control",
    "ending",
    "Number four. Go down. Break what you find.",
    "story",
  ),
} satisfies Record<string, Line>;
export type LineId = keyof typeof LINES;

const ALL = Object.entries(LINES) as [LineId, Line][];

/** The last words of the story, one after the other. */
export const ENDING: readonly LineId[] = ALL.filter(
  ([, l]) => l.when === "ending",
).map(([id]) => id);

/** Is it a line of the story mode, of the stage mode, or of both? */
export const isIn = (id: LineId, story: boolean): boolean => {
  const { needs }: Line = LINES[id];
  return !needs.includes(story ? "dream" : "story");
};

/** The last words of this run. */
export const endingOf = (story: boolean): readonly LineId[] =>
  ENDING.filter((id) => isIn(id, story));

/** What is said once the door of chapter 0 is broken, one after the other. */
export const DOOR_WORDS: readonly LineId[] = ALL.filter(
  ([, l]) => l.when === "door",
).map(([id]) => id);

/** Each hull has its own pilot. The Elder and number three speak with that
 * pilot's voice. */
export const isOwn = (id: LineId): boolean =>
  ["pilot", "elder", "three"].includes(LINES[id].by);

/** Is it a line that a pilot recorded? What comes from a storage may be none. */
export const isMemo = (id: unknown): id is LineId =>
  typeof id === "string" &&
  id in LINES &&
  (LINES as Record<string, Line>)[id].by === "pilot";

/** Can a run in this hull hear it? */
export const isFor = (id: LineId, hull: Archetype): boolean =>
  (LINES[id].hull ?? hull) === hull;

/** The file that says a line to the pilot of this hull. */
export const clipOf = (id: LineId, hull: Archetype): string => {
  const { clip, hull: whose }: Line = LINES[id];
  return clip ?? (isOwn(id) && !whose ? `${id}-${hull}` : id);
};

/** All lines of the stage of this run, in their order. */
const linesOf = ({ stage, playerArchetype }: RunConfig) =>
  ALL.filter(
    ([id, l]) => l.stage.name === stage?.name && isFor(id, playerArchetype),
  );

/** The clips that a run on this stage may need. */
export const clipsOf = (run: RunConfig): string[] => [
  // The two modes can say the same clip at another time.
  ...new Set(linesOf(run).map(([id]) => clipOf(id, run.playerArchetype))),
];

/** They all have the same name on the screen, so that the text does not show when
 * one takes the place of another. */
const ON_RADIO: readonly Speaker[] = ["control", "home", "fading", "clear"];

/** Does it come from the recorder of somebody else? */
export const isRecorded = (id: LineId): boolean => "voice" in LINES[id];

const fromRecorder = (text: string): string => `RECORDER: ${text}`;

/** What the screen shows. Only the radio and a recorder give a name: a memo says
 * what it is, and a voice in the head does not say. */
export const shown = (id: LineId): string => {
  const { by, text } = LINES[id];
  if (isRecorded(id)) return fromRecorder(text);
  return ON_RADIO.includes(by) ? `CONTROL: ${text}` : text;
};

/** Gens a line stays up for, unless another comes on: longer than any clip. */
export const UP_GENS = 390;
/** A boss cries out as it comes or changes. Its words wait for the cry. */
const CRY_GENS = 45;

const isLost = ({ run, winner, config }: World): boolean =>
  !!run?.over && winner !== config.run?.playerTeam;

/** Gens since the boss took its killing blow. A cleared stage is past them all.
 * The words are for the last boss: a mini-boss has none. */
const dyingFor = ({ run, boss }: World): number =>
  run?.over ? Infinity : boss?.mini ? -1 : (boss?.dying ?? -1);

/** Gens since the boss came in this form, or began to change to it. */
const inForm = ({ boss, ships, config }: World, form: number): number => {
  const body = ships.items.find((s) => s.id === boss?.shipId);
  const phases = config.run?.stage?.boss?.phases.length ?? 0;
  if (!boss || boss.mini || !body || (body.form ?? 0) !== form) return -1;
  if (body.moult !== undefined) return body.moult;
  // A later phase of the same form: its words are long gone.
  if (boss.phase > 0 && bossForm(boss.phase - 1, phases) === form)
    return Infinity;
  return (body.stagePath?.age ?? 0) + (form > 0 ? MOULT_GENS : 0);
};

/** Gens since a mini-boss began to come up, or to change to this form. Its path
 * starts again when it settles, and also when it goes down. */
const inMini = ({ boss, ships }: World, form: number): number => {
  const body = ships.items.find((s) => s.id === boss?.shipId);
  if (!boss?.mini || boss.dying !== undefined) return -1;
  if (!body || (body.form ?? 0) !== form) return -1;
  const { kind, age = 0 } = body.stagePath ?? {};
  if (kind === "sink") return -1;
  if (kind === "rise" || kind === "moult") return age;
  return age + (form > 0 ? MOULT_GENS : TIDE_GENS);
};

/** Gens since the boss began its words in this form, below 0 before it does.
 * Infinity in a later phase of the form, which only the memory can date. */
export const spokenFor = (world: World, form: number): number =>
  inForm(world, form) - CRY_GENS;

/** What the lines must know of the run (src/runtime/marks.ts). */
export type Told = Pick<
  Memory,
  "marks" | "reply" | "follows" | "wreck" | "story" | "wordsAt"
>;
const UNTOLD: Told = {
  marks: {},
  reply: null,
  follows: false,
  wreck: null,
  story: false,
  wordsAt: null,
};

/** Gens since the window came to this cell. The cells stand still while it does,
 * so what was up as it stopped would come back after the orders. */
const flownFor = ({ config, landed, scrollY }: World, at: number): number =>
  landed !== undefined && at < (config.run?.stage?.landing?.at ?? 0)
    ? -1
    : (-scrollY - at) / SCROLL_RATE;

/** Gens since the voice came to this line of its answer. */
const answeredFor = (
  { age }: World,
  when: Extract<When, { reply: Deed }>,
  reply: Told["reply"],
): number =>
  when.reply === reply?.to ? age - (reply.at ?? Infinity) - when.from : -1;

/** The cell of the stage at which a line comes in this mode, if a cell it is. */
export const cellIn = (
  { when, inStory }: Line,
  story: boolean,
): number | null => {
  if (typeof when === "string" || !("at" in when)) return null;
  return (story ? inStory : undefined) ?? when.at;
};

/** As `spokenFor`, but in a later phase of the form it asks the memory. */
const saidFor = (
  world: World,
  form: number,
  wordsAt: Told["wordsAt"],
): number => {
  const spoken = spokenFor(world, form);
  return spoken === Infinity && wordsAt !== null ? world.age - wordsAt : spoken;
};

/** Gens since this line came on, below 0 before it does. */
const since = (
  world: World,
  line: Line,
  { reply, story, wordsAt }: Pick<Told, "reply" | "story" | "wordsAt">,
): number => {
  const { when } = line;
  if (typeof when === "string") return -1;
  if ("dying" in when) return dyingFor(world) - when.dying;
  if ("form" in when) return saidFor(world, when.form, wordsAt);
  if ("mini" in when) return inMini(world, when.mini);
  if ("reply" in when) return answeredFor(world, when, reply);
  if (world.boss) return -1;
  if ("landed" in when) return (world.landed ?? -1) - when.landed;
  return flownFor(world, cellIn(line, story) ?? when.at);
};

/** Is it said to a pilot for what they did a moment ago? */
export const isReply = (id: LineId): boolean => {
  const { when }: Line = LINES[id];
  return typeof when !== "string" && "reply" in when;
};

/** A boss does not wait for its last words to end: it has changed, or is dead. */
export const cutsIn = (id: LineId): boolean => {
  const { when }: Line = LINES[id];
  if (typeof when === "string") return false;
  return "form" in when || ("dying" in when && when.dying === 0);
};

/** Gens that the text stays up. */
export const lasts = (when: When): number => {
  if (typeof when === "string") return UP_GENS;
  // The last one stays up over a cleared stage.
  if ("dying" in when) return Infinity;
  return "reply" in when ? when.to - when.from : UP_GENS;
};

/** Gens to the end of the first sentence, measured on the clips. From there the
 * same voice may answer the pilot at once, and lets the rest of its words go. */
const FIRST_SAID: Partial<Record<LineId, number>> = {
  "approach-seraph-2": 145,
  "approach-seraph-3": 240,
  "trench-dreamer-0": 100,
};

/** Has this line said enough for an answer to break into it? */
export const givesWay = (world: World, id: LineId): boolean =>
  since(world, LINES[id], UNTOLD) >= (FIRST_SAID[id] ?? Infinity);

const isUp = (world: World, line: Line, told: Told): boolean => {
  const gens = since(world, line, told);
  const most = lasts(line.when);
  return gens >= 0 && (gens < most || most === Infinity);
};

/** Of the lines of one moment, the one that a run with this memory hears. */
export const pick = (
  up: readonly LineId[],
  { marks, follows, story }: Told,
): LineId | null => {
  const last = (fits: (needs: readonly Need[]) => boolean) =>
    up.findLast((id) => isIn(id, story) && fits(LINES[id].needs));
  const plain = last((needs) => needs.every((n) => n === "dream"));
  const counts = (need: Need) =>
    need === "dream" ||
    (need === "follows"
      ? follows
      : need !== "story" && need in marks && marks[need] !== plain);
  // In the story its own line always wins over what the marks would change.
  const own = last(
    (needs) =>
      needs.includes("story") && needs.every((n) => n === "story" || counts(n)),
  );
  return own ?? last((needs) => needs.every(counts)) ?? null;
};

/** The last words of the pilot of a chapter, as this run hears them. */
export const lastOf = (
  stage: StageScript | undefined,
  told: Told,
): LineId | null =>
  pick(
    ALL.filter(
      ([, l]) => l.when === "last" && l.stage.name === stage?.name,
    ).map(([id]) => id),
    told,
  );

/** The line that somebody says now, to a run that remembers this. */
export const lineFor = (world: World, told: Told = UNTOLD): LineId | null => {
  const { run } = world.config;
  if (!run?.stage || isLost(world)) return null;
  const up = linesOf(run).filter(([, l]) => isUp(world, l, told));
  return pick(
    up.map(([id]) => id),
    told,
  );
};

/** The memo that comes from the wreck now (src/runtime/wreck.ts). It is not said
 * by who flies, so it is no line of the stage, and gives way to one. */
export const wreckSays = (world: World, { wreck }: Told): LineId | null => {
  const { memo = null, at = null } = wreck ?? {};
  const speaks = at !== null && world.age - at < UP_GENS && !isLost(world);
  return speaks ? memo : null;
};

/** CONTROL sends each pilot of the story down with the words of chapter 0. */
export const NEXT_ORDER = "zero-order" satisfies LineId;

/** What the screen shows now of what is said, or "". */
export const saidNow = (world: World, told?: Told): string => {
  const line = lineFor(world, told);
  if (line) return shown(line);
  const memo = told && wreckSays(world, told);
  return memo ? fromRecorder(shown(memo)) : "";
};
