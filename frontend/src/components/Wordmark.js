import React from "react";

export default function Wordmark({ width, color, label = "Knoledgr" }) {
  if (label !== "Knoledgr") {
    return <span style={{ color, fontWeight: 750, textTransform: "uppercase", whiteSpace: "nowrap" }}>{label}</span>;
  }

  const artwork = 'url("/logo/knoledgr-wordmark.png") center / contain no-repeat';
  return (
    <span
      role="img"
      aria-label={label}
      style={{
        display: "block",
        flexShrink: 0,
        width,
        aspectRatio: "966 / 140",
        backgroundColor: color,
        mask: artwork,
        WebkitMask: artwork,
      }}
    />
  );
}
