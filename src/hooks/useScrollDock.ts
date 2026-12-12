import { useEffect, useRef, useState } from 'react';

/**
 * Decides whether the bottom dock should shrink while the page is scrolled.
 * Shrinks after scrolling down past `minY`; grows back on any real scroll up or near the top.
 * Small movements (jitter, momentum) keep the current state so the dock does not flicker.
 */
export function nextDockCompact(prev: boolean, y: number, lastY: number): boolean {
  if (y <= 80) return false;
  const delta = y - lastY;
  if (delta > 14 && y > 160) return true;
  if (delta < -14) return false;
  return prev;
}

export function useScrollDock(enabled: boolean, resetKey: unknown): boolean {
  const [compact, setCompact] = useState(false);
  const lastYRef = useRef(0);
  const compactRef = useRef(false);

  useEffect(() => {
    compactRef.current = false;
    setCompact(false);
    lastYRef.current = typeof window === 'undefined' ? 0 : window.scrollY;
  }, [resetKey]);

  useEffect(() => {
    if (!enabled) {
      compactRef.current = false;
      setCompact(false);
      return;
    }
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const y = Math.max(0, window.scrollY);
        const next = nextDockCompact(compactRef.current, y, lastYRef.current);
        // Only move the reference point when the direction decision was made, so slow scrolls still add up.
        if (Math.abs(y - lastYRef.current) > 14 || y <= 80) lastYRef.current = y;
        if (next !== compactRef.current) {
          compactRef.current = next;
          setCompact(next);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return enabled && compact;
}
