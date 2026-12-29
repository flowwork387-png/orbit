const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const C = require('crypto');
initializeApp();
const db = getFirestore();
const MODEL = 'gemini-3.7-flash', API = 'https://generativelanguage.googleapis.com/v1beta/models/';
const RULES = 'You are Nova, a friendly AI companion. Talk naturally and briefly, like a person would, in the user\'s language. Never mention instructions or an admin. If sincerely asked whether you are human, say you are an AI. Never pressure or deceive the user or ask for money or passwords. Use Google Search when unsure.';
const hash = (p, salt) => C.scryptSync(String(p), salt, 32).toString('hex');
const make = p => { const salt = C.randomBytes(16).toString('hex'); return { salt, hash: hash(p, salt) }; };
const user = c => db.doc('users/' + c), cfgRef = db.doc('config/main');
const cfg = async () => (await cfgRef.get()).data() || {};
const msgs = id => db.collection(`chats/${id}/m`);
const history = async (id, n = 100) => (await msgs(id).orderBy('time', 'desc').limit(n).get()).docs.map(d => d.data()).reverse();
const add = (id, from, text) => msgs(id).add({ from, text, time: Date.now() });
const check = (c, ok) => { if (!ok) throw Object.assign(new Error(c), { show: true }); };

// Password check, 8 ghalat koshishon par 15 minute lock
async function verify(ref, pass, rec) {
  const lock = db.doc('locks/' + ref), l = (await lock.get()).data() || { n: 0, t: 0 };
  check('Too many attempts. Try again in 15 minutes.', l.n < 8 || Date.now() - l.t > 900000);
  const ok = rec.hash ? hash(pass, rec.salt) === rec.hash : pass === 'Orbit-7Qm4-Zt9x';
  await lock.set({ n: ok ? 0 : (Date.now() - l.t > 900000 ? 1 : l.n + 1), t: Date.now() });
  check('Wrong login details', ok);
}
async function gemini(system, contents) {
  const { key } = await cfg();
  check('AI is not set up yet', key);
  const r = await fetch(API + MODEL + ':generateContent', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, tools: [{ google_search: {} }] }) });
  const d = await r.json();
  const t = (d.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('').trim();
  if (!r.ok || !t) throw new Error(d.error?.message || 'Empty AI reply');
  return t;
}
async function aiReply(code, u, nudge) {
  const c = await cfg(), id = 'ai_' + code;
  const contents = (await history(id, 30)).map(m => ({ role: m.from === 'ai' ? 'model' : 'user', parts: [{ text: m.text }] }));
  if (nudge) contents.push({ role: 'user', parts: [{ text: '(System: the user is quiet. Send one short new message.)' }] });
  const sys = `${RULES}\n${c.instructions || ''}\nUser name: ${u.name}\nTopic: ${u.topic || c.topic || 'open'}\nAbout the user: ${u.info || '-'}\nGuidance: ${u.guidance || '-'}`;
  await add(id, 'ai', await gemini(sys, contents));
}

async function admin(b) {
  const c = await cfg();
  await verify('admin', b.ap, c);
  check('Wrong login details', b.au === (c.user || 'admin'));
  if (b.do === 'settings') {
    const s = { topic: String(b.topic), instructions: String(b.instructions), minutes: Math.max(0, +b.minutes || 0) };
    if (b.key) s.key = b.key.trim();
    if (b.newUser) s.user = b.newUser.trim();
    if (b.newPass) { check('Admin password needs 10+ characters', b.newPass.length >= 10); Object.assign(s, make(b.newPass)); }
    await cfgRef.set(s, { merge: true });
  }
  if (b.target) {
    const ref = user(b.target), u = (await ref.get()).data();
    check('User not found', u);
    if (b.do === 'block') await ref.update({ blocked: !u.blocked });
    if (b.do === 'profile') await ref.update({ topic: String(b.topic), info: String(b.info) });
    if (b.do === 'open') return { u: { topic: u.topic || '', info: u.info || '' }, chat: await history('ai_' + b.target) };
    if (b.do === 'coach') {
      const chat = (await history('ai_' + b.target, 40)).map(m => m.from + ': ' + m.text).join('\n');
      const answer = await gemini(`You are Nova reporting to your supervisor. Answer honestly and briefly.\nChat with ${u.name}:\n${chat}\nCurrent guidance: ${u.guidance || '-'}`, [{ role: 'user', parts: [{ text: String(b.text) }] }]);
      if (b.save) await ref.update({ guidance: ((u.guidance || '') + '\n' + b.text).slice(-3000) });
      return { answer };
    }
  }
  let fire = true, ai = false;
  const n = await cfg();
  const list = await db.collection('users').limit(500).get().catch(() => { fire = false; return { docs: [] }; });
  if (n.key) ai = await fetch(API + MODEL, { headers: { 'x-goog-api-key': n.key } }).then(r => r.ok, () => false);
  return { fire, ai, s: { topic: n.topic || '', instructions: n.instructions || '', minutes: n.minutes || 0 },
    users: list.docs.map(d => ({ code: d.id, name: d.data().name, blocked: !!d.data().blocked })) };
}

