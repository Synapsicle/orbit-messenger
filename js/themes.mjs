export const THEME_CATALOG = [
  { id: "dark", label: "Orbit Dark", description: "The familiar Orbit palette.", colors: ["#1e1f22", "#2b2d31", "#313338", "#5865f2"] },
  { id: "light", label: "Light", description: "A clear, bright workspace.", colors: ["#e3e5e8", "#f2f3f5", "#ffffff", "#5865f2"] },
  { id: "midnight", label: "Midnight", description: "Deep navy with cool blue accents.", colors: ["#0b1020", "#111a2e", "#17233a", "#7c9bff"] },
  { id: "aurora", label: "Aurora", description: "Night-sky tones with a mint glow.", colors: ["#12101f", "#1a1730", "#211c3a", "#71e0c1"] },
  { id: "sunset", label: "Sunset", description: "Warm, dusky reds and coral.", colors: ["#1f1419", "#2b1b22", "#342129", "#ff7a59"] },
  { id: "forest", label: "Forest", description: "Quiet greens inspired by the woods.", colors: ["#0f1915", "#15241e", "#1b2e26", "#3dd68c"] },
  { id: "ocean", label: "Ocean", description: "Cool teal and deep-water blues.", colors: ["#0c171d", "#12232b", "#182e38", "#22b8cf"] },
  { id: "sakura", label: "Sakura", description: "Soft blossoms with a rose accent.", colors: ["#f3e4eb", "#fbf1f5", "#fffafc", "#d63384"] },
  { id: "custom", label: "Custom", description: "Build a palette with your own colors.", colors: null }
];

export const THEME_PRESETS = THEME_CATALOG.map(({ id }) => id);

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
  "--brand-soft",
  "--brand-text"
];

function relativeLuminance(hexColor) {
  const channels = hexColor.slice(1).match(/.{2}/g).map(channel => parseInt(channel, 16) / 255);
  const [red, green, blue] = channels.map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(firstColor, secondColor) {
  const first = relativeLuminance(firstColor);
  const second = relativeLuminance(secondColor);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function contrastTextColor(backgroundColor) {
  const light = "#ffffff";
  const dark = "#17181c";
  return contrastRatio(light, backgroundColor) >= contrastRatio(dark, backgroundColor) ? light : dark;
}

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
  const presetAccent = THEME_CATALOG.find(item => item.id === theme)?.colors?.[3];
  const accent = theme === "custom" ? customTheme.accent : presetAccent;
  root.style.setProperty("--brand-text", contrastTextColor(accent));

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
