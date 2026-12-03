// Shared numeric field rows for the designer: slider for exploration plus an
// exact-entry number input (the Figma/Blender pattern). Callers pass a
// mutating `onChange`; the field clamps and triggers the hull re-bake.

import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Slider } from "@astryxdesign/core/Slider";
import { HStack, StackItem } from "@astryxdesign/core/Stack";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  useRef,
} from "react";
import { beginEdit, touchHull } from "~/drydock/store";

export interface SliderFieldProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
}

export const SliderField = ({
  label,
  min,
  max,
  step,
  value,
  onChange,
}: SliderFieldProps): ReactElement => {
  const set = (v: number): void => {
    if (Number.isNaN(v)) return;
    // Before the mutation, or the snapshot captures the new value. A whole
    // drag's worth of ticks coalesces into one undo step.
    beginEdit(label);
    onChange(Math.min(max, Math.max(min, v)));
    touchHull();
  };
  return (
    <HStack gap={1} vAlign="center" className="numeric-field">
      <StackItem size="fill">
        <Slider
          label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={set}
        />
      </StackItem>
      <div className="num-entry">
        <NumberInput
          label={`${label} exact value`}
          isLabelHidden
          size="sm"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={set}
        />
      </div>
    </HStack>
  );
};

const AXES = ["x", "y", "z"] as const;

export interface KnobFieldProps {
  marker: string;
  label: string;
  title?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
}

const DRAG_PIXELS = 140;

const snapToStep = (
  raw: number,
  min: number,
  max: number,
  step: number,
): number => {
  const clamped = Math.min(max, Math.max(min, raw));
  if (step <= 0) return clamped;
  const snapped = Math.round((clamped - min) / step) * step + min;
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(decimals));
};

const stepFromKey = (
  key: string,
  step: number,
  shift: boolean,
): number | null => {
  const mult = shift ? 10 : 1;
  if (key === "ArrowUp" || key === "ArrowRight") return step * mult;
  if (key === "ArrowDown" || key === "ArrowLeft") return -step * mult;
  return null;
};

const RotaryDial = ({
  label,
  min,
  max,
  step,
  value,
  onSet,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onSet: (next: number) => void;
}): ReactElement => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const ratio = max > min ? (value - min) / (max - min) : 0;
  const angle = -135 + ratio * 270;

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const scale = e.shiftKey ? DRAG_PIXELS * 4 : DRAG_PIXELS;
    const delta = ((drag.startY - e.clientY) / scale) * (max - min);
    onSet(snapToStep(drag.startVal + delta, min, max, step));
  };

  const endDrag = (): void => {
    dragRef.current = null;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const delta = stepFromKey(e.key, step, e.shiftKey);
    if (delta === null) return;
    e.preventDefault();
    onSet(snapToStep(value + delta, min, max, step));
  };

  const handleDoubleClick = (): void => {
    const neutral = min <= 0 && max >= 0 ? 0 : (min + max) / 2;
    onSet(snapToStep(neutral, min, max, step));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title="Drag up/down to turn (Shift for fine, double-click to center)"
      className="axis-knob__dial"
      style={{ "--knob-angle": `${angle}deg` } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
    >
      <span className="axis-knob__cap" aria-hidden="true">
        <span className="axis-knob__needle" />
      </span>
    </div>
  );
};

export const KnobField = ({
  marker,
  label,
  title,
  min,
  max,
  step,
  value,
  unit,
  onChange,
}: KnobFieldProps): ReactElement => {
  const set = (next: number): void => {
    if (Number.isNaN(next)) return;
    beginEdit(label);
    onChange(Math.min(max, Math.max(min, next)));
    touchHull();
  };

  return (
    <div className="axis-knob">
      <div className="axis-knob__heading">
        <span className="axis-knob__title">{title ?? marker}</span>
        <span className="axis-knob__badge">{marker}</span>
      </div>
      <div className="axis-knob__visual">
        <RotaryDial
          label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onSet={set}
        />
      </div>
      <div className="axis-knob__meta">
        <div className="axis-knob__number">
          <NumberInput
            label={`${label} exact value`}
            isLabelHidden
            size="sm"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={set}
          />
          {unit && <span className="axis-knob__unit">{unit}</span>}
        </div>
      </div>
    </div>
  );
};

export interface AxisKnobFieldsProps {
  label: string;
  values: [number, number, number];
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (index: number, value: number) => void;
}

export const AxisKnobFields = ({
  label,
  values,
  min,
  max,
  step,
  unit,
  onChange,
}: AxisKnobFieldsProps): ReactElement => (
  <div className="axis-group">
    <div className="axis-group__heading">
      <span>{label}</span>
      <span>drag dial or type exact</span>
    </div>
    <div className="axis-grid">
      {AXES.map((axis, i) => (
        <KnobField
          key={axis}
          marker={axis}
          label={label}
          min={min}
          max={max}
          step={step}
          value={values[i]}
          unit={unit}
          title={`${axis} axis`}
          onChange={(value) => onChange(i, value)}
        />
      ))}
    </div>
  </div>
);

export interface ScalarKnobDefinition {
  id: string;
  marker: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
  onChange: (value: number) => void;
}

export const ScalarKnobFields = ({
  fields,
}: {
  fields: ScalarKnobDefinition[];
}): ReactElement => (
  <div className={`shape-knob-grid${fields.length === 1 ? " is-single" : ""}`}>
    {fields.map((field) => (
      <KnobField
        key={field.id}
        marker={field.marker}
        label={field.label}
        title={field.label}
        min={field.min}
        max={field.max}
        step={field.step}
        value={field.value}
        unit={field.unit}
        onChange={field.onChange}
      />
    ))}
  </div>
);

export interface Vec3FieldsProps {
  label: string;
  min: number;
  max: number;
  vec: [number, number, number];
}

export const Vec3Fields = ({
  label,
  min,
  max,
  vec,
}: Vec3FieldsProps): ReactElement => (
  <AxisKnobFields
    label={label}
    values={vec}
    min={min}
    max={max}
    step={0.01}
    onChange={(i, value) => {
      vec[i] = value;
    }}
  />
);
