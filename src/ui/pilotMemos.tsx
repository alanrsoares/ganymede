// The page of one pilot in the codex: one sentence, and each memo of that pilot
// that the player has had on the screen. A press says a memo again.
import { PlayIcon } from "@ganymede/ui/components/icons";
import { ChoiceCard } from "@ganymede/ui/components/radio-group";
import { tint } from "@ganymede/ui/lib/utils";
import type { Archetype } from "~/world";
import { PERSON } from "./arcade-lobby";
import { BARE, HullPicture } from "./hullForm";
import { clipOf, shown } from "./lines";
import { recorderOf } from "./memos";
import { CLASS_TINT } from "./shipStats";

export const PilotMemos = ({
  hull,
  say,
}: {
  hull: Archetype;
  say: (clip: string) => void;
}) => {
  const { memos, more } = recorderOf(hull);
  return (
    <section className="flex items-start gap-5">
      <HullPicture
        hull={hull}
        gear={BARE}
        dead={false}
        className="size-36 phone:hidden"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="text-sm">{PERSON[hull]}</p>
        {memos.length > 0 && (
          <ul className="grid gap-2">
            {memos.map((id) => (
              <li key={id}>
                <ChoiceCard
                  style={tint(CLASS_TINT[hull])}
                  className="w-full"
                  onClick={() => say(clipOf(id, hull))}
                >
                  <PlayIcon className="size-4 shrink-0 text-(--tint)" />
                  <span className="min-w-0 text-sm leading-snug">
                    {shown(id)}
                  </span>
                </ChoiceCard>
              </li>
            ))}
          </ul>
        )}
        {more && <p className="text-xs text-muted-foreground">No record.</p>}
      </div>
    </section>
  );
};
