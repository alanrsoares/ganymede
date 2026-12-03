// Shared drydock deck chrome — one cohesive instrument language for both the
// left inspection deck (01 / 02) and the right hull designer (02 / 02).
import { useImperativeAlertDialog } from "@astryxdesign/core/AlertDialog";
import { Text } from "@astryxdesign/core/Text";
import type { ReactElement } from "react";

interface DeckHeaderProps {
  eyebrow: string;
  title: string;
  code: string;
  subtitle: string;
}

/** Shared top header for both drydock glass panels. */
export const DeckHeader = ({
  eyebrow,
  title,
  code,
  subtitle,
}: DeckHeaderProps): ReactElement => (
  <header className="deck-header">
    <div className="drydock-eyebrow">
      <span className="eyebrow-mark" aria-hidden="true" />
      {eyebrow}
    </div>
    <div className="deck-title-row">
      <Text
        type="label"
        as="p"
        color="accent"
        weight="semibold"
        className="deck-title"
      >
        {title}
      </Text>
      <span className="header-code">{code}</span>
    </div>
    <p className="deck-subtitle">{subtitle}</p>
  </header>
);

/** Shared numbered section divider used across both panels. */
export const SectionLabel = ({
  index,
  children,
  meta,
}: {
  index: string;
  children: string;
  meta?: string;
}): ReactElement => (
  <div className="control-section-label">
    <span className="control-section-index">{index}</span>
    <span>{children}</span>
    {meta && <span className="control-section-meta">{meta}</span>}
  </div>
);

interface ConsoleButtonProps {
  label: string;
  active?: boolean;
  tone?: "default" | "accent" | "warn" | "danger";
  disabled?: boolean;
  title?: string;
  ariaPressed?: boolean;
  onClick: () => void;
}

/** Unified tactile backlit hardware key used for toggles and toolbar actions. */
export const ConsoleButton = ({
  label,
  active,
  tone = "default",
  disabled,
  title,
  ariaPressed,
  onClick,
}: ConsoleButtonProps): ReactElement => {
  const hasLed = ariaPressed !== undefined;
  return (
    <button
      type="button"
      className={`console-btn${active ? " is-active" : ""}${tone !== "default" ? ` is-${tone}` : ""}`}
      disabled={disabled}
      title={title}
      aria-pressed={ariaPressed}
      onClick={onClick}
    >
      {hasLed && (
        <span
          className={`console-btn__led${active ? " is-lit" : ""}`}
          aria-hidden="true"
        />
      )}
      <span className="console-btn__label">{label}</span>
    </button>
  );
};

interface ConfirmConsoleButtonProps {
  label: string;
  tone?: "default" | "danger";
  disabled?: boolean;
  tooltip?: string;
  title: string;
  description: string;
  actionLabel: string;
  onConfirm: () => void;
}

/** ConsoleButton gated behind a confirmation dialog for bulk discards. */
export const ConfirmConsoleButton = ({
  label,
  tone = "default",
  disabled,
  tooltip,
  title,
  description,
  actionLabel,
  onConfirm,
}: ConfirmConsoleButtonProps): ReactElement => {
  const dialog = useImperativeAlertDialog();
  return (
    <>
      <ConsoleButton
        label={label}
        tone={tone}
        disabled={disabled}
        title={tooltip}
        onClick={() =>
          dialog.show({
            title,
            description,
            actionLabel,
            onAction: () => {
              onConfirm();
              dialog.hide();
            },
          })
        }
      />
      {dialog.element}
    </>
  );
};
