import * as React from "react";

export interface UseStickToBottomOptions {
  convKey: string;
  itemCount: number;
  firstItemId: string | null;
  lastItemId: string | null;
  /** When non-null (e.g. search highlight jump), pinning to bottom is paused. */
  scrollLockKey?: string | null;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadOlder?: () => void;
  bottomThreshold?: number;
}

export interface UseStickToBottomResult {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  isAtBottom: boolean;
  showScrollBottom: boolean;
  scrollToBottom: (behavior?: "instant" | "smooth") => void;
}

/**
 * Industry-standard stick-to-bottom state machine for AI chat viewports
 * (mirrors `use-stick-to-bottom` / ChatGPT Web / Vercel AI Chatbot):
 *
 * - Immediately snaps to bottom on initial mount, conversation switch, and
 *   0 → N async hydration (never smooth-animates from top).
 * - Pins instantly to bottom via ResizeObserver whenever content grows
 *   (streaming tokens, Shiki highlighting, KaTeX, images, cards, font resize)
 *   or when the scroll viewport resizes (split-pane drag, sidebar toggle).
 * - Disengages immediately on explicit user scroll-up (`wheel` deltaY < 0,
 *   upward `scroll`, or upward navigation keys) and never yanks the user back
 *   until they scroll within `bottomThreshold` or click "回到底部".
 * - Preserves reading offset when older history messages prepend at the top,
 *   and suppresses false auto-pagination during initial mount.
 */
