// The way into the story mode (src/story/relay.ts): its chapters, as far as the
// player has come. One that is still closed says nothing of who flies it.

import { Button } from "@ganymede/ui/components/button";
import { CHAPTERS, reached } from "~/story/relay";
import { zeroIsSeen } from "~/story/zero";
import {
  createDialogStore,
  DialogShell,
  type DialogStore,
  mountReactDialog,
  useDialogOpen,
} from "./dialog";

export interface StoryModeOpts {
  /** With `first`, chapter 0 comes before it. */
  readonly onChapter: (chapter: number, first?: boolean) => void;
  readonly onClose: () => void;
}

const StoryView = ({
  store,
  onChapter,
  onClose,
}: StoryModeOpts & { store: DialogStore }) => {
  useDialogOpen(store); // each time it opens, more can be open
  const [far, met] = [reached(), zeroIsSeen()];
  const fly = (chapter: number, first?: boolean) => {
    store.close();
    onChapter(chapter, first);
  };
  const rows = [
    { name: "First light", who: met ? "Valkyrie-01" : "", open: true },
    ...CHAPTERS.map(({ hull, stage }, i) => ({
      name: `${i + 1}. ${stage.name}`,
      who: `The ${hull[0].toUpperCase()}${hull.slice(1)}`,
      open: met && i <= far,
    })),
  ];
  return (
    <DialogShell
      store={store}
      title="Story"
      subtitle="Four pilots go down, one after the other"
      onClose={() => {
        store.close();
        onClose();
      }}
      focusAction
      action={{
        label: met && far > 0 ? "Go on" : "Start",
        run: () => fly(far, !met),
      }}
    >
      <ol className="grid gap-2 [column-span:all]">
        {rows.map(({ name, who, open }, i) => (
          <li key={name}>
            <Button
              $variant="outline"
              className="w-full justify-between"
              disabled={!open}
              onClick={() => (i === 0 ? fly(0, true) : fly(i - 1))}
            >
              <span>{open ? name : `Chapter ${i}`}</span>
              <span className="text-muted-foreground">
                {open ? who : "Closed"}
              </span>
            </Button>
          </li>
        ))}
      </ol>
    </DialogShell>
  );
};

export const mountStoryMode = (opts: StoryModeOpts) => {
  const store = createDialogStore(false);
  mountReactDialog(<StoryView store={store} {...opts} />);
  return { show: () => store.open(), isOpen: () => store.isOpen() };
};
