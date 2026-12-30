import type { NovaMessage } from '../types';

export function toMillis(val: unknown): number {
  if (!val) return 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof (val as { toMillis?: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof (val as { seconds?: number }).seconds === 'number') {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function formatTimeGap(elapsedMs: number): string {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 'just now';
  const totalMin = Math.floor(elapsedMs / 60_000);
  if (totalMin < 2) return 'just now';
  if (totalMin < 60) return `${totalMin} minutes`;
  const totalHours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (totalHours < 24) {
    return remMin >= 10 ? `${totalHours} hours ${remMin} minutes` : `${totalHours} hour${totalHours === 1 ? '' : 's'}`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  if (remHours >= 2) {
    return `${days} day${days === 1 ? '' : 's'} ${remHours} hours`;
  }
  return `${days} day${days === 1 ? '' : 's'}`;
}

export interface ChatTimeGap {
  timeGapMinutes: number;
  timeGapLabel: string;
  lastUserMsgLocalTime: string;
  silenceMinutes: number;
  silenceLabel: string;
}

export function computeChatTimeGap(
  messages: NovaMessage[],
  fallbackMs = 0,
  nowMs = Date.now()
): ChatTimeGap {
  let lastUserMs = 0;
  let lastAnyMs = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const ms = toMillis(messages[i].createdAt);
    if (!ms) continue;
    if (!lastAnyMs) lastAnyMs = ms;
    if (messages[i].sender === 'user' && !lastUserMs) {
      lastUserMs = ms;
      break;
    }
  }

  const refUserMs = lastUserMs || fallbackMs;
  const refAnyMs = lastAnyMs || fallbackMs;

  const userGapMs = refUserMs > 0 ? Math.max(0, nowMs - refUserMs) : 0;
  const anyGapMs = refAnyMs > 0 ? Math.max(0, nowMs - refAnyMs) : 0;

  return {
    timeGapMinutes: Math.floor(userGapMs / 60_000),
    timeGapLabel: refUserMs > 0 ? formatTimeGap(userGapMs) : 'first chat',
    lastUserMsgLocalTime:
      refUserMs > 0
        ? new Date(refUserMs).toLocaleString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '',
    silenceMinutes: Math.floor(anyGapMs / 60_000),
    silenceLabel: refAnyMs > 0 ? formatTimeGap(anyGapMs) : 'just started',
  };
}
