import { describe, expect, it } from "vitest";
import {
  altKey,
  formatShortcut,
  isMacPlatform,
  modKey,
  shiftKey,
  shortcutKeys,
} from "./shortcuts";

describe("lib/shortcuts", () => {
  it("detects macOS vs Linux/Windows platforms", () => {
    expect(isMacPlatform("MacIntel")).toBe(true);
    expect(isMacPlatform("macOS")).toBe(true);
    expect(isMacPlatform("Linux x86_64")).toBe(false);
    expect(isMacPlatform("Win32")).toBe(false);
  });

  it("formats compact Mac glyphs and Ctrl/Alt/Shift+ labels on other OSes", () => {
    expect(modKey(true)).toBe("⌘");
    expect(modKey(false)).toBe("Ctrl");
    expect(altKey(true)).toBe("⌥");
    expect(altKey(false)).toBe("Alt");
    expect(shiftKey(true)).toBe("⇧");
    expect(shiftKey(false)).toBe("Shift");

    expect(formatShortcut(["mod", "K"], true)).toBe("⌘K");
    expect(formatShortcut(["mod", "K"], false)).toBe("Ctrl+K");
    expect(formatShortcut(["alt", "shift", "N"], true)).toBe("⌥⇧N");
    expect(formatShortcut(["alt", "shift", "N"], false)).toBe("Alt+Shift+N");
    expect(shortcutKeys(["alt", "1"], false)).toEqual(["Alt", "1"]);
    expect(shortcutKeys(["alt", "1"], true)).toEqual(["⌥", "1"]);
  });
});
