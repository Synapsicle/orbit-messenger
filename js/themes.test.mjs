import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CUSTOM_THEME,
  THEME_CATALOG,
  applyTheme,
  normalizeThemeSettings
} from "./themes.mjs";

function relativeLuminance(hexColor) {
  const [red, green, blue] = hexColor.slice(1).match(/.{2}/g)
    .map(channel => parseInt(channel, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(firstColor, secondColor) {
  const first = relativeLuminance(firstColor);
  const second = relativeLuminance(secondColor);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test("normalizes unknown themes and invalid custom colors to safe defaults", () => {
  assert.deepEqual(normalizeThemeSettings("neon", { accent: "red" }), {
    theme: "dark",
    customTheme: { ...DEFAULT_CUSTOM_THEME }
  });
});

test("retains supported themes and valid custom colors", () => {
  const settings = normalizeThemeSettings("custom", {
    ...DEFAULT_CUSTOM_THEME,
    background: "#abcdef"
  });
  assert.equal(settings.theme, "custom");
  assert.equal(settings.customTheme.background, "#abcdef");
  assert.equal(settings.customTheme.accent, DEFAULT_CUSTOM_THEME.accent);
});

test("applies custom colors and clears overrides when switching to a preset", () => {
  const attributes = {};
  const variables = new Map();
  const root = {
    style: {
      removeProperty: key => variables.delete(key),
      setProperty: (key, value) => variables.set(key, value)
    },
    setAttribute: (key, value) => {
      attributes[key] = value;
    }
  };

  applyTheme(root, {
    theme: "custom",
    customTheme: { ...DEFAULT_CUSTOM_THEME, accent: "#123456" }
  });
  assert.equal(attributes["data-theme"], "custom");
  assert.equal(variables.get("--brand"), "#123456");
  assert.equal(variables.get("--brand-text"), "#ffffff");

  applyTheme(root, {
    theme: "custom",
    customTheme: { ...DEFAULT_CUSTOM_THEME, accent: "#ff0088" }
  });
  assert.equal(variables.get("--brand-text"), "#17181c");

  applyTheme(root, { theme: "light" });
  assert.equal(attributes["data-theme"], "light");
  assert.equal(variables.get("--brand-text"), "#ffffff");
  assert.equal(variables.size, 1);
});

test("supports all built-in Orbit theme presets", () => {
  assert.ok(THEME_CATALOG.some(theme => theme.id === "aurora"));
  for (const { id: preset } of THEME_CATALOG) {
    assert.equal(normalizeThemeSettings(preset).theme, preset);
  }
});

test("chooses theme accent text with WCAG AA contrast across built-in palettes", () => {
  const variables = new Map();
  const root = {
    style: {
      removeProperty: key => variables.delete(key),
      setProperty: (key, value) => variables.set(key, value)
    },
    setAttribute() {}
  };

  for (const theme of THEME_CATALOG.filter(item => item.colors)) {
    applyTheme(root, { theme: theme.id });
    assert.ok(
      contrastRatio(theme.colors[3], variables.get("--brand-text")) >= 4.5,
      `${theme.label} accent text should meet WCAG AA contrast`
    );
  }

  const customTheme = { ...DEFAULT_CUSTOM_THEME, accent: "#ff0088" };
  applyTheme(root, { theme: "custom", customTheme });
  assert.ok(contrastRatio(customTheme.accent, variables.get("--brand-text")) >= 4.5);
});
