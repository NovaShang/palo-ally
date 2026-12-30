export interface DocumentTitleOptions {
  assistantName: string;
  hostName: string;
  unreadCount: number;
}

export function formatDocumentTitle({
  assistantName,
  hostName,
  unreadCount,
}: DocumentTitleOptions): string {
  const base = hostName ? `${assistantName} · ${hostName}` : assistantName;
  return unreadCount > 0 ? `(${unreadCount}) ${base}` : base;
}

export type DesktopNotificationPermission = NotificationPermission | "unsupported";

export function getNotificationPermission(): DesktopNotificationPermission {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export interface DispatchNotificationOptions {
  enabled: boolean;
  key: string;
  title: string;
  body: string;
  onClick?: () => void;
  isHidden?: boolean;
  permission?: DesktopNotificationPermission;
  createNotification?: (
    title: string,
    options: NotificationOptions,
  ) => { onclick: ((ev: Event) => unknown) | null; close?: () => void };
}

const notifiedKeys = new Set<string>();
const MAX_NOTIFIED_KEYS = 400;

export function resetNotifiedKeys(): void {
  notifiedKeys.clear();
}

/**
 * Fires a deduplicated desktop notification when the tab is hidden and
 * notifications are enabled & permitted.
 */
export function dispatchDesktopNotification(
  opts: DispatchNotificationOptions,
): boolean {
  if (!opts.enabled) return false;
  const hidden =
    opts.isHidden ??
    (typeof document !== "undefined" ? document.hidden : false);
  if (!hidden) return false;
  const perm = opts.permission ?? getNotificationPermission();
  if (perm !== "granted") return false;
  if (notifiedKeys.has(opts.key)) return false;

  notifiedKeys.add(opts.key);
  if (notifiedKeys.size > MAX_NOTIFIED_KEYS) {
    const oldest = notifiedKeys.values().next().value;
    if (oldest) notifiedKeys.delete(oldest);
  }

  const factory =
    opts.createNotification ??
    ((title: string, options: NotificationOptions) =>
      new Notification(title, options));

  try {
    const n = factory(opts.title, {
      body: opts.body,
      tag: opts.key,
    });
    if (opts.onClick) {
      n.onclick = () => {
        if (typeof window !== "undefined") window.focus();
        opts.onClick?.();
        n.close?.();
      };
    }
    return true;
  } catch {
    return false;
  }
}
