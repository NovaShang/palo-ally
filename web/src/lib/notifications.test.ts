import { describe, expect, it, vi } from "vitest";
import {
  dispatchDesktopNotification,
  formatDocumentTitle,
  resetNotifiedKeys,
} from "./notifications";

describe("lib/notifications", () => {
  it("formats document title with optional unread count", () => {
    expect(
      formatDocumentTitle({ assistantName: "Palo", hostName: "Mac", unreadCount: 0 }),
    ).toBe("Palo · Mac");
    expect(
      formatDocumentTitle({ assistantName: "Palo", hostName: "Mac", unreadCount: 4 }),
    ).toBe("(4) Palo · Mac");
  });

  it("deduplicates and gates desktop notifications", () => {
    resetNotifiedKeys();
    const created: Array<{ title: string; body?: string; onclick: (() => void) | null }> = [];
    const factory = (title: string, options: NotificationOptions) => {
      const entry = {
        title,
        body: options.body,
        onclick: null as (() => void) | null,
        close: vi.fn(),
      };
      created.push(entry);
      return entry;
    };

    // Disabled -> blocked
    expect(
      dispatchDesktopNotification({
        enabled: false,
        key: "approval:a1",
        title: "t",
        body: "b",
        isHidden: true,
        permission: "granted",
        createNotification: factory,
      }),
    ).toBe(false);

    // Visible tab -> blocked
    expect(
      dispatchDesktopNotification({
        enabled: true,
        key: "approval:a1",
        title: "t",
        body: "b",
        isHidden: false,
        permission: "granted",
        createNotification: factory,
      }),
    ).toBe(false);

    // Hidden + enabled + granted -> sent once
    const onClick = vi.fn();
    expect(
      dispatchDesktopNotification({
        enabled: true,
        key: "approval:a1",
        title: "Approval",
        body: "Run command",
        isHidden: true,
        permission: "granted",
        onClick,
        createNotification: factory,
      }),
    ).toBe(true);
    expect(created).toHaveLength(1);
    expect(created[0].title).toBe("Approval");

    // Duplicate key -> skipped
    expect(
      dispatchDesktopNotification({
        enabled: true,
        key: "approval:a1",
        title: "Approval",
        body: "Run command",
        isHidden: true,
        permission: "granted",
        createNotification: factory,
      }),
    ).toBe(false);
    expect(created).toHaveLength(1);
  });
});
