/*
  Prayer app server (Cloudflare Worker).
  - Sign in with a code sent by email; no passwords. Logins last about a year
    and renew themselves whenever the app is used.
  - Keeps each person's notes and prayer times in D1, synced across devices.
  - Stores uploaded profile pictures in R2.
  - Passes chapter requests to the Crossway ESV API, so nobody needs a key.
*/

const DAY = 864e5;
const SESSION_DAYS = 400;          // renewed on use, so in practice it does not end
const CODE_MINUTES = 10;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/* ---------- helpers ---------- */
const enc = new TextEncoder();
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function randomToken(bytes = 32) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function sixDigits() {
  const a = crypto.getRandomValues(new Uint32Array(1))[0];
  return String(a % 1000000).padStart(6, '0');
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const normEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 254;
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

function corsHeaders(req, env) {
  const origins = (env.APP_ORIGINS || '').split(',').map(s => s.trim());
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': origins.includes(o) ? o : origins[0] || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
async function body(req) { try { return await req.json(); } catch { throw new HttpError(400, 'Invalid JSON'); } }

/* ---------- email ---------- */
async function sendCode(env, email, code) {
  const subject = `Your Prayer sign-in code: ${code}`;
  const text = `Your sign-in code is ${code}\n\nIt will work for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.\n\nThe Lord bless thee, and keep thee.`;
  const html = `<div style="font-family:Georgia,serif;font-size:17px;line-height:1.6;color:#26241f">
    <p>Your sign-in code is</p><p style="font-size:32px;letter-spacing:6px;margin:8px 0 16px">${code}</p>
    <p>It will work for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.</p>
    <p style="color:#6b675e;font-style:italic">The Lord bless thee, and keep thee.</p></div>`;
  if (env.MAIL_KEY) { // Resend
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.MAIL_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [email], subject, text, html })
    });
    if (!r.ok) throw new HttpError(502, 'The email could not be sent');
    return;
  }
  if (env.EMAIL && env.EMAIL.send) { // Cloudflare Email Service binding
    await env.EMAIL.send({ to: email, from: env.MAIL_FROM, subject, text, html });
    return;
  }
  if (env.DEV === '1') { console.log(`[dev] code for ${email}: ${code}`); return; }
  throw new HttpError(500, 'Email is not set up');
}

/* ---------- auth ---------- */
async function authStart(req, env) {
  const { email: raw } = await body(req);
  const email = normEmail(raw);
  if (!validEmail(email)) throw new HttpError(400, 'Please enter a valid email address');
  const now = Date.now();
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_codes WHERE email = ? AND created_at > ?')
    .bind(email, now - 3600e3).first();
  if (n >= MAX_CODES_PER_HOUR) throw new HttpError(429, 'Too many codes asked for. Please wait a little and try again.');
  const code = sixDigits();
  await env.DB.prepare('INSERT INTO login_codes (email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(email, await sha256(`${email}:${code}`), now + CODE_MINUTES * 60e3, now).run();
  await sendCode(env, email, code);
  const out = { ok: true };
  if (env.DEV === '1') out.devCode = code;
  return json(out);
}

async function authVerify(req, env) {
  const { email: raw, code: rawCode, device } = await body(req);
  const email = normEmail(raw), code = String(rawCode || '').replace(/\D/g, '');
  if (!validEmail(email) || code.length !== 6) throw new HttpError(400, 'Please enter the six-digit code');
  const now = Date.now();
  const row = await env.DB.prepare('SELECT * FROM login_codes WHERE email = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1')
    .bind(email, now).first();
  if (!row) throw new HttpError(400, 'That code has expired. Please ask for a new one.');
  if (row.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Too many tries. Please ask for a new code.');
  await env.DB.prepare('UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?').bind(row.id).run();
  if (!timingSafeEqual(row.code_hash, await sha256(`${email}:${code}`))) throw new HttpError(400, 'That code is not right. Please check it and try again.');
  await env.DB.prepare('DELETE FROM login_codes WHERE email = ?').bind(email).run();

  let user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  const isNew = !user;
  if (!user) {
    user = { id: crypto.randomUUID(), email, name: null, avatar: null, created_at: now };
    await env.DB.prepare('INSERT INTO users (id, email, created_at) VALUES (?, ?, ?)').bind(user.id, email, now).run();
  }
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, label, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(await sha256(token), user.id, String(device || '').slice(0, 80), now, now, now + SESSION_DAYS * DAY).run();
  return json({ token, isNew, user: publicUser(user, true) });
}

async function requireUser(req, env) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/);
  if (!m) throw new HttpError(401, 'Please sign in');
  const h = await sha256(m[1]);
  const now = Date.now();
  const s = await env.DB.prepare('SELECT s.*, u.email, u.name, u.avatar, u.created_at AS u_created FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').bind(h).first();
  if (!s || s.expires_at < now) throw new HttpError(401, 'Please sign in again');
  if (now - s.last_seen > DAY) { // renew quietly once a day
    await env.DB.prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE token_hash = ?').bind(now, now + SESSION_DAYS * DAY, h).run();
  }
  return { id: s.user_id, email: s.email, name: s.name, avatar: s.avatar, created_at: s.u_created, tokenHash: h };
}
const publicUser = (u, self) => {
  const o = { id: u.id, name: u.name, avatar: u.avatar };
  if (self) o.email = u.email;
  return o;
};

