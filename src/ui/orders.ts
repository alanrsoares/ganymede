// What CONTROL says on the radio, and when. The HUD shows the line and the audio
// plays its clip, both from here, so nothing is ever said without its text.
//
// `bun run gen-voice` records the lines. They live outside src/world, since a
// change there would make every saved run unreadable.
import { STAGE_ONE, type World } from "~/world";

interface Line {
  readonly text: string;
  /** Cells of stage flown when it comes on. */
  readonly at?: number;
  /** Gens since the boss took its killing blow. */
  readonly dying?: number;
}

/** Cells a line stays up for: about six seconds. */
const UP_CELLS = 120;

/** The lines of stage 1, clear of the notes on its gates and its bases. */
export const ORDERS = {
  "approach-open": { text: STAGE_ONE.radio ?? "", at: 0 },
  "approach-bones": { text: "CONTROL: Do not stop for the bones.", at: 200 },
  "approach-move": { text: "CONTROL: Some still move. Shoot them.", at: 1000 },
  "approach-patrol": {
    text: "CONTROL: They were lost before you came.",
    at: 1230,
  },
  "approach-boss": {
    text: "CONTROL: That was one of ours. Break it.",
    at: 2150,
  },
  "approach-clear": {
    text: "CONTROL: Good. One is open. Go down.",
    dying: 150, // the body bursts at 120, and would bury the line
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

/** The order on the radio now. The last one stays up over a cleared stage. */
export const orderFor = (world: World): Order | null => {
  const stage = world.config.run?.stage;
  if (!stage || isLost(world)) return null;
  const flown = Math.max(0, -world.scrollY);
  const isOn = (from: number) => flown >= from && flown < from + UP_CELLS;
  if (stage.name !== STAGE_ONE.name)
    return stage.radio && isOn(0) ? { text: stage.radio } : null;
  const dying = dyingFor(world);
  const line = LINES.find(([, l]) =>
    l.dying === undefined ? !world.boss && isOn(l.at ?? 0) : dying >= l.dying,
  );
  return line ? { id: line[0], text: line[1].text } : null;
};
