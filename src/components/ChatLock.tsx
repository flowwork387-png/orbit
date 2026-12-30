import { useEffect, useState, type ReactNode } from 'react';
import { signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';

// Per-device chat lock. Only a hash of the PIN is kept, in this browser.
const keyFor = (chat: string) => `orbit-lock-${auth.currentUser?.uid}-${chat}`;
async function hash(pin: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`orbit:${pin}`));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function manageChatLock(chat: string): Promise<void> {
  const key = keyFor(chat);
  const old = localStorage.getItem(key);
  if (old) {
    const pin = window.prompt('Enter current PIN to remove the lock');
    if (pin === null) return;
    if ((await hash(pin)) !== old) return window.alert('Wrong PIN.');
    localStorage.removeItem(key);
    return window.alert('Chat lock removed.');
  }
  const pin = window.prompt('Choose a 4 to 8 digit PIN');
  if (pin === null) return;
  if (!/^\d{4,8}$/.test(pin)) return window.alert('PIN must be 4 to 8 digits.');
  if (window.prompt('Enter the PIN again') !== pin) return window.alert('PINs do not match.');
  localStorage.setItem(key, await hash(pin));
  window.alert('Chat locked. It will ask for the PIN next time you open it.');
}

export function ChatLock({ chat, onBack, children }: { chat: string; onBack: () => void; children: ReactNode }) {
  const [locked, setLocked] = useState(() => Boolean(localStorage.getItem(keyFor(chat))));
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const relock = () => {
      if (document.hidden && localStorage.getItem(keyFor(chat))) setLocked(true);
    };
    document.addEventListener('visibilitychange', relock);
    return () => document.removeEventListener('visibilitychange', relock);
  }, [chat]);

  if (!locked) return <>{children}</>;
  const unlock = async () => {
    if ((await hash(pin)) === localStorage.getItem(keyFor(chat))) setLocked(false);
    else setError('Wrong PIN.');
    setPin('');
  };
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-slate-800 dark:text-slate-100">
      <p className="text-lg font-semibold">This chat is locked</p>
      <input type="password" inputMode="numeric" value={pin} placeholder="PIN" onChange={(e) => setPin(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && void unlock()}
        className="w-48 rounded-xl border border-slate-300 bg-transparent px-4 py-3 text-center dark:border-slate-700" />
      <button type="button" onClick={() => void unlock()} className="w-48 rounded-xl bg-indigo-600 py-3 font-medium text-white">Unlock</button>
      <button type="button" onClick={onBack} className="text-sm opacity-70">Back</button>
      <button type="button" className="text-xs opacity-60" onClick={() => {
        if (!window.confirm('Forgot PIN? You will be signed out and the lock removed.')) return;
        const key = keyFor(chat);
        void signOut(auth).then(() => localStorage.removeItem(key));
      }}>Forgot PIN</button>
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