/* ---------- profile ---------- */
async function putMe(req, env, user) {
  const b = await body(req);
  const sets = [], vals = [];
  if ('name' in b) {
    const name = String(b.name || '').replace(/\s+/g, ' ').trim();
    if (name.length < 1 || name.length > 40) throw new HttpError(400, 'Please choose a name of 1 to 40 characters');
    sets.push('name = ?'); vals.push(name); user.name = name;
  }
  if ('avatar' in b) {
    const a = b.avatar == null ? null : String(b.avatar);
    if (a !== null && !/^saint:[a-z0-9-]{1,40}$/.test(a) && !(a.startsWith(`upload:avatars/${user.id}/`) && a.length < 120)) throw new HttpError(400, 'That picture cannot be used');
    sets.push('avatar = ?'); vals.push(a); user.avatar = a;
  }
  if (sets.length) await env.DB.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals, user.id).run();
  return json({ user: publicUser(user, true) });
}

async function putAvatar(req, env, user) {
  const type = (req.headers.get('Content-Type') || '').split(';')[0];
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) throw new HttpError(415, 'Please choose a JPEG, PNG or WebP picture');
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_AVATAR_BYTES) throw new HttpError(413, 'That picture is too large');
  const key = `avatars/${user.id}/${randomToken(9)}.${type.split('/')[1].replace('jpeg', 'jpg')}`;
  await env.AVATARS.put(key, buf, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' } });
  // remove the previous upload
  if (user.avatar && user.avatar.startsWith('upload:')) await env.AVATARS.delete(user.avatar.slice(7)).catch(() => {});
  const avatar = 'upload:' + key;
  await env.DB.prepare('UPDATE users SET avatar = ? WHERE id = ?').bind(avatar, user.id).run();
  user.avatar = avatar;
  return json({ user: publicUser(user, true) });
}

async function getAvatar(env, key) {
  if (!/^avatars\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(key)) throw new HttpError(404, 'Not found');
  const obj = await env.AVATARS.get(key);
  if (!obj) throw new HttpError(404, 'Not found');
  const h = new Headers(); obj.writeHttpMetadata(h); h.set('Access-Control-Allow-Origin', '*');
  return new Response(obj.body, { headers: h });
}

async function deleteMe(env, user) {
  const list = await env.AVATARS.list({ prefix: `avatars/${user.id}/` });
  for (const o of list.objects) await env.AVATARS.delete(o.key);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM notes WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM prayer_sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id)
  ]);
  return json({ ok: true });
}

