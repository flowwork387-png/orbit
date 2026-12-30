import { useState } from 'react';
import { disableNetwork, enableNetwork } from 'firebase/firestore';
import { db } from '../lib/firebase';

// Reconnects to the database so any missed messages are fetched again
export function RefreshBar({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      await disableNetwork(db);
    } finally {
      await enableNetwork(db).catch(() => window.alert('Could not reconnect. Check your internet.'));
      setBusy(false);
      window.setTimeout(onDone, 600);
    }
  };
  return (
    <div className="flex shrink-0 justify-center py-1.5">
      <button type="button" disabled={busy} onClick={() => void refresh()}
        className="rounded-full border border-indigo-300 bg-white px-4 py-1.5 text-xs font-medium text-indigo-700 shadow-sm disabled:opacity-50 dark:border-indigo-700 dark:bg-slate-800 dark:text-indigo-200">
        {busy ? 'Loading…' : '↻ Load new messages'}
      </button>
    </div>
  );
}