export function useStickToBottom({
  convKey,
  itemCount,
  firstItemId,
  lastItemId,
  scrollLockKey = null,
  hasMoreHistory = false,
  loadingHistory = false,
  onLoadOlder,
  bottomThreshold = 40,
}: UseStickToBottomOptions): UseStickToBottomResult {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const isStickingRef = React.useRef(true);
  const canAutoLoadOlderRef = React.useRef(false);
  const programmaticUntilRef = React.useRef(0);
  const lastScrollTopRef = React.useRef(0);
  const showBtnRef = React.useRef(false);
  const prevMetaRef = React.useRef<{
    convKey: string | null;
    firstId: string | null;
    lastId: string | null;
    count: number;
    scrollHeight: number;
  }>({
    convKey: null,
    firstId: null,
    lastId: null,
    count: 0,
    scrollHeight: 0,
  });
  const lastGeometryRef = React.useRef({
    clientWidth: 0,
    clientHeight: 0,
    scrollHeight: 0,
  });

  const [isAtBottom, setIsAtBottom] = React.useState(true);
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);

  // Keep latest callbacks/flags accessible to ResizeObserver & listeners
  const latestRef = React.useRef({
    scrollLockKey,
    hasMoreHistory,
    loadingHistory,
    onLoadOlder,
    bottomThreshold,
  });
  latestRef.current = {
    scrollLockKey,
    hasMoreHistory,
    loadingHistory,
    onLoadOlder,
    bottomThreshold,
  };

  const setShowButton = React.useCallback((next: boolean) => {
    if (showBtnRef.current !== next) {
      showBtnRef.current = next;
      setShowScrollBottom(next);
    }
    setIsAtBottom((prev) => (prev === !next ? prev : !next));
  }, []);

  const snapToBottom = React.useCallback(
    (scroller: HTMLElement, guardMs = 120) => {
      programmaticUntilRef.current = Math.max(
        programmaticUntilRef.current,
        Date.now() + guardMs,
      );
      const target = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = target;
      lastScrollTopRef.current = scroller.scrollTop;
      lastGeometryRef.current = {
        clientWidth: scroller.clientWidth,
        clientHeight: scroller.clientHeight,
        scrollHeight: scroller.scrollHeight,
      };
      setShowButton(false);
    },
    [setShowButton],
  );

  const updateButtonFromScroller = React.useCallback(
    (scroller: HTMLElement) => {
      const dist = Math.max(
        0,
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
      );
      const canScroll = scroller.scrollHeight - scroller.clientHeight > 4;
      const show = canScroll && dist > latestRef.current.bottomThreshold;
      setShowButton(show);
      return dist;
    },
    [setShowButton],
  );

  const scrollToBottom = React.useCallback(
    (behavior: "instant" | "smooth" = "smooth") => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      isStickingRef.current = true;
      setShowButton(false);
      if (behavior === "instant") {
        snapToBottom(scroller, 120);
        return;
      }
      programmaticUntilRef.current = Date.now() + 600;
      const target = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (typeof scroller.scrollTo === "function") {
        scroller.scrollTo({ top: target, behavior: "smooth" });
      } else {
        scroller.scrollTop = target;
      }
      lastScrollTopRef.current = target;
    },
    [setShowButton, snapToBottom],
  );

  // Pause sticking when jumping to a searched/highlighted message
  React.useEffect(() => {
    if (scrollLockKey) {
      isStickingRef.current = false;
      programmaticUntilRef.current = 0;
    }
  }, [scrollLockKey]);

  // Synchronous layout effect for mount, convKey switch, 0->N hydration, prepend, and append
  React.useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const prev = prevMetaRef.current;
    const switched = prev.convKey !== convKey;
    let rafId: number | null = null;

    if (switched) {
      isStickingRef.current = true;
      canAutoLoadOlderRef.current = false;
      if (scroller && !scrollLockKey) {
        snapToBottom(scroller, 200);
      } else {
        setShowButton(false);
      }
      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(() => {
          if (scroller && isStickingRef.current && !latestRef.current.scrollLockKey) {
            snapToBottom(scroller, 120);
          }
          canAutoLoadOlderRef.current = true;
        });
      } else {
        canAutoLoadOlderRef.current = true;
      }
    } else if (scroller) {
      if (prev.count === 0 && itemCount > 0 && !scrollLockKey) {
        // Initial async hydration (0 -> N messages)
        isStickingRef.current = true;
        snapToBottom(scroller, 200);
      } else if (itemCount > prev.count && prev.count > 0) {
        const prepended =
          firstItemId !== prev.firstId && lastItemId === prev.lastId;
        if (prepended) {
          const delta = scroller.scrollHeight - prev.scrollHeight;
          if (delta > 0) {
            programmaticUntilRef.current = Date.now() + 120;
            scroller.scrollTop += delta;
            lastScrollTopRef.current = scroller.scrollTop;
          }
          updateButtonFromScroller(scroller);
        } else if (isStickingRef.current && !scrollLockKey) {
          snapToBottom(scroller, 120);
        } else {
          updateButtonFromScroller(scroller);
        }
      } else if (isStickingRef.current && !scrollLockKey) {
        snapToBottom(scroller, 100);
      }
    }

    prevMetaRef.current = {
      convKey,
      firstId: firstItemId,
      lastId: lastItemId,
      count: itemCount,
      scrollHeight: scroller?.scrollHeight ?? 0,
    };

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
      }
    };
  }, [
    convKey,
    firstItemId,
    itemCount,
    lastItemId,
    scrollLockKey,
    setShowButton,
    snapToBottom,
    updateButtonFromScroller,
  ]);

  // ResizeObserver on both scroller and inner content wrapper
  React.useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;

    lastGeometryRef.current = {
      clientWidth: scroller.clientWidth,
      clientHeight: scroller.clientHeight,
      scrollHeight: scroller.scrollHeight,
    };

    const handleResize = () => {
      if (isStickingRef.current && !latestRef.current.scrollLockKey) {
        snapToBottom(scroller, 120);
      } else {
        updateButtonFromScroller(scroller);
      }
      prevMetaRef.current.scrollHeight = scroller.scrollHeight;
      lastGeometryRef.current = {
        clientWidth: scroller.clientWidth,
        clientHeight: scroller.clientHeight,
        scrollHeight: scroller.scrollHeight,
      };
    };

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(handleResize);
      ro.observe(scroller);
      if (contentRef.current) ro.observe(contentRef.current);
    }

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        isStickingRef.current = false;
        programmaticUntilRef.current = 0;
        updateButtonFromScroller(scroller);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Home") {
        isStickingRef.current = false;
        programmaticUntilRef.current = 0;
      }
    };

    const onScroll = () => {
      const geo = lastGeometryRef.current;
      const geoChanged =
        scroller.clientWidth !== geo.clientWidth ||
        scroller.clientHeight !== geo.clientHeight ||
        scroller.scrollHeight !== geo.scrollHeight;
      if (geoChanged) {
        lastGeometryRef.current = {
          clientWidth: scroller.clientWidth,
          clientHeight: scroller.clientHeight,
          scrollHeight: scroller.scrollHeight,
        };
        if (isStickingRef.current && !latestRef.current.scrollLockKey) {
          snapToBottom(scroller, 120);
          return;
        }
      }

      const dist = Math.max(
        0,
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
      );
      const prevTop = lastScrollTopRef.current;
      const now = Date.now();
      const inProgrammatic = now < programmaticUntilRef.current;

      if (dist <= latestRef.current.bottomThreshold) {
        isStickingRef.current = true;
        setShowButton(false);
      } else if (!inProgrammatic && scroller.scrollTop < prevTop - 2) {
        isStickingRef.current = false;
        setShowButton(true);
      } else if (!isStickingRef.current) {
        setShowButton(true);
      }

      lastScrollTopRef.current = scroller.scrollTop;

      const { hasMoreHistory: more, loadingHistory: loading, onLoadOlder: load } =
        latestRef.current;
      if (
        canAutoLoadOlderRef.current &&
        !isStickingRef.current &&
        scroller.scrollTop < 64 &&
        more &&
        !loading &&
        load
      ) {
        load();
      }
    };

    scroller.addEventListener("wheel", onWheel, { passive: true });
    scroller.addEventListener("keydown", onKeyDown, { passive: true });
    scroller.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      ro?.disconnect();
      scroller.removeEventListener("wheel", onWheel);
      scroller.removeEventListener("keydown", onKeyDown);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [convKey, setShowButton, snapToBottom, updateButtonFromScroller]);

  return {
    scrollRef,
    contentRef,
    isAtBottom,
    showScrollBottom,
    scrollToBottom,
  };
}
