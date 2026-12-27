export const THEME_PRESETS = ["dark", "light", "midnight", "sunset", "forest", "ocean", "sakura", "custom"];

export const DEFAULT_CUSTOM_THEME = Object.freeze({
  background: "#1e1f22",
  sidebar: "#2b2d31",
  panel: "#313338",
  accent: "#5865f2",
  text: "#dbdee1"
});

const THEME_VARIABLES = [
  "--bg-tertiary",
  "--bg-secondary",
  "--bg-secondary-alt",
  "--bg-primary",
  "--bg-floating",
  "--bg-input",
  "--bg-input-deep",
  "--line",
  "--line-strong",
  "--text-normal",
  "--text-strong",
  "--text-muted",
  "--text-faint",
  "--brand",
  "--brand-hover",
  "--brand-soft"
];

export function normalizeThemeSettings(theme, customTheme = {}) {
  const selectedTheme = THEME_PRESETS.includes(theme) ? theme : "dark";
  const colors = {};
  for (const [key, fallback] of Object.entries(DEFAULT_CUSTOM_THEME)) {
    const value = customTheme?.[key];
    colors[key] = typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  }
  return { theme: selectedTheme, customTheme: colors };
}

export function applyTheme(root, settings) {
  const { theme, customTheme } = normalizeThemeSettings(
    settings?.theme,
    settings?.customTheme
  );
  root.setAttribute("data-theme", theme);
  for (const variable of THEME_VARIABLES) root.style.removeProperty(variable);

  if (theme === "custom") {
    const color = key => customTheme[key];
    const overrides = {
      "--bg-tertiary": color("background"),
      "--bg-secondary": color("sidebar"),
      "--bg-secondary-alt": `color-mix(in srgb, ${color("sidebar")} 78%, ${color("background")})`,
      "--bg-primary": color("panel"),
      "--bg-floating": `color-mix(in srgb, ${color("background")} 82%, #000000)`,
      "--bg-input": `color-mix(in srgb, ${color("panel")} 84%, ${color("text")})`,
      "--bg-input-deep": color("background"),
      "--line": `color-mix(in srgb, ${color("text")} 7%, transparent)`,
      "--line-strong": `color-mix(in srgb, ${color("text")} 14%, transparent)`,
      "--text-normal": color("text"),
      "--text-strong": color("text"),
      "--text-muted": `color-mix(in srgb, ${color("text")} 68%, ${color("background")})`,
      "--text-faint": `color-mix(in srgb, ${color("text")} 48%, ${color("background")})`,
      "--brand": color("accent"),
      "--brand-hover": `color-mix(in srgb, ${color("accent")} 82%, #000000)`,
      "--brand-soft": `color-mix(in srgb, ${color("accent")} 24%, transparent)`
    };
    for (const [variable, value] of Object.entries(overrides)) root.style.setProperty(variable, value);
  }
  return { theme, customTheme };
}
