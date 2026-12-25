// Rows of the properties editor: a name on the left, the control on the right.
// Every edit goes through `edit`, which is what makes it undoable.

import { AccordionItem } from "@ganymede/ui/components/accordion";
import { NumberField } from "@ganymede/ui/components/number-field";
import { Switch, SwitchLabel } from "@ganymede/ui/components/switch";
import type { ReactElement, ReactNode } from "react";
import { beginEdit, pushUndo, touchHull } from "~/drydock/store";
import { AXES, AXIS_NAME, type Axis } from "~/drydock/transform";
import type { V3 } from "~/hull/catalog";

/** A stream of small changes: a run of them is one undo step. */
const edit = (label: string, change: () => void): void => {
  beginEdit(label);
  change();
  touchHull();
};

export const Row = ({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}): ReactElement => (
  <div className="grid min-h-6 grid-cols-[5.5rem_1fr] items-center gap-2 text-xs">
    <span className="truncate text-right text-muted-foreground">{label}</span>
    <div className="flex min-w-0 items-center gap-1">{children}</div>
  </div>
);

interface NumberRowProps {
  label: string;
  /** Says which thing it is, when the label alone could be one of several. */
  of?: string;
  value: number;
  onChange: (value: number) => void;
  range: readonly [min: number, max: number, step: number];
  /** Off for a value that is a place, not an amount. */
  meter?: boolean;
}

export const NumberRow = ({
  label,
  of,
  value,
  onChange,
  range: [min, max, step],
  meter = true,
}: NumberRowProps): ReactElement => {
  const name = of ? `${of} ${label.toLowerCase()}` : label;
  return (
    <Row label={label}>
      <NumberField
        aria-label={name}
        value={value}
        min={min}
        max={max}
        step={step}
        meter={meter}
        // A typed 4.5 is not a whole count.
        onValueChange={(v) =>
          edit(name.toLowerCase(), () =>
            onChange(step === 1 ? Math.round(v) : v),
          )
        }
      />
    </Row>
  );
};

const AXIS_BAR = ["bg-axis-x", "bg-axis-y", "bg-axis-z"] as const;

/** Three stacked numbers, one an axis, in the axis colours of the viewport. */
export const VectorRows = ({
  label,
  value,
  onChange,
  range: [min, max, step],
}: {
  label: string;
  value: V3;
  onChange: (axis: Axis, value: number) => void;
  range: NumberRowProps["range"];
}): ReactElement => (
  <div className="flex flex-col gap-px">
    {AXES.map((axis) => {
      const name = `${label} ${AXIS_NAME[axis]}`;
      return (
        <Row key={axis} label={axis === 0 ? name : AXIS_NAME[axis]}>
          <span
            aria-hidden="true"
            className={`h-4 w-0.5 rounded-full ${AXIS_BAR[axis]}`}
          />
          <NumberField
            aria-label={name}
            value={value[axis]}
            min={min}
            max={max}
            step={step}
            onValueChange={(v) =>
              edit(name.toLowerCase(), () => onChange(axis, v))
            }
          />
        </Row>
      );
    })}
  </div>
);

export const SwitchRow = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}): ReactElement => (
  <SwitchLabel className="grid min-h-6 grid-cols-[5.5rem_1fr] gap-2">
    <span className="truncate text-right text-muted-foreground">{label}</span>
    <Switch
      checked={checked}
      onCheckedChange={(next) => {
        pushUndo(label.toLowerCase());
        onChange(next);
        touchHull();
      }}
    />
  </SwitchLabel>
);

export const Panel = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): ReactElement => (
  <AccordionItem value={title} title={title}>
    <div className="flex flex-col gap-1.5">{children}</div>
  </AccordionItem>
);

export const Hint = ({ children }: { children: ReactNode }): ReactElement => (
  <p className="text-[11px] leading-relaxed text-pretty text-muted-foreground">
    {children}
  </p>
);
