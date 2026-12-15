// Semantic colors keep every workspace surface in sync with the selected theme.
export function getProjectPalette(_darkMode) {
  return {
    bg: "var(--app-bg)", card: "var(--app-surface)", cardAlt: "var(--app-surface-alt)",
    border: "var(--app-border)", text: "var(--app-text)", muted: "var(--app-muted)",
    accent: "var(--app-accent)", accentSoft: "var(--app-accent-soft)",
    buttonText: "var(--app-button-text)", ctaGradient: "var(--app-accent)",
    success: "var(--app-success)", warn: "var(--app-warning)", danger: "var(--app-danger)",
    info: "var(--app-info)", link: "var(--app-link)", progressTrack: "var(--app-track)",
  };
}

export function getProjectUi(palette) {
  return {
    container: {
      width: "min(1680px, 100%)",
      margin: "0 auto",
      padding: "clamp(10px, 1.6vw, 18px)",
    },
    primaryButton: {
      border: "none",
      borderRadius: 10,
      padding: "10px 16px",
      fontSize: 13,
      fontWeight: 600,
      letterSpacing: "-0.005em",
      cursor: "pointer",
      color: palette.buttonText,
      background: palette.ctaGradient,
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      boxShadow: "0 1px 2px rgba(11,12,16,0.16), inset 0 1px 0 rgba(255,255,255,0.16)",
      transition: "transform 140ms ease, opacity 140ms ease",
    },
    secondaryButton: {
      border: `1px solid ${palette.border}`,
      borderRadius: 10,
      padding: "10px 16px",
      fontSize: 13,
      fontWeight: 600,
      letterSpacing: "-0.005em",
      cursor: "pointer",
      color: palette.text,
      background: palette.card,
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      transition: "background 140ms ease, border-color 140ms ease",
    },
    input: {
      width: "100%",
      borderRadius: 10,
      border: `1px solid ${palette.border}`,
      background: palette.cardAlt,
      color: palette.text,
      padding: "11px 14px",
      fontSize: 14,
      fontFamily: "inherit",
      outline: "none",
    },
    twoCol: {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))",
      gap: 10,
    },
    responsiveSplit: {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit,minmax(280px,1fr))",
      gap: 12,
    },
  };
}

export function getUnifiedNavPalette(_darkMode) {
  return {
    navBg: "var(--app-surface)", surface: "var(--app-surface)", subnavBg: "var(--app-surface-alt)",
    surfaceMuted: "var(--app-surface-alt)", brandBadgeBg: "var(--app-accent-soft)",
    brandBadgeBorder: "var(--app-border)", border: "var(--app-border)", borderStrong: "var(--app-border-strong)",
    text: "var(--app-text)", textSubtle: "var(--app-text-subtle)", muted: "var(--app-muted)",
    hover: "var(--app-surface-alt)", active: "var(--app-selected)", accent: "var(--app-accent)",
    accentSoft: "var(--app-accent-soft)", activeBorder: "var(--app-accent)",
    searchBg: "var(--app-surface-alt)", kbdBg: "var(--app-surface)", searchFocusBorder: "var(--app-accent)",
    ctaGradient: "var(--app-accent)", ctaText: "var(--app-button-text)", ctaBorder: "var(--app-accent)",
    ctaIconBg: "transparent", ctaIconBorder: "transparent",
    shadow: "var(--ui-shadow-lg)", panelShadow: "var(--ui-shadow-sm)", itemShadow: "none",
    featureShadow: "none", dropdownShadow: "var(--ui-shadow-lg)", focusGlow: "0 0 0 3px var(--app-accent-soft)",
  };
}
