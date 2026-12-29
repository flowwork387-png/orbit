import { useCallback, useState } from 'react';

export interface NotifyOptions {
  avatarUrl?: string;
  tag?: string;
  target?: { type: 'nova' } | { type: 'direct'; chatId: string };
  url?: string;
  silent?: boolean;
}

function playMessageChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Autoplay policy may block chime until user interacts
  }
}

export function useNotifications() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : 'denied'
  );

  const requestPermission = useCallback(async (): Promise<NotificationPermission> => {
    if (!supported) return 'denied';
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      return result;
    } catch {
      return 'denied';
    }
  }, [supported]);

  const notify = useCallback(
    (title: string, body: string, opts?: NotifyOptions) => {
      if (!opts?.silent) {
        playMessageChime();
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([100, 50, 100]);
          }
        } catch {
          // ignore
        }
      }

      if (!supported || Notification.permission !== 'granted') return;

      const cleanBody = (body || 'Sent you a message').slice(0, 160);
      const targetUrl =
        opts?.url ||
        (opts?.target?.type === 'direct'
          ? `/?open=direct&chatId=${encodeURIComponent(opts.target.chatId)}`
          : '/?open=nova');

      const notifOptions: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
        body: cleanBody,
        icon: opts?.avatarUrl || '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: opts?.tag || `orbit-${title.toLowerCase().replace(/\s+/g, '-')}`,
        renotify: true,
        vibrate: [120, 60, 120],
        data: {
          url: targetUrl,
          target: opts?.target || null,
        },
      };

      // Prefer Service Worker notification so mobile Chrome / Android PWA pop-ups always work!
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then((reg) => {
            if (reg && typeof reg.showNotification === 'function') {
              return reg.showNotification(title, notifOptions);
            }
            new Notification(title, notifOptions);
            return undefined;
          })
          .catch(() => {
            try {
              new Notification(title, notifOptions);
            } catch {
              // Ignore if blocked in restricted iframe
            }
          });
        return;
      }

      try {
        new Notification(title, notifOptions);
      } catch {
        // Ignore if environment disallows Notification constructor
      }
    },
    [supported]
  );

  return { supported, permission, requestPermission, notify };
}
