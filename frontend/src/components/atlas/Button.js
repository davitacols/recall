import React from "react";

export default function Button({
  children,
  appearance = "default",
  size = "md",
  iconBefore,
  iconAfter,
  isLoading = false,
  isDisabled = false,
  disabled = false,
  type = "button",
  className = "",
  fullWidth = false,
  style,
  ...rest
}) {
  const sizeClass = size === "sm" ? "atlas-btn--sm" : size === "lg" ? "atlas-btn--lg" : "";

  return (
    <button
      {...rest}
      type={type}
      aria-busy={isLoading || undefined}
      disabled={disabled || isDisabled || isLoading}
      className={["atlas-btn", `atlas-btn--${appearance}`, sizeClass, className].filter(Boolean).join(" ")}
      style={{ width: fullWidth ? "100%" : undefined, ...style }}
    >
      {isLoading ? (
        <span className="atlas-btn-spinner" aria-hidden="true" />
      ) : iconBefore ? (
        <span className="atlas-btn-icon" aria-hidden="true">{iconBefore}</span>
      ) : null}
      {children}
      {iconAfter && <span className="atlas-btn-icon" aria-hidden="true">{iconAfter}</span>}
    </button>
  );
}
