export const ONLINE_WINDOW_MS = 4 * 60_000; // 4 minutes

export function isUserOnline(lastSeenMs?: number | null): boolean {
  if (!lastSeenMs || !Number.isFinite(lastSeenMs)) return false;
  return Date.now() - lastSeenMs < ONLINE_WINDOW_MS;
}

export function formatLastSeen(lastSeenMs?: number | null): string {
  if (!lastSeenMs || !Number.isFinite(lastSeenMs)) return 'Offline';
  const diffMs = Math.max(0, Date.now() - lastSeenMs);
  if (diffMs < ONLINE_WINDOW_MS) return 'Online';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Last seen ${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `Last seen ${days}d ago`;
}
