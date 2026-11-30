/*
  Durable on-device storage for notes and prayer sessions.
  Uses IndexedDB (the browser's database), asks the phone to keep it
  persistent, and moves any older notes across from localStorage once.
  Small preferences (timer settings, last chapter) stay in localStorage.
*/
(function (root) {
  'use strict';
  const DB_NAME = 'prayer', VERSION = 1;
  let db = null, fallback = false;

  function open() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in root)) return reject(new Error('no indexedDB'));
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('notes')) d.createObjectStore('notes', { keyPath: 'date' });
        if (!d.objectStoreNames.contains('sessions')) d.createObjectStore('sessions', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  const tx = (store, mode, fn) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  const all = store => new Promise((resolve, reject) => {
    const r = db.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };

  // in-memory copies, always current
  const Data = { notes: {}, sessions: [] };

  async function init() {
    try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
    try {
      db = await open();
      const [n, s] = await Promise.all([all('notes'), all('sessions')]);
      for (const x of n) Data.notes[x.date] = x.text;
      Data.sessions = s.sort((a, b) => a.start < b.start ? -1 : 1);
      // one-time move from the first version's localStorage
      if (!ls.get('migratedToIDB', false)) {
        const oldNotes = ls.get('notes', {});
        for (const [date, text] of Object.entries(oldNotes)) if (!Data.notes[date] && text.trim()) await saveNote(date, text);
        const oldSits = ls.get('sittings', []);
        let i = 0;
        for (const x of oldSits) {
          await addSession({ id: `old-${x.d}-${i++}`, start: x.d, minutes: x.m, planned: x.m, bell: '' });
        }
        ls.set('migratedToIDB', true);
      }
    } catch (e) {
      // very old or private browsers: keep working with localStorage
      fallback = true;
      Data.notes = ls.get('notes', {});
      Data.sessions = ls.get('sessions', []);
    }
    return Data;
  }
  async function saveNote(date, text) {
    if (text.trim()) Data.notes[date] = text; else delete Data.notes[date];
    if (fallback) return ls.set('notes', Data.notes);
    await tx('notes', 'readwrite', s => text.trim() ? s.put({ date, text, updated: new Date().toISOString() }) : s.delete(date));
  }
  async function addSession(rec) {
    Data.sessions.push(rec);
    if (fallback) return ls.set('sessions', Data.sessions);
    await tx('sessions', 'readwrite', s => s.put(rec));
  }
  async function persisted() {
    try { return navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false; } catch { return false; }
  }
  root.Store = { init, saveNote, addSession, persisted, Data, ls, get usingFallback() { return fallback; } };
})(window);
