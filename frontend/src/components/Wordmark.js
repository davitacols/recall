import React from "react";

/** The editorial wordmark pairs with the product’s decision journal. */
export default function Wordmark({
  size = 18,
  color = "currentColor",
  label = "Knoledgr",
  weight = 400,
  letterSpacing = "-0.03em",
  ariaLabel,
  style,
}) {
  return (
    <span
      role="img"
      aria-label={ariaLabel || label}
      style={{
        display: "inline-block",
        fontFamily:
          'var(--font-editorial, Georgia, serif)',
        fontWeight: weight,
        fontSize: size,
        lineHeight: 0.94,
        letterSpacing,
        color,
        whiteSpace: "nowrap",
        WebkitFontSmoothing: "antialiased",
        ...style,
      }}
    >
      {label}
    </span>
  );
}
