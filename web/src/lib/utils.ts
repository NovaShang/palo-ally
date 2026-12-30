import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function shortPath(path: string): string {
  const p = path.trim();
  for (const root of ["/Users/", "/home/"]) {
    if (p.startsWith(root)) {
      const rest = p.slice(root.length);
      const slash = rest.indexOf("/");
      if (slash < 0) return "~";
      return `~${rest.slice(slash)}`;
    }
  }
  return p;
}

export function workspaceTitle(
  ws: { name: string; memberIds: string[] },
  pals: Array<{ id: string; name: string }>,
): string {
  const trimmed = ws.name.trim();
  if (trimmed) return trimmed;
  const names = ws.memberIds
    .map((id) => pals.find((p) => p.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  if (names.length > 0) return names.slice(0, 3).join(" · ");
  return "未命名工作区";
}
