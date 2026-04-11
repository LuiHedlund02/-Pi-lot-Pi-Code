import { useCallback, useEffect, useRef, useState, type DependencyList, type RefObject } from "react";

interface UseAutoScrollResult {
  scrollRef: RefObject<HTMLDivElement | null>;
  bottomRef: RefObject<HTMLDivElement | null>;
  isAtBottom: boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
}

export function useAutoScroll(deps: DependencyList = [], resetKey?: unknown): UseAutoScrollResult {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const userScrolledRef = useRef(false);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    userScrolledRef.current = false;
    bottomRef.current?.scrollIntoView({ block: "end", behavior });
  }, []);

  // Reset the user-scrolled flag when the resetKey changes (e.g. switching
  // sessions). Without this, a scroll-up in a previous session would leak
  // across and prevent the next session from auto-scrolling to the bottom.
  useEffect(() => {
    userScrolledRef.current = false;
    setIsAtBottom(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    const target = bottomRef.current;
    if (!target) {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        const atBottom = entry?.isIntersecting ?? false;
        setIsAtBottom(atBottom);
        if (atBottom) {
          userScrolledRef.current = false;
        }
      },
      {
        root: scrollRef.current,
        threshold: 0.1,
      },
    );

    observer.observe(target);

    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }

    const onScroll = () => {
      const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
      setIsAtBottom(atBottom);
      userScrolledRef.current = !atBottom;
    };

    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      container.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (userScrolledRef.current) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      scrollToBottom("auto");
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return {
    scrollRef,
    bottomRef,
    isAtBottom,
    scrollToBottom,
  };
}
