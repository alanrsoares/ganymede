import { ELDER_SIGN } from "~/render/elder-sign";

/** The sign that keeps them out, in the colour of the text round it. */
export const ElderSign = ({ className }: { className: string }) => (
  <svg
    viewBox="-880 -720 1760 1520"
    className={className}
    fill="currentColor"
    fillRule="evenodd"
    aria-hidden="true"
  >
    <path d={ELDER_SIGN} />
  </svg>
);
