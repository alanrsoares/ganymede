// The few icons the menus need, drawn on one 16×16 grid in the text colour.
import type { ReactNode } from "react";

/** Draw an icon on the shared grid. An app makes its own icons with this too. */
export const icon = (paths: ReactNode) => (props: { className?: string }) => (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    {paths}
  </svg>
);

export const XIcon = icon(<path d="M4 4l8 8M12 4l-8 8" />);

export const ChevronIcon = icon(<path d="M4 6l4 4 4-4" />);

export const PlayIcon = icon(<path d="M5 3.5v9L12 8z" />);

export const SkipIcon = icon(<path d="M4 3.5v9L10.5 8zM12.5 3.5v9" />);

export const SlidersIcon = icon(
  <path d="M4 2v5M4 11v3M8 2v2M8 8v6M12 2v7M12 13v1M2.5 9h3M6.5 6h3M10.5 11h3" />,
);

export const SearchIcon = icon(
  <path d="M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9zM10.3 10.3L14 14" />,
);
