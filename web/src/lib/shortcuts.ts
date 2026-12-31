export type ShortcutPart = "mod" | "alt" | "shift" | string;

export function isMacPlatform(platform?: string): boolean {
  if (typeof platform === "string") {
    return /mac|iphone|ipad|ipod/i.test(platform);
  }
  if (typeof navigator === "undefined") return true;
  const uaDataPlatform = (navigator as unknown as { userAgentData?: { platform?: string } })
    .userAgentData?.platform;
  const raw = uaDataPlatform || navigator.platform || navigator.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(raw);
}

export function modKey(isMac = isMacPlatform()): string {
  return isMac ? "⌘" : "Ctrl";
}

export function altKey(isMac = isMacPlatform()): string {
  return isMac ? "⌥" : "Alt";
}

export function shiftKey(isMac = isMacPlatform()): string {
  return isMac ? "⇧" : "Shift";
}

export function shortcutKeys(
  parts: readonly ShortcutPart[],
  isMac = isMacPlatform(),
): string[] {
  return parts.map((p) => {
    if (p === "mod") return modKey(isMac);
    if (p === "alt") return altKey(isMac);
    if (p === "shift") return shiftKey(isMac);
    return p;
  });
}

export function formatShortcut(
  parts: readonly ShortcutPart[],
  isMac = isMacPlatform(),
): string {
  const keys = shortcutKeys(parts, isMac);
  return isMac ? keys.join("") : keys.join("+");
}
