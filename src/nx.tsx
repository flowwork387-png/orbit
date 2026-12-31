import { useState } from 'react';
import { auth } from './lib/firebase';

const KEY = 'orbit-reply-prefs';
const load = () => { try { return { emoji: true, length: 'normal', tone: 'friendly', closed: false, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { emoji: true, length: 'normal', tone: 'friendly', closed: false }; } };

const raw = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : '';
  if (!/^\/api\/(nova|media\/upload|auth\/set-credentials)/.test(url)) return raw(input, init);
  const headers = new Headers(init?.headers);
  if (auth.currentUser && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${await auth.currentUser.getIdToken()}`);
  let body = init?.body;
  if (url === '/api/nova/chat' && typeof body === 'string') {
    const p = load();
    if (p.closed) return new Response(JSON.stringify({ error: 'Chat band hai. Reply setup se kholein.' }), { status: 503 });
    body = JSON.stringify({ ...JSON.parse(body), replyPrefs: p });
  }
  return raw(input, { ...init, headers, body });
};

const box = 'fixed z-[60] w-64 space-y-2 rounded-xl border bg-white p-3 text-sm text-slate-900 shadow-xl';

export function ReplySetup() {
  const [open, setOpen] = useState(false);
  const [p, setP] = useState(load);
  const set = (k: string, v: unknown) => { const n = { ...p, [k]: v }; setP(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch {} };
  return (<>
    <button onClick={() => setOpen(!open)} className="fixed right-2 top-1/2 z-[60] rounded-full bg-indigo-600 px-3 py-2 text-xs text-white">Reply setup</button>
    {open && <div className={`${box} right-2 top-[56%]`}>
      <label className="block"><input type="checkbox" checked={p.emoji} onChange={e => set('emoji', e.target.checked)} /> Emoji use karo</label>
      <label className="block">Reply <select value={p.length} onChange={e => set('length', e.target.value)}><option value="short">Chhota</option><option value="normal">Normal</option><option value="detailed">Tafseeli</option></select></label>
      <label className="block">Mood <select value={p.tone} onChange={e => set('tone', e.target.value)}><option value="friendly">Dostana</option><option value="professional">Office / professional</option><option value="funny">Mazahiya</option><option value="serious">Sanjeeda</option></select></label>
      <label className="block"><input type="checkbox" checked={p.closed} onChange={e => set('closed', e.target.checked)} /> Chat band rakho</label>
    </div>}
  </>);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

export function Records({ name, msgs }: { name?: string; msgs: any[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const rows = msgs.map(m => ({ d: m.createdAt?.toDate?.() as Date | undefined, who: m.sender, text: String(m.text || m.mediaName || '') }))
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
    <button onClick={() => setOpen(!open)} className="fixed bottom-4 right-4 z-[60] rounded-full bg-emerald-600 px-4 py-2 text-sm text-white">Search / Download</button>
    {open && <div className={`${box} bottom-16 right-4 !w-80`}>
      <input className="w-full rounded border p-1" placeholder="Chat mein talash…" value={q} onChange={e => setQ(e.target.value)} />
      <label className="block">Kab se <input type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label className="block">Kab tak <input type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></label>
      <div className="max-h-48 overflow-auto">{rows.slice(-100).map((r, i) => <p key={i} className="border-b py-1"><b>{r.who}</b> {r.d?.toLocaleString()}<br />{r.text}</p>)}</div>
      <p>{rows.length} messages</p>
      <button className="mr-3 underline" onClick={() => save('xls')}>Excel</button><button className="underline" onClick={() => save('doc')}>Word</button>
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
