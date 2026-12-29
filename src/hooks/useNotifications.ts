import { useCallback, useState } from 'react';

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
    (title: string, body: string) => {
      if (!supported || Notification.permission !== 'granted') return;
      try {
        new Notification(title, {
          body: body.slice(0, 140),
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        });
      } catch {
        // Ignore if environment disallows Notification constructor
      }
    },
    [supported]
  );

  return { supported, permission, requestPermission, notify };
}
