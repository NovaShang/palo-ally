export type ThemePresetId =
  | "magenta"
  | "orchid"
  | "rose"
  | "berry"
  | "blue"
  | "violet"
  | "teal"
  | "orange"
  | "graphite";

export type ColorMode = "light" | "dark";

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  light: string;
  dark: string;
  partner: string;
}

/**
 * Exact 9 assistant theme presets mirrored from
 * ios/App/Sources/Support/AppTheme.swift.
 */
export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: "magenta", name: "洋红", light: "#D156A7", dark: "#E06BB8", partner: "#8B6BFF" },
  { id: "orchid", name: "品红", light: "#A84FD0", dark: "#C27BE6", partner: "#F0609E" },
  { id: "rose", name: "玫红", light: "#DE4A7C", dark: "#EE6E98", partner: "#FFB547" },
  { id: "berry", name: "深洋红", light: "#A3307F", dark: "#C9509F", partner: "#FF7A5C" },
  { id: "blue", name: "蓝", light: "#2F6FE0", dark: "#5B8FF0", partner: "#2FD3C6" },
  { id: "violet", name: "紫", light: "#6E4BD8", dark: "#8E72EA", partner: "#FF6FB5" },
  { id: "teal", name: "青绿", light: "#0F8F84", dark: "#2BB5A6", partner: "#C6E04A" },
  { id: "orange", name: "橙", light: "#EC7355", dark: "#F99073", partner: "#FFC93D" },
  { id: "graphite", name: "石墨", light: "#4A5260", dark: "#7C8697", partner: "#8EC5FF" },
] as const;

export const DEFAULT_THEME_ID: ThemePresetId = "magenta";

export function getThemePreset(id: string | undefined | null): ThemePreset {
  return THEME_PRESETS.find((t) => t.id === id) ?? THEME_PRESETS[0];
}

export function applyThemeToDocument(themeId: ThemePresetId, mode: ColorMode): void {
  if (typeof document === "undefined") return;
  const preset = getThemePreset(themeId);
  const root = document.documentElement;
  root.classList.toggle("dark", mode === "dark");
  root.dataset.theme = preset.id;
  root.style.setProperty("--accent", mode === "dark" ? preset.dark : preset.light);
  root.style.setProperty("--accent-partner", preset.partner);
}
