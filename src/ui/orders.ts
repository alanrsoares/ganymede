// What CONTROL says on the radio, and when. The HUD shows the line and the audio
// plays its clip, both from here, so nothing is ever said without its text.
//
// `bun run gen-voice` records the lines. They live outside src/world, since a
// change there would make every saved run unreadable.
import { STAGE_FOUR, STAGE_ONE, type StageScript, type World } from "~/world";
import { SCROLL_RATE } from "~/world/scroll";

interface Line {
  readonly stage: StageScript;
  readonly text: string;
  /** Cells of stage flown when it comes on. */
  readonly at?: number;
  /** Gens since the window began to stop for the orders. */
  readonly landed?: number;
  /** Gens since the boss took its killing blow. */
  readonly dying?: number;
}

/** Gens a line stays up for: about six seconds, unless another comes on. */
const UP_GENS = 300;

/** Each line of a stage comes after those above it. Those of stage 1 are clear
 * of the notes on its gates and its bases. */
export const ORDERS = {
  "approach-open": { stage: STAGE_ONE, text: STAGE_ONE.radio ?? "", at: 0 },
  "approach-bones": {
    stage: STAGE_ONE,
    text: "CONTROL: Do not stop for the bones.",
    at: 200,
  },
  "approach-move": {
    stage: STAGE_ONE,
    text: "CONTROL: Some still move. Shoot them.",
    at: 1000,
  },
  "approach-patrol": {
    stage: STAGE_ONE,
    text: "CONTROL: They were lost before you came.",
    at: 1230,
  },
  "approach-boss": {
    stage: STAGE_ONE,
    text: "CONTROL: That was one of ours. Break it.",
    at: 2150,
  },
  "approach-clear": {
    stage: STAGE_ONE,
    text: "CONTROL: Good. One is open. Go down.",
    dying: 150, // the body bursts at 120, and would bury the line
  },
  "court-open": { stage: STAGE_FOUR, text: STAGE_FOUR.radio ?? "", at: 0 },
  "court-stop": {
    stage: STAGE_FOUR,
    text: "CONTROL: Stop. Stand where I say.",
    landed: 0,
  },
  // Each of these comes on as the columns of STAGE_FOUR.landing begin to fill.
  "court-left": {
    stage: STAGE_FOUR,
    text: "CONTROL: Stand left.",
    landed: 230,
  },
  "court-right": {
    stage: STAGE_FOUR,
    text: "CONTROL: Stand right.",
    landed: 430,
  },
  "court-left-two": {
    stage: STAGE_FOUR,
    text: "CONTROL: Stand left.",
    landed: 630,
  },
  // The lie: the left side burns.
  "court-lie": {
    stage: STAGE_FOUR,
    text: "CONTROL: Good. Left again.",
    landed: 830,
  },
  "court-last": {
    stage: STAGE_FOUR,
    text: "CONTROL: That was the last order.",
    landed: 975,
  },
  "court-seen": {
    stage: STAGE_FOUR,
    text: "CONTROL: I can see you now.",
    at: 2060,
  },
} satisfies Record<string, Line>;
export type OrderId = keyof typeof ORDERS;

export interface Order {
  /** Names its clip. A line that nobody recorded has none. */
  readonly id?: OrderId;
  readonly text: string;
}

const LINES = Object.entries(ORDERS) as [OrderId, Line][];

const isLost = ({ run, winner, config }: World): boolean =>
  !!run?.over && winner !== config.run?.playerTeam;

/** Gens since the boss took its killing blow. A cleared stage is past them all. */
const dyingFor = ({ run, boss }: World): number =>
  run?.over ? Infinity : (boss?.dying ?? -1);

const isUp = (world: World, { at = 0, landed, dying }: Line): boolean => {
  if (dying !== undefined) return dyingFor(world) >= dying;
  const since =
    landed === undefined
      ? (Math.max(0, -world.scrollY) - at) / SCROLL_RATE
      : (world.landed ?? -1) - landed;
  return !world.boss && since >= 0 && since < UP_GENS;
};

/** The order on the radio now. The last one stays up over a cleared stage. */
export const orderFor = (world: World): Order | null => {
  const stage = world.config.run?.stage;
  if (!stage || isLost(world)) return null;
  const lines = LINES.filter(([, l]) => l.stage.name === stage.name);
  if (!lines.length)
    return stage.radio && isUp(world, { stage, text: stage.radio })
      ? { text: stage.radio }
      : null;
  const line = lines.findLast(([, l]) => isUp(world, l));
  return line ? { id: line[0], text: line[1].text } : null;
};
