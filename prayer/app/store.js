/*
  Storage for notes and prayer sessions.
  Everything is first written to the device's own database (IndexedDB), so the
  app works without a connection. When signed in, changes are sent to the
  Prayer server and changes from other devices are brought back. If two
  devices change the same day's note, the later edit wins.
  Small preferences (timer settings, last chapter) stay in localStorage.
*/
(function (root) {
  'use strict';
  const DB_NAME = 'prayer', VERSION = 2;
  let db = null, fallback = false;
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} }
  };
  const API = () => ((root.PRAYER_CONFIG || {}).api || '').replace(/\/+$/, '');

  /* ---------- IndexedDB ---------- */
  function open() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in root)) return reject(new Error('no indexedDB'));
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'date' });
        if (!d.objectStoreNames.contains('sessions')) d.createObjectStore('sessions', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const put = (store, val, key) => new Promise((resolve, reject) => {
    const t = db.transaction(store, 'readwrite');
    key === undefined ? t.objectStore(store).put(val) : t.objectStore(store).put(val, key);
    t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
  });
  const all = store => new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  const getMeta = key => new Promise(resolve => {
    try { const r = db.transaction('meta').objectStore('meta').get(key); r.onsuccess = () => resolve(r.result); r.onerror = () => resolve(undefined); }
    catch { resolve(undefined); }
  });
  const clearAll = () => new Promise((resolve, reject) => {
    const t = db.transaction(['notes', 'sessions'], 'readwrite');
    for (const s of ['notes', 'sessions']) t.objectStore(s).clear();
    t.oncomplete = () => resolve(); t.onerror = () => reject(t.error);
  });

  /* ---------- in-memory view used by the screens ---------- */
  const Data = { notes: {}, sessions: [] };
  const noteRecs = {}, sessionRecs = {};
  function rebuild() {
    Data.notes = {};
    for (const r of Object.values(noteRecs)) if (!r.deleted && r.text.trim()) Data.notes[r.date] = r.text;
    Data.sessions = Object.values(sessionRecs).filter(r => !r.deleted).sort((a, b) => a.start < b.start ? -1 : 1);
  }
  const listeners = new Set();
  const changed = () => { rebuild(); listeners.forEach(f => { try { f(); } catch {} }); };

  async function writeNote(rec) {
    noteRecs[rec.date] = rec;
    if (fallback) ls.set('noteRecs', noteRecs); else await put('notes', rec);
  }
  async function writeSession(rec) {
    sessionRecs[rec.id] = rec;
    if (fallback) ls.set('sessionRecs', sessionRecs); else await put('sessions', rec);
  }
  const setMeta = (k, v) => fallback ? ls.set('meta:' + k, v) : put('meta', v, k);
  const meta = async k => fallback ? ls.get('meta:' + k) : getMeta(k);

  /* ---------- account ---------- */
  const Auth = { token: null, user: null };
  const saveAuth = () => setMeta('auth', { token: Auth.token, user: Auth.user });
  async function api(path, opts = {}) {
    if (!API()) throw new Error('The server is not set up yet');
    const headers = Object.assign({}, opts.headers || {});
    if (Auth.token) headers.Authorization = 'Bearer ' + Auth.token;
    let reqBody = opts.body;
    if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; reqBody = JSON.stringify(opts.json); }
    let r;
    try { r = await fetch(API() + path, { method: opts.method || 'GET', headers, body: reqBody }); }
    catch { throw new Error('No connection. Please try again when you are online.'); }
    let data = {};
    try { data = await r.json(); } catch {}
    if (r.status === 401 && Auth.token) { Auth.token = null; Auth.user = null; await saveAuth(); changed(); }
    if (!r.ok) { const e = new Error(data.error || 'Something went wrong. Please try again.'); e.status = r.status; throw e; }
    return data;
  }
  const startSignIn = email => api('/auth/start', { method: 'POST', json: { email } });
  async function verify(email, code) {
    const ua = navigator.userAgent;
    const device = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : 'Computer';
    const r = await api('/auth/verify', { method: 'POST', json: { email, code, device } });
    Auth.token = r.token; Auth.user = r.user; await saveAuth();
    // send everything already on this device up to the account, and bring the rest down
    for (const rec of Object.values(noteRecs)) rec.dirty = true;
    for (const rec of Object.values(sessionRecs)) rec.dirty = true;
    await setMeta('since', 0);
    await syncNow();
    changed();
    return r;
  }
  async function updateProfile(fields) { const r = await api('/me', { method: 'PUT', json: fields }); Auth.user = r.user; await saveAuth(); changed(); return r.user; }
  async function uploadAvatar(blob) {
    const r = await api('/me/avatar', { method: 'PUT', body: blob, headers: { 'Content-Type': blob.type } });
    Auth.user = r.user; await saveAuth(); changed(); return r.user;
  }
  async function refreshMe() { if (!Auth.token) return; try { const r = await api('/me'); Auth.user = r.user; await saveAuth(); changed(); } catch {} }
  async function signOut() {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    Auth.token = null; Auth.user = null; await saveAuth(); changed();
  }
  async function deleteAccount() {
    await api('/me', { method: 'DELETE' });
    Auth.token = null; Auth.user = null; await saveAuth(); changed();
  }
  function avatarURL(a) {
    if (!a) return '';
    if (a.startsWith('saint:')) return 'saints/' + a.slice(6) + '.jpg';
    if (a.startsWith('upload:')) return API() + '/' + a.slice(7);
    return '';
  }

  /* ---------- sync ---------- */
  let syncing = null, again = false, syncT;
  const status = { lastSync: 0, error: '' };
  function syncSoon(ms = 1500) { clearTimeout(syncT); syncT = setTimeout(syncNow, ms); }
  function syncNow() {
    if (!Auth.token || !API()) return Promise.resolve();
    if (syncing) { again = true; return syncing; }
    syncing = (async () => {
      try {
        const since = (await meta('since')) || 0;
        const notes = Object.values(noteRecs).filter(r => r.dirty);
        const sessions = Object.values(sessionRecs).filter(r => r.dirty);
        const sentN = new Map(notes.map(r => [r.date, r.updated])), sentS = new Map(sessions.map(r => [r.id, r.updated]));
        const res = await api('/sync', { method: 'POST', json: {
          since,
          notes: notes.map(r => ({ date: r.date, text: r.text, updated_at: r.updated, deleted: r.deleted ? 1 : 0 })),
          sessions: sessions.map(r => ({ id: r.id, start: r.start, minutes: r.minutes, planned: r.planned, bell: r.bell, updated_at: r.updated, deleted: r.deleted ? 1 : 0 }))
        } });
        // what was sent is now on the server, unless it was edited again meanwhile
        for (const [date, upd] of sentN) if (noteRecs[date] && noteRecs[date].updated === upd) await writeNote(Object.assign(noteRecs[date], { dirty: false }));
        for (const [id, upd] of sentS) if (sessionRecs[id] && sessionRecs[id].updated === upd) await writeSession(Object.assign(sessionRecs[id], { dirty: false }));
        let any = false;
        for (const n of res.notes || []) {
          const cur = noteRecs[n.date];
          if (!cur || n.updated_at > cur.updated) { await writeNote({ date: n.date, text: n.text, updated: n.updated_at, deleted: !!n.deleted, dirty: false }); any = true; }
        }
        for (const s of res.sessions || []) {
          const cur = sessionRecs[s.id];
          if (!cur || s.updated_at > cur.updated) {
            await writeSession({ id: s.id, start: s.start, minutes: s.minutes, planned: s.planned, bell: s.bell, updated: s.updated_at, deleted: !!s.deleted, dirty: false });
            any = true;
          }
        }
        await setMeta('since', res.now);
        status.lastSync = Date.now(); status.error = '';
        if (any) changed();
      } catch (e) {
        status.error = navigator.onLine === false ? 'offline' : e.message;
      } finally {
        syncing = null;
        if (again) { again = false; syncSoon(200); }
      }
    })();
    return syncing;
  }

  /* ---------- start ---------- */
  async function init() {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
    try {
      db = await open();
      const [n, s] = await Promise.all([all('notes'), all('sessions')]);
      for (const x of n) noteRecs[x.date] = {
        date: x.date, text: x.text || '', deleted: !!x.deleted, dirty: x.dirty !== false,
        updated: typeof x.updated === 'number' ? x.updated : (Date.parse(x.updated) || 1)
      };
      for (const x of s) sessionRecs[x.id] = Object.assign({ updated: 1, deleted: false }, x, { dirty: x.dirty !== false });
      const a = await getMeta('auth'); if (a) { Auth.token = a.token; Auth.user = a.user; }
      // one-time move from the first version's localStorage
      if (!ls.get('migratedToIDB', false)) {
        for (const [date, text] of Object.entries(ls.get('notes', {}))) if (!noteRecs[date] && text.trim()) await writeNote({ date, text, updated: Date.now(), deleted: false, dirty: true });
        let i = 0;
        for (const x of ls.get('sittings', [])) await writeSession({ id: `old-${x.d}-${i++}`, start: x.d, minutes: x.m, planned: x.m, bell: '', updated: Date.now(), deleted: false, dirty: true });
        ls.set('migratedToIDB', true);
      }
    } catch (e) {
      fallback = true;
      Object.assign(noteRecs, ls.get('noteRecs', {}));
      Object.assign(sessionRecs, ls.get('sessionRecs', {}));
      const a = ls.get('meta:auth', null); if (a) { Auth.token = a.token; Auth.user = a.user; }
    }
    rebuild();
    if (Auth.token) { refreshMe(); syncNow(); }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(100); });
    root.addEventListener('online', () => syncSoon(100));
    setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60e3);
    return Data;
  }
  async function saveNote(date, text) {
    const cur = noteRecs[date];
    if (cur && !cur.deleted && cur.text === text) return;
    if (!cur && !text.trim()) return;
    await writeNote({ date, text, updated: Date.now(), deleted: !text.trim(), dirty: true });
    rebuild(); syncSoon();
  }
  async function addSession(rec) {
    await writeSession(Object.assign({}, rec, { updated: Date.now(), deleted: false, dirty: true }));
    rebuild(); syncSoon(300);
  }
  async function forgetDevice() { // after sign-out, clear this device's copy
    for (const k of Object.keys(noteRecs)) delete noteRecs[k];
    for (const k of Object.keys(sessionRecs)) delete sessionRecs[k];
    if (fallback) { ls.del('noteRecs'); ls.del('sessionRecs'); } else await clearAll();
    await setMeta('since', 0);
    changed();
  }
  async function persisted() {
    try { return navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch { return false; }
  }
  root.Store = {
    init, saveNote, addSession, persisted, Data, ls, Auth, status, api, startSignIn, verify, updateProfile, uploadAvatar,
    signOut, deleteAccount, forgetDevice, avatarURL, syncNow, onChange: f => listeners.add(f),
    get hasServer() { return !!API(); }, get usingFallback() { return fallback; }
  };
})(window);
