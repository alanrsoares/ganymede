// Right panel: the hull designer, tabbed — parts (list + property editor),
// engines, motion (articulation) and code (TS paste-back + JSON round-trip).
// Structural ops go through store actions; field edits mutate the hull draft
// directly and re-bake via touchHull.

import { Text } from "@astryxdesign/core/Text";
import { type ReactElement, useState } from "react";
import { primLabel } from "~/drydock/ops";
import {
  addPart,
  delPart,
  dirtyClasses,
  dupPart,
  hulls,
  isDirty,
  redo,
  redoLabel,
  resetClass,
  revertClass,
  saveHulls,
  sel,
  selectPart,
  undo,
  undoLabel,
  view,
} from "~/drydock/store";
import { activeAtLevel, PALETTE, type PartDef } from "~/hull/catalog";
import { ArticulationControls } from "./ArticulationControls";
import { CodePreview } from "./CodePreview";
import {
  ConfirmConsoleButton,
  ConsoleButton,
  DeckHeader,
  SectionLabel,
} from "./chrome";
import { EngineList } from "./EngineControls";
import { PartControls } from "./PartControls";

/** Save commits every dirty class — the store key holds all four together. */
const saveLabel = (): string => {
  const count = dirtyClasses().length;
  if (count === 0) return "saved";
  return count > 1 ? `save · ${count}` : "save hull";
};

const CommitRow = (): ReactElement => {
  const dirty = isDirty();
  const undoNext = undoLabel();
  const redoNext = redoLabel();
  return (
    <div className="designer-toolbar">
      <div className="designer-commit">
        <ConsoleButton
          label={saveLabel()}
          tone={dirty ? "warn" : "default"}
          disabled={!dirty}
          title="Write the draft to browser storage"
          onClick={saveHulls}
        />
        <ConfirmConsoleButton
          label="revert"
          disabled={!isDirty(view.cls)}
          tooltip="Discard unsaved changes to this hull"
          title={`Discard ${view.cls} changes?`}
          description="Drops every unsaved edit to this hull and reloads the last saved version. The revert itself stays undoable."
          actionLabel="revert"
          onConfirm={revertClass}
        />
        <ConfirmConsoleButton
          label="reset"
          title={`Reset ${view.cls} to the original?`}
          description="Loads the original recipe into your draft. Nothing is written until you save."
          actionLabel="reset hull"
          onConfirm={resetClass}
        />
      </div>
      <div className="designer-actions">
        <ConsoleButton
          label={undoNext ? `undo ${undoNext}` : "undo"}
          disabled={!undoNext}
          title={undoNext ? `Undo ${undoNext}` : "Nothing to undo"}
          onClick={undo}
        />
        <ConsoleButton
          label={redoNext ? `redo ${redoNext}` : "redo"}
          disabled={!redoNext}
          title={redoNext ? `Redo ${redoNext}` : "Nothing to redo"}
          onClick={redo}
        />
      </div>
    </div>
  );
};

const swatchCss = (rgb: readonly number[]): string => {
  const peak = Math.max(1, ...rgb);
  return `rgb(${rgb.map((c) => Math.round((c / peak) * 255)).join(",")})`;
};

const rankSpan = ({ minLevel = 1, maxLevel = 5 }: PartDef): string | false =>
  (minLevel > 1 || maxLevel < 5) &&
  (maxLevel < 5 ? `L${minLevel}–${maxLevel}` : `L${minLevel}+`);

const partMeta = (part: PartDef): string =>
  [
    part.color,
    part.mirror && "×2",
    (part.seg ?? 1) > 1 && `seg ${part.seg}`,
    rankSpan(part),
  ]
    .filter(Boolean)
    .join(" · ");

const PartList = (): ReactElement => {
  const parts = hulls[view.cls].parts;
  return (
    <div className="part-browser">
      <div className="browser-heading">
        <span>hull parts</span>
        <span>{parts.length} parts</span>
      </div>
      <div className="part-list" role="listbox" aria-label="Hull parts">
        {parts.map((part, i) => {
          const active = i === sel.part;
          const rgb = PALETTE[part.color];
          const flown = activeAtLevel(part, view.level);
          return (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: parts are positional
              key={i}
              type="button"
              role="option"
              aria-selected={active}
              className={`part-row${active ? " is-selected" : ""}${flown ? "" : " is-grounded"}`}
              title={flown ? undefined : `Not fitted at rank ${view.level}`}
              onClick={() => selectPart(i)}
            >
              <span className="part-row__idx">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span
                className="part-row__dot"
                style={{ background: swatchCss(rgb) }}
                aria-hidden="true"
              />
              <span className="part-row__kind">
                {primLabel(part.prim.kind)}
              </span>
              <span className="part-row__meta">{partMeta(part)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

const PartOps = (): ReactElement => {
  const parts = hulls[view.cls].parts;
  return (
    <div className="part-actions">
      <ConsoleButton label="+ add part" tone="accent" onClick={addPart} />
      <ConsoleButton label="duplicate" onClick={dupPart} />
      <ConsoleButton
        label="delete"
        tone="danger"
        disabled={parts.length <= 1}
        title="A hull must keep one part"
        onClick={delPart}
      />
    </div>
  );
};

const DesignerStats = (): ReactElement => {
  const hull = hulls[view.cls];
  const dirty = isDirty();
  return (
    <div className="designer-stats">
      <div>
        <span className="designer-stat__value">{hull.parts.length}</span>
        <span className="designer-stat__label">parts</span>
      </div>
      <div>
        <span className="designer-stat__value">{hull.engines.length}</span>
        <span className="designer-stat__label">engines</span>
      </div>
      <div role="status">
        <span
          className="designer-stat__value designer-stat__live"
          data-state={dirty ? "dirty" : "clean"}
          aria-hidden="true"
        >
          ●
        </span>
        <span className="designer-stat__label">
          {dirty ? "unsaved" : "saved"}
        </span>
      </div>
    </div>
  );
};

const DesignerTabContent = ({
  tab,
  part,
}: {
  tab: string;
  part?: PartDef;
}): ReactElement => {
  switch (tab) {
    case "parts":
      return (
        <>
          <PartList />
          <PartOps />
          {part && <PartControls key={`${view.cls}:${sel.part}`} part={part} />}
        </>
      );
    case "engines":
      return <EngineList />;
    case "motion":
      return <ArticulationControls key={view.cls} />;
    case "code":
      return <CodePreview />;
    default:
      return <Text type="supporting">No editor selected.</Text>;
  }
};

export const DesignerPanel = (): ReactElement => {
  const hull = hulls[view.cls];
  const part = hull.parts[Math.min(sel.part, hull.parts.length - 1)];
  const [tab, setTab] = useState("parts");
  return (
    <div className="designer-shell">
      <DeckHeader
        eyebrow="assembly bay"
        title="hull designer"
        code="02 / 02"
        subtitle={`${view.cls} · ${isDirty(view.cls) ? "unsaved draft" : "synced with catalog"}`}
      />

      <DesignerStats />

      <section className="control-section control-section--class">
        <SectionLabel index="01">draft & history</SectionLabel>
        <CommitRow />
      </section>

      <section className="control-section">
        <SectionLabel index="02">workspace</SectionLabel>
        <div
          className="designer-tabs"
          role="tablist"
          aria-label="Designer sections"
        >
          {(
            [
              ["parts", `parts ${hull.parts.length}`],
              ["engines", `engines ${hull.engines.length}`],
              ["motion", "motion"],
              ["code", "code"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`designer-tab${tab === id ? " is-active" : ""}`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <DesignerTabContent tab={tab} part={part} />
    </div>
  );
};
