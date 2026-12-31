import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useStickToBottom, type UseStickToBottomOptions } from "./useStickToBottom";

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  callback: ResizeObserverCallback;
  targets: Element[] = [];
  constructor(cb: ResizeObserverCallback) {
    this.callback = cb;
    MockResizeObserver.instances.push(this);
  }
  observe(el: Element) {
    this.targets.push(el);
  }
  unobserve() {}
  disconnect() {}
  static triggerAll() {
    for (const inst of MockResizeObserver.instances) {
      inst.callback([], inst as unknown as ResizeObserver);
    }
  }
}

function setMetrics(
  el: HTMLElement,
  { scrollHeight, clientHeight, scrollTop = 0 }: { scrollHeight: number; clientHeight: number; scrollTop?: number },
) {
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    get: () => scrollHeight,
  });
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    get: () => clientHeight,
  });
  let current = scrollTop;
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    get: () => current,
    set: (v: number) => {
      current = Math.max(0, v);
    },
  });
}

describe("hooks/useStickToBottom", () => {
  const origRO = globalThis.ResizeObserver;
  const origRAF = globalThis.requestAnimationFrame;
  const origCAF = globalThis.cancelAnimationFrame;
  const origActEnv = (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;

  beforeEach(() => {
    MockResizeObserver.instances = [];
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    };
    globalThis.cancelAnimationFrame = () => {};
  });

  afterEach(() => {
    globalThis.ResizeObserver = origRO;
    globalThis.requestAnimationFrame = origRAF;
    globalThis.cancelAnimationFrame = origCAF;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = origActEnv;
  });

  function mount(initial: UseStickToBottomOptions, initialMetrics = { scrollHeight: 1000, clientHeight: 400, scrollTop: 0 }) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root: Root = createRoot(host);
    let latest!: ReturnType<typeof useStickToBottom>;
    let scrollerEl: HTMLDivElement | null = null;

    function TestComp(props: UseStickToBottomOptions) {
      const api = useStickToBottom(props);
      latest = api;
      return React.createElement(
        "div",
        {
          ref: (node: HTMLDivElement | null) => {
            (api.scrollRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
            if (node && node !== scrollerEl) {
              scrollerEl = node;
              setMetrics(node, initialMetrics);
            }
          },
        },
        React.createElement("div", { ref: api.contentRef }),
      );
    }

    React.act(() => {
      root.render(React.createElement(TestComp, initial));
    });

    return {
      get api() {
        return latest;
      },
      get scroller() {
        return scrollerEl!;
      },
      rerender(next: UseStickToBottomOptions) {
        React.act(() => {
          root.render(React.createElement(TestComp, next));
        });
      },
      cleanup() {
        React.act(() => {
          root.unmount();
        });
        host.remove();
      },
    };
  }

  it("snaps to bottom on initial mount and suppresses false initial onLoadOlder", () => {
    const onLoadOlder = vi.fn();
    const ctx = mount({
      convKey: "palo",
      itemCount: 10,
      firstItemId: "m1",
      lastItemId: "m10",
      hasMoreHistory: true,
      onLoadOlder,
    });
    expect(ctx.scroller.scrollTop).toBe(600);
    expect(ctx.api.isAtBottom).toBe(true);
    expect(ctx.api.showScrollBottom).toBe(false);
    expect(onLoadOlder).not.toHaveBeenCalled();
    ctx.cleanup();
  });

  it("pins to bottom on ResizeObserver growth while sticking, and stops after wheel up", () => {
    const ctx = mount({
      convKey: "palo",
      itemCount: 5,
      firstItemId: "m1",
      lastItemId: "m5",
    });
    expect(ctx.scroller.scrollTop).toBe(600);

    // Content grows (e.g. streaming / Shiki / KaTeX)
    setMetrics(ctx.scroller, { scrollHeight: 1400, clientHeight: 400, scrollTop: 600 });
    React.act(() => MockResizeObserver.triggerAll());
    expect(ctx.scroller.scrollTop).toBe(1000);

    // User scrolls up with wheel
    React.act(() => {
      ctx.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
      ctx.scroller.scrollTop = 200;
      ctx.scroller.dispatchEvent(new Event("scroll"));
    });
    expect(ctx.api.isAtBottom).toBe(false);
    expect(ctx.api.showScrollBottom).toBe(true);

    // Further content growth must NOT yank user back to bottom
    setMetrics(ctx.scroller, { scrollHeight: 1800, clientHeight: 400, scrollTop: 200 });
    React.act(() => MockResizeObserver.triggerAll());
    expect(ctx.scroller.scrollTop).toBe(200);

    // Clicking scrollToBottom re-engages sticking
    React.act(() => ctx.api.scrollToBottom("instant"));
    expect(ctx.scroller.scrollTop).toBe(1400);
    expect(ctx.api.isAtBottom).toBe(true);
    expect(ctx.api.showScrollBottom).toBe(false);

    ctx.cleanup();
  });

  it("snaps to bottom when switching convKey and preserves offset on prepend", () => {
    const ctx = mount({
      convKey: "pal-a",
      itemCount: 5,
      firstItemId: "a1",
      lastItemId: "a5",
    });
    expect(ctx.scroller.scrollTop).toBe(600);

    // User scrolls up to read history in pal-a
    React.act(() => {
      ctx.scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -200 }));
      ctx.scroller.scrollTop = 100;
      ctx.scroller.dispatchEvent(new Event("scroll"));
    });
    expect(ctx.scroller.scrollTop).toBe(100);

    // Prepend 3 older messages (+300px) -> offset shifts by +300px
    setMetrics(ctx.scroller, { scrollHeight: 1300, clientHeight: 400, scrollTop: 100 });
    ctx.rerender({
      convKey: "pal-a",
      itemCount: 8,
      firstItemId: "a-old-1",
      lastItemId: "a5",
    });
    expect(ctx.scroller.scrollTop).toBe(400);

    // Switch conversation -> must snap straight to bottom
    setMetrics(ctx.scroller, { scrollHeight: 1200, clientHeight: 400, scrollTop: 400 });
    ctx.rerender({
      convKey: "pal-b",
      itemCount: 6,
      firstItemId: "b1",
      lastItemId: "b6",
    });
    expect(ctx.scroller.scrollTop).toBe(800);
    expect(ctx.api.isAtBottom).toBe(true);

    ctx.cleanup();
  });

  it("stays pinned to bottom when narrow-split reflow fires scroll before ResizeObserver", () => {
    const ctx = mount(
      {
        convKey: "ws-pane",
        itemCount: 10,
        firstItemId: "m1",
        lastItemId: "m10",
      },
      { scrollHeight: 1600, clientHeight: 600, scrollTop: 0 },
    );
    expect(ctx.scroller.scrollTop).toBe(1000);
    expect(ctx.api.isAtBottom).toBe(true);

    // Simulate viewport shrink / split column collapse where browser clamps scrollTop downward
    // and emits a scroll event BEFORE ResizeObserver fires
    setMetrics(ctx.scroller, { scrollHeight: 1400, clientHeight: 500, scrollTop: 800 });
    React.act(() => {
      ctx.scroller.dispatchEvent(new Event("scroll"));
    });
    expect(ctx.scroller.scrollTop).toBe(900);
    expect(ctx.api.isAtBottom).toBe(true);
    expect(ctx.api.showScrollBottom).toBe(false);

    ctx.cleanup();
  });
});
