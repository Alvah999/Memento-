import type { CSSProperties } from "react";

type Variant = "stack" | "mark";

type Props = {
  variant?: Variant;
  title?: string;
  className?: string;
  style?: CSSProperties;
  /** Open mark only — defaults to --logo-mark / currentColor. */
  color?: string;
};

/**
 * Official M mark — geometry matches public/brand SVGs exactly.
 * Plate/mark colors via CSS classes + semantic variables from the theme provider.
 * Accent lives on the logo *container* (~15% opacity), not inside this SVG.
 */
export function MementosLogo({
  variant = "stack",
  title = "MEMENTO VIVERE",
  className,
  style,
  color,
}: Props) {
  if (variant === "mark") {
    return (
      <svg
        className={className}
        style={{ color: color || "var(--logo-mark, currentColor)", ...style }}
        width="54"
        height="54"
        viewBox="0 0 54 54"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={title}
      >
        <title>{title}</title>
        <rect className="logo-mark" width="14" height="54" fill="currentColor" />
        <rect className="logo-mark" x="40" width="14" height="54" fill="currentColor" />
        <rect className="logo-mark" x="20" y="20" width="14" height="34" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg
      className={`mementos-logo-stack${className ? ` ${className}` : ""}`}
      style={style}
      width="100"
      height="100"
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      <rect className="logo-plate" width="100" height="100" rx="33.3333" />
      <rect className="logo-mark" x="23.3333" y="23.3333" width="14" height="54" />
      <rect className="logo-mark" x="63.3333" y="23.3333" width="14" height="54" />
      <rect className="logo-mark" x="43.3333" y="43.3333" width="14" height="34" />
    </svg>
  );
}
