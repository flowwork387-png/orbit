import { useEffect, useState } from 'react';

interface ViewportRect {
  height: number | null;
  top: number;
  keyboardOpen: boolean;
}

/**
 * Tracks the real visible viewport on mobile phones (especially iOS Safari,
 * Android Chrome, and installed standalone PWAs) so opening the on-screen
 * keyboard never pushes the chat header off-screen or hides the input bar.
 */
export function useVisualViewport(active: boolean): ViewportRect {
  const [rect, setRect] = useState<ViewportRect>({
    height: null,
    top: 0,
    keyboardOpen: false,
  });

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      setRect({ height: null, top: 0, keyboardOpen: false });
      return;
    }

    const mq = window.matchMedia('(max-width: 767px)');
    const vv = window.visualViewport;
    let rafId = 0;

    const update = () => {
      if (!mq.matches || !vv) {
        setRect((prev) =>
          prev.height === null && prev.top === 0 && !prev.keyboardOpen
            ? prev
            : { height: null, top: 0, keyboardOpen: false }
        );
        return;
      }

      const nextHeight = Math.round(vv.height);
      const nextTop = Math.max(0, Math.round(vv.offsetTop));
      const keyboardOpen = window.innerHeight - nextHeight > 120;

      // Reset accidental document scroll caused by mobile browser input focus
      if (keyboardOpen && window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }

      setRect((prev) =>
        prev.height === nextHeight &&
        prev.top === nextTop &&
        prev.keyboardOpen === keyboardOpen
          ? prev
          : { height: nextHeight, top: nextTop, keyboardOpen }
      );
    };

    const scheduleUpdate = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(update);
    };

    update();
    vv?.addEventListener('resize', scheduleUpdate);
    vv?.addEventListener('scroll', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    mq.addEventListener?.('change', scheduleUpdate);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      vv?.removeEventListener('resize', scheduleUpdate);
      vv?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      mq.removeEventListener?.('change', scheduleUpdate);
    };
  }, [active]);

  return rect;
}
