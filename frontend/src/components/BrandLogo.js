import React from "react";
import Wordmark from "./Wordmark";

const tones = {
  neutral: "var(--public-ink, #171717)",
  warm: "var(--app-text, #171717)",
  blue: "var(--app-text, #171717)",
  blueLight: "#f8fafc",
  dark: "var(--app-text)",
  light: "#f7f2e8",
};

const wordmarkWidths = { sm: 108, md: 127, lg: 154 };
const letterSizes = { sm: 24, md: 29, lg: 34 };
const letterArtwork = 'url("/logo/knoledgr-letter-k.png") center / contain no-repeat';

function BrandMark({ size, color, label }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        width: size,
        height: size,
        display: "block",
        flexShrink: 0,
        backgroundColor: color,
        mask: letterArtwork,
        WebkitMask: letterArtwork,
      }}
    />
  );
}

export default function BrandLogo({
  size = "md",
  tone = "warm",
  showText = true,
  label = "Knoledgr",
  // textWeight retained for backward compat; ignored by Wordmark.
  // eslint-disable-next-line no-unused-vars
  textWeight,
  style,
  downloadUrl,
  downloadName,
  title,
}) {
  const color = tones[tone] || tones.warm;
  const width = typeof size === "number" ? size : wordmarkWidths[size] || wordmarkWidths.md;
  const letterSize = typeof size === "number" ? size : letterSizes[size] || letterSizes.md;
  const content = (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        minWidth: 0,
        ...style,
      }}
    >
      {showText ? (
        <Wordmark width={width} color={color} label={label} />
      ) : (
        <BrandMark size={letterSize} color={color} label={label} />
      )}
    </span>
  );

  if (downloadUrl) {
    return (
      <a
        href={downloadUrl}
        download={downloadName}
        title={title || "Download Knoledgr logo"}
        style={{
          display: "inline-flex",
          textDecoration: "none",
          cursor: "pointer",
        }}
        aria-label={title || "Download Knoledgr logo"}
      >
        {content}
      </a>
    );
  }

  return content;
}
