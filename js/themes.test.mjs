import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_CUSTOM_THEME,
  applyTheme,
  normalizeThemeSettings
} from "./themes.mjs";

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

  applyTheme(root, { theme: "light" });
  assert.equal(attributes["data-theme"], "light");
  assert.equal(variables.size, 0);
});

test("supports all built-in Orbit theme presets", () => {
  for (const preset of ["dark", "light", "midnight", "sunset", "forest", "ocean", "sakura", "custom"]) {
    assert.equal(normalizeThemeSettings(preset).theme, preset);
  }
});
