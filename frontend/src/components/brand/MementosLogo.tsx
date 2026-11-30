import type { CSSProperties } from "react";

type Variant = "stack" | "mark";

type Props = {
  variant?: Variant;
  title?: string;
  className?: string;
  style?: CSSProperties;
  /** Used by the open mark (no plate) — defaults to currentColor. */
  color?: string;
};

/** Official MEMENTOS OS “M” mark from brand SVGs. */
export function MementosLogo({
  variant = "stack",
  title = "MEMENTOS OS",
  className,
  style,
  color = "currentColor",
}: Props) {
  if (variant === "mark") {
    return (
      <svg
        className={className}
        style={style}
        width="54"
        height="54"
        viewBox="0 0 54 54"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label={title}
      >
        <title>{title}</title>
        <rect width="14" height="54" fill={color} />
        <rect x="40" width="14" height="54" fill={color} />
        <rect x="20" y="20" width="14" height="34" fill={color} />
      </svg>
    );
  }

  return (
    <svg
      className={className}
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
      <rect width="100" height="100" rx="33.3333" fill="#141414" />
      <rect x="23.3333" y="23.3333" width="14" height="54" fill="white" />
      <rect x="63.3333" y="23.3333" width="14" height="54" fill="white" />
      <rect x="43.3333" y="43.3333" width="14" height="34" fill="white" />
    </svg>
  );
}
