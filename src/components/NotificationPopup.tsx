import React, { useEffect } from 'react';
import { Bell, X } from 'lucide-react';

export interface PopupNotificationItem {
  id: string;
  title: string;
  body: string;
  avatarUrl?: string;
  tag?: string;
  badge?: string;
  target?: { type: 'nova' } | { type: 'direct'; chatId: string };
}

interface Props {
  item: PopupNotificationItem | null;
  onOpen: (item: PopupNotificationItem) => void;
  onDismiss: () => void;
}

export const NotificationPopup: React.FC<Props> = ({ item, onOpen, onDismiss }) => {
  useEffect(() => {
    if (!item) return;
    const timer = window.setTimeout(onDismiss, 6000);
    return () => window.clearTimeout(timer);
  }, [item, onDismiss]);

  if (!item) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="pointer-events-none fixed inset-x-0 top-3 z-[80] flex justify-center px-3 sm:inset-x-auto sm:right-4 sm:top-4 sm:justify-end sm:px-0"
    >
      <div className="pointer-events-auto flex w-full max-w-sm items-start gap-3 overflow-hidden rounded-2xl border border-indigo-200/80 bg-white/95 p-3 shadow-2xl shadow-slate-900/15 backdrop-blur-md transition dark:border-indigo-800/60 dark:bg-slate-900/95 dark:shadow-black/40">
        <button
          type="button"
          onClick={() => onOpen(item)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-indigo-700 text-xs font-semibold text-white ring-2 ring-indigo-500/20">
            {item.avatarUrl ? (
              <img
                src={item.avatarUrl}
                alt={item.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                {item.title ? item.title.slice(0, 2).toUpperCase() : <Bell className="h-4 w-4" />}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {item.title}
              </p>
              {item.badge && (
                <span className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                  {item.badge}
                </span>
              )}
            </div>
            <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-600 dark:text-slate-300">
              {item.body || 'Sent you a message'}
            </p>
            <p className="mt-1 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
              Tap to open chat
            </p>
          </div>
        </button>

        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
