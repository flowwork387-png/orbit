import { doc, getDoc, setDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from './firebase';

export async function enablePush(): Promise<string> {
  const user = auth.currentUser;
  if (!user || !('PushManager' in window)) return 'This browser does not support notifications.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Notifications are blocked in your browser settings.';
  const { key } = await (await fetch('/api/push/key')).json();
  if (!key) return 'Notifications are not set up on the server yet.';
  const reg = await navigator.serviceWorker.ready;
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
  await setDoc(doc(db, 'pushSubs', user.uid), { sub: JSON.stringify(sub) });
  return 'Notifications are on.';
}

export async function sendPush(toUid: string, title: string, body: string): Promise<void> {
  const snap = await getDoc(doc(db, 'pushSubs', toUid));
  const token = await auth.currentUser?.getIdToken();
  if (!snap.exists() || !token) return;
  await fetch('/api/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, sub: snap.data().sub, title, body }),
  });
}

// Re-register quietly on each visit once permission has been given
onAuthStateChanged(auth, (user) => {
  if (user && 'Notification' in window && Notification.permission === 'granted') void enablePush().catch(() => {});
});