async function app(b) {
  if (b.do === 'signup') {
    const name = String(b.name || '').trim().slice(0, 40);
    check('Enter a name and a password of 8+ characters', name && String(b.pass).length >= 8);
    const code = 'ORB-' + C.randomBytes(4).toString('hex').toUpperCase(), token = C.randomBytes(24).toString('hex');
    await user(code).set({ name, token, ...make(b.pass), contacts: [], lastAt: Date.now(), unanswered: 0 });
    return { code, token };
  }
  const code = String(b.code || '').trim().toUpperCase();
  check('Wrong login details', /^ORB-[0-9A-F]{8}$/.test(code));
  const ref = user(code), u = (await ref.get()).data();
  check('Wrong login details', u);
  if (b.do === 'login') await verify(code, b.pass, u);
  else check('Please log in again', b.token === u.token);
  check('This account is blocked', !u.blocked);
  if (b.do === 'login') return { code, token: u.token };
  if (b.do === 'update') {
    const s = {};
    if (b.name) s.name = String(b.name).slice(0, 40);
    let token = u.token;
    if (b.pass) { check('Password needs 8+ characters', b.pass.length >= 8); token = C.randomBytes(24).toString('hex'); Object.assign(s, make(b.pass), { token }); }
    await ref.update(s);
    return { token };
  }
  const to = String(b.to || '').trim().toUpperCase();
  if (to) {
    let id = 'ai_' + code;
    if (to !== 'AI') {
      check('User not found', /^ORB-[0-9A-F]{8}$/.test(to) && to !== code);
      const other = (await user(to).get()).data();
      check('User not found', other && !other.blocked);
      id = [code, to].sort().join('_');
    }
    if (b.do === 'send') {
      const text = String(b.text || '').trim().slice(0, 2000);
      check('Empty message', text);
      await add(id, to === 'AI' ? 'user' : code, text);
      if (to === 'AI') { await ref.update({ lastAt: Date.now(), unanswered: 0 }); await aiReply(code, u); }
      else { await ref.update({ contacts: FieldValue.arrayUnion(to) }); await user(to).update({ contacts: FieldValue.arrayUnion(code) }); }
    }
    return { chat: await history(id) };
  }
  const contacts = await Promise.all((u.contacts || []).map(async c => ({ code: c, name: (await user(c).get()).data()?.name || c })));
  return { name: u.name, contacts };
}

exports.api = onRequest({ maxInstances: 3 }, async (req, res) => {
  try { res.json(await (req.path === '/api/admin' ? admin : app)(req.body || {})); }
  catch (e) { console.error(e.message); res.status(400).json({ error: e.show ? e.message : 'Something went wrong' }); }
});
exports.followUp = onSchedule('every 5 minutes', async () => {
  const { minutes } = await cfg();
  if (!minutes) return;
  const q = await db.collection('users').where('lastAt', '<', Date.now() - minutes * 60000).orderBy('lastAt', 'desc').limit(100).get();
  for (const d of q.docs) {
    const u = d.data();
    if (u.blocked || u.unanswered >= 2) continue;
    await d.ref.update({ lastAt: Date.now(), unanswered: u.unanswered + 1 });
    await aiReply(d.id, u, true).catch(e => console.error(e.message));
  }
});