/* ---------- sync ---------- */
const clampText = (s, n) => String(s == null ? '' : s).slice(0, n);
async function sync(req, env, user) {
  const b = await body(req);
  const since = Number(b.since) || 0;
  const now = Date.now();
  const stmts = [];
  for (const n of (Array.isArray(b.notes) ? b.notes : []).slice(0, 500)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(n.date)) continue;
    const upd = Math.min(Number(n.updated_at) || now, now + 60e3);
    // last write wins, by the time the person made the change
    stmts.push(env.DB.prepare(`INSERT INTO notes (user_id, date, text, updated_at, deleted, server_ts) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, date) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at, deleted = excluded.deleted, server_ts = excluded.server_ts
      WHERE excluded.updated_at > notes.updated_at`).bind(user.id, n.date, clampText(n.text, 100000), upd, n.deleted ? 1 : 0, now));
  }
  for (const s of (Array.isArray(b.sessions) ? b.sessions : []).slice(0, 1000)) {
    if (!s.id || !/^\d{4}-\d{2}-\d{2}/.test(s.start)) continue;
    const upd = Math.min(Number(s.updated_at) || now, now + 60e3);
    stmts.push(env.DB.prepare(`INSERT INTO prayer_sessions (user_id, id, start, minutes, planned, bell, updated_at, deleted, server_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, id) DO UPDATE SET start = excluded.start, minutes = excluded.minutes, planned = excluded.planned, bell = excluded.bell,
        updated_at = excluded.updated_at, deleted = excluded.deleted, server_ts = excluded.server_ts
      WHERE excluded.updated_at > prayer_sessions.updated_at`).bind(user.id, clampText(s.id, 64), clampText(s.start, 16),
        Math.max(0, Math.min(1440, Math.round(Number(s.minutes) || 0))), s.planned == null ? null : Math.round(Number(s.planned) || 0),
        clampText(s.bell, 20), upd, s.deleted ? 1 : 0, now));
  }
  if (stmts.length) await env.DB.batch(stmts);
  const [notes, sessions] = await Promise.all([
    env.DB.prepare('SELECT date, text, updated_at, deleted FROM notes WHERE user_id = ? AND server_ts >= ?').bind(user.id, since).all(),
    env.DB.prepare('SELECT id, start, minutes, planned, bell, updated_at, deleted FROM prayer_sessions WHERE user_id = ? AND server_ts >= ?').bind(user.id, since).all()
  ]);
  return json({ now, notes: notes.results, sessions: sessions.results });
}

/* ---------- ESV ---------- */
const ESV_PARAMS = ['q', 'include-passage-references', 'include-footnotes', 'include-footnote-body', 'include-audio-link',
  'include-short-copyright', 'include-copyright', 'include-headings', 'include-subheadings', 'include-chapter-numbers',
  'include-first-verse-numbers', 'include-verse-numbers', 'include-css-styles', 'include-book-titles', 'wrapping-div', 'include-crossrefs'];
async function esv(req, env, url) {
  const origins = (env.APP_ORIGINS || '').split(',').map(s => s.trim());
  if (!origins.includes(req.headers.get('Origin') || '')) throw new HttpError(403, 'Forbidden');
  const q = url.searchParams.get('q') || '';
  if (!/^[1-3]?\s?[A-Za-z ]{2,30}( \d{1,3})?$/.test(q)) throw new HttpError(400, 'Bad request');
  const out = new URLSearchParams();
  for (const p of ESV_PARAMS) if (url.searchParams.has(p)) out.set(p, url.searchParams.get(p));
  const r = await fetch('https://api.esv.org/v3/passage/html/?' + out, { headers: { Authorization: 'Token ' + env.ESV_KEY } });
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

/* ---------- router ---------- */
async function route(req, env) {
  const url = new URL(req.url);
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const m = req.method;
  if (p === '/' && m === 'GET') return json({ name: 'prayer-api', ok: true });
  if (p === '/esv' && m === 'GET') return esv(req, env, url);
  if (p.startsWith('/avatars/') && m === 'GET') return getAvatar(env, p.slice(1));
  if (p === '/auth/start' && m === 'POST') return authStart(req, env);
  if (p === '/auth/verify' && m === 'POST') return authVerify(req, env);
  const user = await requireUser(req, env);
  if (p === '/auth/logout' && m === 'POST') { await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(user.tokenHash).run(); return json({ ok: true }); }
  if (p === '/me' && m === 'GET') return json({ user: publicUser(user, true) });
  if (p === '/me' && m === 'PUT') return putMe(req, env, user);
  if (p === '/me' && m === 'DELETE') return deleteMe(env, user);
  if (p === '/me/avatar' && m === 'PUT') return putAvatar(req, env, user);
  if (p === '/sync' && m === 'POST') return sync(req, env, user);
  throw new HttpError(404, 'Not found');
}

export default {
  async fetch(req, env) {
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await route(req, env); }
    catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res = json({ error: status === 500 ? 'Something went wrong. Please try again.' : e.message }, status);
    }
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) if (!h.has(k)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  }
};
