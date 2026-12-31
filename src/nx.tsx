import { useState } from 'react';
import { auth, db } from './lib/firebase';
import { collection, deleteDoc, serverTimestamp, doc, getDocs, query, updateDoc, where, writeBatch } from 'firebase/firestore';

const raw = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : '';
  if (!/^\/api\/(nova|media\/upload|auth\/set-credentials)/.test(url)) return raw(input, init);
  const headers = new Headers(init?.headers);
  if (auth.currentUser && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${await auth.currentUser.getIdToken()}`);
  return raw(input, { ...init, headers });
};

const box = 'fixed z-[60] w-64 space-y-2 rounded-xl border bg-white p-3 text-sm text-slate-900 shadow-xl';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

const TAG = /\n?\[REPLY emoji=(\w+) length=(\w+) mood=(\w+)\]/;

async function wipe(path: string) {
  const docs = (await getDocs(collection(db, path))).docs;
  for (let i = 0; i < docs.length; i += 400) {
    const b = writeBatch(db);
    docs.slice(i, i + 400).forEach(d => b.delete(d.ref));
    await b.commit();
  }
}

export function Records({ uid, name, msgs, guidance, paused, onGuidance }: { uid?: string; name?: string; msgs: any[]; guidance: string; paused?: boolean; onGuidance: (v: string) => void }) {
  const [chats, setChats] = useState<any[]>([]);
  const run = async (job: () => Promise<unknown>, ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    try { await job(); } catch (e) { window.alert(`Nahi ho saka: ${(e as Error).message}`); }
  };
  const loadChats = () => run(async () => setChats((await getDocs(query(collection(db, 'directChats'), where('participants', 'array-contains', uid)))).docs));
  const [, emoji = 'on', length = 'normal', mood = 'friendly'] = TAG.exec(guidance) || [];
  const setReply = (k: string, v: string) => {
    const p = { emoji, length, mood, [k]: v };
    const next = `${guidance.replace(TAG, '')}\n[REPLY emoji=${p.emoji} length=${p.length} mood=${p.mood}]`;
    run(async () => { await updateDoc(doc(db, 'users', uid!), { adminGuidance: next, updatedAt: serverTimestamp() }); onGuidance(next); });
  };
  const pick = (k: string, value: string, options: string[]) => <select value={value} onChange={e => setReply(k, e.target.value)}>{options.map(o => <option key={o}>{o}</option>)}</select>;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const rows = msgs.map(m => ({ id: m.id as string, d: m.createdAt?.toDate?.() as Date | undefined, who: m.sender, text: String(m.text || m.mediaName || '') }))
    .filter(r => r.text.toLowerCase().includes(q.toLowerCase()) && (!from || (r.d && r.d >= new Date(from))) && (!to || (r.d && r.d <= new Date(to))));
  const save = (ext: 'xls' | 'doc') => {
    const html = `<html><head><meta charset="utf-8"></head><body><h3>${esc(name)}</h3><table border="1"><tr><th>Date / time</th><th>From</th><th>Message</th></tr>${rows.map(r => `<tr><td>${esc(r.d?.toLocaleString())}</td><td>${esc(r.who)}</td><td style="mso-number-format:'\\@'">${esc(r.text)}</td></tr>`).join('')}</table></body></html>`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff', html]));
    a.download = `orbit-${name || 'chat'}.${ext}`;
    a.click();
  };
  if (!name) return null;
  return (<>
    <button onClick={() => setOpen(!open)} className="fixed bottom-4 right-4 z-[60] rounded-full bg-emerald-600 px-4 py-2 text-sm text-white">Chat control</button>
    {open && <div className={`${box} bottom-16 right-4 !w-80 max-h-[75vh] overflow-auto`}>
      <b>Reply setup: {name}</b>
      <p>Emoji {pick('emoji', emoji, ['on', 'off'])} Lambai {pick('length', length, ['short', 'normal', 'detailed'])}</p>
      <p>Mood {pick('mood', mood, ['friendly', 'professional', 'funny', 'serious'])}</p>
      <label className="block"><input type="checkbox" checked={!!paused} onChange={e => { const v = e.target.checked; run(() => updateDoc(doc(db, 'users', uid!), { repliesPaused: v, updatedAt: serverTimestamp() })); }} /> Nova ke reply band</label>
      <hr />
      <input className="w-full rounded border p-1" placeholder="Chat mein talash…" value={q} onChange={e => setQ(e.target.value)} />
      <label className="block">Kab se <input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label className="block">Kab tak <input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></label>
      <div className="max-h-48 overflow-auto">{rows.slice(-100).map((r, i) => <p key={i} className="border-b py-1"><b>{r.who}</b> {r.d?.toLocaleString()} <button className="text-red-600" onClick={() => run(() => deleteDoc(doc(db, `novaChats/${uid}/messages`, r.id)), 'Yeh message hamesha ke liye delete karein?')}>Delete</button><br />{r.text}</p>)}</div>
      <p>{rows.length} messages</p>
      <button className="mr-3 underline" onClick={() => save('xls')}>Excel</button><button className="underline" onClick={() => save('doc')}>Word</button>
      <button className="block text-red-600" onClick={() => run(() => wipe(`novaChats/${uid}/messages`), `${name} ki poori Nova chat hamesha ke liye delete karein?`)}>Poori Nova chat delete</button>
      <button className="block underline" onClick={loadChats}>User ki direct chats dikhao</button>
      {chats.map(c => <p key={c.id}>{Object.values(c.data().participantNames || {}).join(' / ')} <button className="text-red-600" onClick={() => run(async () => { await wipe(`directChats/${c.id}/messages`); await deleteDoc(c.ref); await loadChats(); }, 'Yeh poori chat dono users ke liye delete karein?')}>Delete</button></p>)}
    </div>}
  </>);
}

export function CodeBlock({ children }: { children?: any }) {
  const [done, setDone] = useState(false);
  const code = String(children?.props?.children ?? '').replace(/\n$/, '');
  const lang = /language-([\w+#-]+)/.exec(children?.props?.className || '')?.[1] || 'text';
  const ext = ({ javascript: 'js', typescript: 'ts', python: 'py', csharp: 'cs', markdown: 'md', bash: 'sh', text: 'txt' } as Record<string, string>)[lang] || lang;
  const copy = () => navigator.clipboard.writeText(code).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {});
  const save = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([code])); a.download = `code.${ext}`; a.click(); };
  return (
    <div className="my-2 overflow-hidden rounded-lg bg-slate-900 text-slate-100">
      <div className="flex justify-between px-3 py-1 text-xs text-slate-400">
        <span>{lang}</span>
        <span><button className="mr-3" onClick={copy}>{done ? 'Copied' : 'Copy'}</button><button onClick={save}>Download</button></span>
      </div>
      <pre className="overflow-x-auto !m-0 !bg-transparent p-3 text-xs">{children}</pre>
    </div>
  );
}
