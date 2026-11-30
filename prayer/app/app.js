{
'use strict';

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const store = Store.ls;
const pad = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const longDate = d => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200);
}

/* ---------- views ---------- */
const VIEWS = ['pray', 'read', 'notes'];
function show(v) {
  if (!VIEWS.includes(v)) v = store.get('view', 'pray');
  for (const x of VIEWS) $('v-' + x).classList.toggle('on', x === v);
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  store.set('view', v);
  if (v === 'read') Reader.open();
  if (v === 'notes') Notes.open();
  window.scrollTo(0, v === 'read' ? Reader.savedScroll() : 0);
}
window.addEventListener('hashchange', () => show(location.hash.slice(1)));

/* =====================================================
   PRAY: the timer
   ===================================================== */
const LADDERS = {
  duration: [1, 2, 3, 5, 7, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50, 60, 75, 90, 120],
  warmup: [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300],
  startStrikes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  interval: [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30],
  intervalStrikes: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  endStrikes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
};
const DEFAULTS = { duration: 20, warmup: 15, startStrikes: 3, interval: 0, intervalStrikes: 1, endStrikes: 3, bell: 'tower' };
const cfg = Object.assign({}, DEFAULTS, store.get('timer', {}));
const GAP = 4.5; // seconds between strikes, a slow toll

function fmtSetting(k, v) {
  if (k === 'duration') return v + ' min';
  if (k === 'warmup') return v === 0 ? 'None' : v < 60 ? v + ' sec' : (v / 60) + ' min';
  if (k === 'interval') return v === 0 ? 'Off' : 'Every ' + v + ' min';
  return v === 0 ? 'None' : String(v);
}
function fmtClock(s) {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}
function renderSettings() {
  document.querySelectorAll('.step').forEach(el => {
    const k = el.dataset.k;
    el.querySelector('output').textContent = fmtSetting(k, cfg[k]);
    const [minus, plus] = el.querySelectorAll('button');
    const i = LADDERS[k].indexOf(cfg[k]);
    minus.disabled = i <= 0; plus.disabled = i >= LADDERS[k].length - 1;
  });
  const iv = cfg.interval === 0;
  document.querySelector('[data-k="intervalStrikes"]').closest('li').style.opacity = iv ? .45 : 1;
  if (!session) $('clock').textContent = fmtClock(cfg.duration * 60);
}
function renderBells() {
  $('bells').innerHTML = Object.entries(Bell.PROFILES).map(([id, p]) =>
    `<button role="radio" aria-checked="${cfg.bell === id}" data-bell="${id}"><b>${p.name}</b><span>${p.note}</span></button>`).join('');
}
$('bells').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  cfg.bell = b.dataset.bell; store.set('timer', cfg); renderBells();
});
const cfgOpen = open => {
  $('cfgpanel').hidden = !open; $('cfgtoggle').setAttribute('aria-expanded', open); store.set('cfgOpen', open);
};
$('cfgtoggle').addEventListener('click', () => cfgOpen($('cfgpanel').hidden));
cfgOpen(store.get('cfgOpen', false));
document.querySelectorAll('.step').forEach(el => {
  const k = el.dataset.k;
  const [minus, plus] = el.querySelectorAll('button');
  const move = d => {
    const L = LADDERS[k];
    let i = L.indexOf(cfg[k]);
    if (i < 0) i = L.findIndex(x => x >= cfg[k]);
    cfg[k] = L[Math.max(0, Math.min(L.length - 1, i + d))];
    store.set('timer', cfg); renderSettings();
  };
  minus.addEventListener('click', () => move(-1));
  plus.addEventListener('click', () => move(1));
});

/* audio */
let ctx = null, bellBuf = null, session = null, wakeLock = null;
const bellBufs = {};
async function audio() {
  if (!ctx) {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
  }
  if (!bellBufs[cfg.bell]) {
    const data = Bell.render(ctx.sampleRate, { bell: cfg.bell });
    const b = ctx.createBuffer(1, data.length, ctx.sampleRate);
    b.getChannelData(0).set(data);
    bellBufs[cfg.bell] = b;
  }
  bellBuf = bellBufs[cfg.bell];
  if (ctx.state !== 'running') { try { await ctx.resume(); } catch {} }
  return ctx;
}
function strike(when, count, dest, list) {
  for (let s = 0; s < count; s++) {
    const src = ctx.createBufferSource();
    src.buffer = bellBuf;
    const g = ctx.createGain(); g.gain.value = count > 1 ? 0.72 : 0.9;
    src.connect(g).connect(dest);
    src.start(when + s * GAP);
    if (list) list.push(src);
  }
}
$('test').addEventListener('click', async () => {
  await audio();
  strike(ctx.currentTime + 0.05, 1, ctx.destination);
});

/* the plan of a sitting, in seconds from the start */
function plan() {
  const W = cfg.warmup, D = cfg.duration * 60, ev = [];
  if (cfg.startStrikes) ev.push([W, cfg.startStrikes]);
  if (cfg.interval) for (let t = cfg.interval * 60; t < D - 1; t += cfg.interval * 60) ev.push([W + t, cfg.intervalStrikes]);
  if (cfg.endStrikes) ev.push([W + D, cfg.endStrikes]);
  return { W, D, ev };
}
function scheduleFrom(elapsed) {
  // schedule every bell still to come, relative to the session clock
  session.sources.forEach(s => { try { s.stop(); } catch {} });
  session.sources = [];
  for (const [t, n] of session.plan.ev) {
    if (t >= elapsed - 0.5) strike(session.t0 + Math.max(t, elapsed + 0.05), n, session.out, session.sources);
  }
}
function keepAlive() {
  // an inaudible hush that keeps the audio session open while the phone rests
  const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.0004;
  const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
  src.connect(session.out); src.start();
  return src;
}
async function lockScreenOn() {
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
async function begin() {
  await audio();
  const out = ctx.createGain(); out.connect(ctx.destination);
  session = { plan: plan(), out, sources: [], t0: ctx.currentTime + 0.15, wall0: Date.now(), started: new Date(), pausedMs: 0, pausedAt: 0, done: false };
  session.keep = keepAlive();
  scheduleFrom(0);
  document.body.classList.add('sitting');
  $('start').hidden = true; $('pause').hidden = false; $('stop').hidden = false;
  $('pause').textContent = 'Pause'; $('stop').textContent = 'End';
  lockScreenOn();
  tick();
}
function elapsedAudio() { return ctx.currentTime - session.t0; }
function elapsedWall() {
  const p = session.pausedAt ? Date.now() - session.pausedAt : 0;
  return (Date.now() - session.wall0 - session.pausedMs - p) / 1000 - 0.15;
}
function tick() {
  if (!session) return;
  const { W, D } = session.plan;
  const t = elapsedAudio();
  if (t < W) {
    $('clock').textContent = fmtClock(W - t);
    $('phase').textContent = 'Warm-up. Settle and be still.';
    $('bar').style.width = '0%';
  } else if (t < W + D) {
    $('clock').textContent = fmtClock(W + D - t);
    $('phase').textContent = session.pausedAt ? 'Paused' : '';
    $('bar').style.width = ((t - W) / D * 100).toFixed(2) + '%';
  } else if (!session.done) {
    finish();
  }
  if (!session.done) requestAnimationFrame(() => setTimeout(tick, 200));
}
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
function logSitting(minutes) {
  if (minutes < 1) return;
  const st = session ? session.started : new Date();
  Store.addSession({ id: String(st.getTime()), start: `${dayKey(st)}T${hhmm(st)}`, minutes: Math.round(minutes),
    planned: cfg.duration, bell: cfg.bell }).catch(() => {});
  renderLog();
}
function finish() {
  session.done = true;
  $('clock').textContent = '0:00';
  $('bar').style.width = '100%';
  $('phase').innerHTML = '<span class="amen">Amen.</span>';
  $('pause').hidden = true; $('stop').textContent = 'Done';
  logSitting(session.plan.D / 60);
  try { session.keep.stop(); } catch {}
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
}
function reset() {
  if (session) {
    const s = session; session = null;
    const now = ctx.currentTime;
    s.out.gain.setValueAtTime(s.out.gain.value, now);
    s.out.gain.linearRampToValueAtTime(0, now + 1.2);
    setTimeout(() => { s.sources.forEach(x => { try { x.stop(); } catch {} }); try { s.keep.stop(); } catch {} s.out.disconnect(); }, 1400);
  }
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  document.body.classList.remove('sitting');
  $('start').hidden = false; $('pause').hidden = true; $('stop').hidden = true;
  $('phase').textContent = ''; $('bar').style.width = '0%';
  renderSettings();
}
$('start').addEventListener('click', begin);
$('stop').addEventListener('click', () => {
  if (session && !session.done) {
    const t = elapsedAudio() - session.plan.W;
    if (t > 60) logSitting(t / 60);
  }
  reset();
});
$('pause').addEventListener('click', async () => {
  if (!session || session.done) return;
  if (!session.pausedAt) {
    session.pausedAt = Date.now();
    await ctx.suspend();
    $('pause').textContent = 'Continue';
    $('phase').textContent = 'Paused';
  } else {
    session.pausedMs += Date.now() - session.pausedAt; session.pausedAt = 0;
    await ctx.resume();
    $('pause').textContent = 'Pause';
    $('phase').textContent = '';
  }
});
async function resync() {
  if (!session || session.done || session.pausedAt) return;
  await audio();
  if (ctx.state !== 'running') { $('phase').textContent = 'Tap the screen to continue the bells.'; return; }
  // if the phone froze the audio clock while locked, catch up with real time
  const drift = elapsedWall() - elapsedAudio();
  if (drift > 2) {
    const el = elapsedWall();
    session.t0 = ctx.currentTime - el;
    scheduleFrom(el);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  Notes.rollDay();
  if (session && !session.done) { lockScreenOn(); resync(); }
});
document.addEventListener('pointerdown', () => {
  if (session && !session.done && !session.pausedAt && ctx.state !== 'running') resync();
});
function renderLog() {
  const since = new Date(); since.setDate(since.getDate() - 6); const sk = dayKey(since);
  const week = Store.Data.sessions.filter(x => x.start.slice(0, 10) >= sk);
  const mins = week.reduce((a, x) => a + x.minutes, 0);
  $('log').textContent = week.length
    ? `This week: ${week.length} ${week.length === 1 ? 'sitting' : 'sittings'}, ${mins} ${mins === 1 ? 'minute' : 'minutes'}.`
    : '';
}

/* =====================================================
   READ: the ESV Bible
   ===================================================== */
const Reader = (() => {
  const B = window.BOOKS;
  const st = Object.assign({ b: 42, c: 1, size: 19 }, store.get('reader', {}));
  let loadedRef = null, testament = st.b < OT_COUNT ? 'ot' : 'nt', openBook = st.b;
  const C = window.PRAYER_CONFIG || {};
  const key = () => store.get('esvKey', '') || C.esvKey || '';
  const proxy = () => C.api ? C.api.replace(/\/+$/, '') + '/esv' : (C.esvProxy || '');
  const canRead = () => !!(proxy() || key());
  const refOf = (b, c) => B[b][1] === 1 ? B[b][0] : `${b === 18 ? 'Psalm' : B[b][0]} ${c}`;
  const save = () => store.set('reader', st);

  function applySize() { document.documentElement.style.setProperty('--read-size', st.size + 'px'); }
  function clean(html) {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const ok = new Set(['P', 'H2', 'H3', 'H4', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'BR', 'SUP', 'DIV', 'SMALL']);
    const walk = el => {
      for (const n of [...el.children]) {
        walk(n);
        if (!ok.has(n.tagName)) { n.replaceWith(...n.childNodes); continue; }
        for (const a of [...n.attributes]) if (a.name !== 'class') n.removeAttribute(a.name);
      }
    };
    const root = doc.body.firstElementChild;
    root.querySelectorAll('script,style,iframe,object,a.mp3link,audio').forEach(n => n.remove());
    walk(root);
    root.querySelectorAll('h2').forEach(h => h.remove()); // the passage title is in the bar
    return root.innerHTML;
  }
  function cacheGet(ref) { return (store.get('esvCache', []).find(x => x.ref === ref) || {}).html; }
  function cachePut(ref, html) {
    // Crossway's terms allow only a small local cache: keep the last two chapters
    const c = store.get('esvCache', []).filter(x => x.ref !== ref);
    c.unshift({ ref, html }); store.set('esvCache', c.slice(0, 2));
  }
  async function load(force) {
    const ref = refOf(st.b, st.c);
    $('ref').textContent = ref;
    $('prev').style.visibility = st.b === 0 && st.c === 1 ? 'hidden' : 'visible';
    $('next').style.visibility = st.b === B.length - 1 && st.c === B[st.b][1] ? 'hidden' : 'visible';
    $('keychangewrap').hidden = !!proxy();
    if (!canRead()) { $('keysetup').hidden = false; $('text').innerHTML = ''; $('chapnav').hidden = true; return; }
    $('keysetup').hidden = true; $('chapnav').hidden = false;
    if (loadedRef === ref && !force) return;
    const cached = cacheGet(ref);
    if (cached) { $('text').innerHTML = cached; loadedRef = ref; return; }
    $('text').innerHTML = '<p class="muted">Opening…</p>';
    const q = new URLSearchParams({
      q: ref, 'include-passage-references': 'false', 'include-footnotes': 'false', 'include-footnote-body': 'false',
      'include-audio-link': 'false', 'include-short-copyright': 'false', 'include-copyright': 'false',
      'include-headings': 'true', 'include-subheadings': 'true', 'include-chapter-numbers': 'false',
      'include-first-verse-numbers': 'true', 'include-verse-numbers': 'true', 'include-css-styles': 'false',
      'include-book-titles': 'false', 'wrapping-div': 'false', 'include-crossrefs': 'false'
    });
    try {
      // with a personal key, ask Crossway directly; otherwise use the app's small ESV server
      const r = key()
        ? await fetch('https://api.esv.org/v3/passage/html/?' + q, { headers: { Authorization: 'Token ' + key() } })
        : await fetch(proxy() + '?' + q);
      if (key() && (r.status === 401 || r.status === 403)) {
        $('text').innerHTML = '<p>The ESV key was not accepted. Please check it below.</p>';
        $('keysetup').hidden = false; loadedRef = null; return;
      }
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const html = clean((j.passages || []).join(''));
      if (refOf(st.b, st.c) !== ref) return; // moved on while loading
      $('text').innerHTML = html; loadedRef = ref; cachePut(ref, html);
    } catch {
      $('text').innerHTML = '<p>This chapter could not be opened. Please check your connection and try again.</p><p><button class="btn quiet" id="retry">Try again</button></p>';
      $('retry').addEventListener('click', () => load(true));
      loadedRef = null;
    }
  }
  function go(b, c) {
    st.b = b; st.c = c; st.scroll = 0; save();
    load().then(() => window.scrollTo(0, 0));
  }
  function step(d) {
    let b = st.b, c = st.c + d;
    if (c < 1) { if (b === 0) return; b--; c = B[b][1]; }
    if (c > B[b][1]) { if (b === B.length - 1) return; b++; c = 1; }
    go(b, c);
  }

  /* picker */
  function renderBooks() {
    $('seg-ot').classList.toggle('on', testament === 'ot');
    $('seg-nt').classList.toggle('on', testament === 'nt');
    const [from, to] = testament === 'ot' ? [0, OT_COUNT] : [OT_COUNT, B.length];
    let h = '';
    for (let i = from; i < to; i++) {
      h += `<li class="${i === st.b ? 'cur' : ''}"><button data-b="${i}" aria-expanded="${i === openBook}">${B[i][0]}</button>`;
      if (i === openBook && B[i][1] > 1) {
        h += '<div class="chapters">';
        for (let c = 1; c <= B[i][1]; c++) h += `<button data-b="${i}" data-c="${c}" class="${i === st.b && c === st.c ? 'cur' : ''}">${c}</button>`;
        h += '</div>';
      }
      h += '</li>';
    }
    $('books').innerHTML = h;
  }
  $('books').addEventListener('click', e => {
    const btn = e.target.closest('button'); if (!btn) return;
    const b = +btn.dataset.b;
    if (btn.dataset.c) { closeSheet(); go(b, +btn.dataset.c); return; }
    if (B[b][1] === 1) { closeSheet(); go(b, 1); return; }
    openBook = openBook === b ? -1 : b; renderBooks();
    const li = $('books').children[b - (testament === 'ot' ? 0 : OT_COUNT)];
    if (li) li.scrollIntoView({ block: 'nearest' });
  });
  function openSheet() {
    testament = st.b < OT_COUNT ? 'ot' : 'nt'; openBook = st.b; renderBooks();
    $('sheet').classList.add('on'); document.body.style.overflow = 'hidden';
    const cur = $('books').querySelector('li.cur'); if (cur) cur.scrollIntoView({ block: 'start' });
  }
  function closeSheet() { $('sheet').classList.remove('on'); document.body.style.overflow = ''; }
  $('ref').addEventListener('click', openSheet);
  $('sheetclose').addEventListener('click', closeSheet);
  $('seg-ot').addEventListener('click', () => { testament = 'ot'; openBook = -1; renderBooks(); $('sheet').scrollTo(0, 0); });
  $('seg-nt').addEventListener('click', () => { testament = 'nt'; openBook = -1; renderBooks(); $('sheet').scrollTo(0, 0); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSheet();
    if (!$('v-read').classList.contains('on') || $('bible').hidden || $('sheet').classList.contains('on') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });

  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('smaller').addEventListener('click', () => { st.size = Math.max(15, st.size - 1); applySize(); save(); });
  $('larger').addEventListener('click', () => { st.size = Math.min(30, st.size + 1); applySize(); save(); });
  $('keysave').addEventListener('click', () => {
    const k = $('keyfield').value.trim().replace(/^Token\s+/i, '');
    if (!k) return;
    store.set('esvKey', k); $('keyfield').value = ''; loadedRef = null; load(true); toast('Key saved');
  });
  $('keychange').addEventListener('click', () => { $('keysetup').hidden = false; $('keyfield').focus(); });

  let scT;
  window.addEventListener('scroll', () => {
    $('readbar').classList.toggle('lined', window.scrollY > 4);
    if (!$('v-read').classList.contains('on') || $('bible').hidden) return;
    clearTimeout(scT); scT = setTimeout(() => { st.scroll = Math.round(window.scrollY); save(); }, 300);
  }, { passive: true });

  /* the second section: the Prayer Book for today */
  let section = store.get('readSection', 'bible'), office = null, officeDay = null;
  function setSection(x) {
    section = x; store.set('readSection', x);
    $('rs-bible').classList.toggle('on', x === 'bible'); $('rs-bcp').classList.toggle('on', x === 'bcp');
    $('bible').hidden = x !== 'bible'; $('bcp').hidden = x !== 'bcp';
    if (x === 'bible') load(); else openOffice();
  }
  async function openOffice(force) {
    const now = new Date(), k = dayKey(now);
    if (!office || officeDay !== k) office = now.getHours() < 14 ? 'morning' : 'evening';
    if (!force && officeDay === k && $('office').dataset.office === office) return;
    officeDay = k;
    $('of-m').classList.toggle('on', office === 'morning'); $('of-e').classList.toggle('on', office === 'evening');
    $('bcp-title').textContent = office === 'morning' ? 'Morning Prayer' : 'Evening Prayer';
    $('bcp-date').textContent = longDate(now);
    $('office').innerHTML = '<p class="muted">Opening…</p>';
    try {
      const r = await BCP.render($('office'), now, office);
      $('office').dataset.office = office;
      $('bcp-lit').textContent = r.liturgical;
      $('bcp-day').textContent = r.saint ? r.saint.replace(/^St\. /, 'Saint ') : '';
    } catch {
      $('office').innerHTML = '<p>Common Prayer could not be opened. Please check your connection and try again.</p>';
      $('office').dataset.office = '';
    }
  }
  $('rs-bible').addEventListener('click', () => setSection('bible'));
  $('rs-bcp').addEventListener('click', () => { setSection('bcp'); window.scrollTo(0, 0); });
  $('of-m').addEventListener('click', () => { office = 'morning'; openOffice(true); });
  $('of-e').addEventListener('click', () => { office = 'evening'; openOffice(true); });

  applySize();
  return { open: () => setSection(section), savedScroll: () => section === 'bible' ? (st.scroll || 0) : 0 };
})();

/* =====================================================
   NOTES: one page for each day
   ===================================================== */
const Notes = (() => {
  const N = () => Store.Data.notes;
  let today = dayKey(), current = today, saveT;
  const sessionsOn = k => Store.Data.sessions.filter(x => x.start.slice(0, 10) === k);
  const prayedLine = k => {
    const s = sessionsOn(k); if (!s.length) return '';
    const m = s.reduce((a, x) => a + x.minutes, 0);
    return `Prayed ${s.length === 1 ? 'once' : s.length + ' times'}, ${m} ${m === 1 ? 'minute' : 'minutes'}`;
  };
  const escH = t => t.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  function render() {
    const d = fromKey(current);
    $('note-h').textContent = longDate(d);
    $('note-sub').textContent = current === today ? 'Today' : '';
    $('prayed').textContent = prayedLine(current);
    $('totoday').hidden = current === today;
    $('note').value = N()[current] || '';
    $('saved').textContent = '';
    grow();
    const keys = new Set([...Object.keys(N()), ...Store.Data.sessions.map(x => x.start.slice(0, 10))]);
    const days = [...keys].filter(k => k !== current && ((N()[k] || '').trim() || sessionsOn(k).length)).sort().reverse();
    $('noentries').hidden = days.length > 0;
    $('entries').innerHTML = days.map(k => {
      const first = escH((N()[k] || '').trim().split('\n')[0]);
      const p = prayedLine(k);
      return `<li><button data-k="${k}"><span class="d">${longDate(fromKey(k))}</span><span class="p">${[p, first].filter(Boolean).join(' · ')}</span></button></li>`;
    }).join('');
  }
  function grow() { const t = $('note'); t.style.height = 'auto'; t.style.height = Math.max(t.scrollHeight, window.innerHeight * 0.46) + 'px'; }
  async function persist() {
    const v = $('note').value;
    if ((N()[current] || '') === v) return;
    try { await Store.saveNote(current, v); $('saved').textContent = 'Saved'; }
    catch { $('saved').textContent = 'Could not save. Please try again.'; }
  }
  $('note').addEventListener('input', () => { grow(); $('saved').textContent = ''; clearTimeout(saveT); saveT = setTimeout(persist, 400); });
  $('note').addEventListener('blur', () => { clearTimeout(saveT); persist(); });
  $('entries').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    clearTimeout(saveT); await persist();
    current = b.dataset.k; render(); window.scrollTo(0, 0);
  });
  $('totoday').addEventListener('click', async () => { clearTimeout(saveT); await persist(); current = today; render(); });

  function csv() {
    const q = s => '"' + String(s).replace(/"/g, '""') + '"';
    const keys = new Set([...Object.keys(N()), ...Store.Data.sessions.map(x => x.start.slice(0, 10))]);
    const rows = [...keys].sort().map(k => {
      const s = sessionsOn(k);
      const times = s.map(x => `${x.start.slice(11, 16) || 'time not kept'} (${x.minutes} min)`).join('; ');
      return [k, s.length, s.reduce((a, x) => a + x.minutes, 0), q(times), q((N()[k] || '').replace(/\r?\n/g, '\r\n'))].join(',');
    });
    return '\ufeff' + ['Date,Prayer sessions,Minutes prayed,Session times,Note', ...rows].join('\r\n') + '\r\n';
  }
  $('export').addEventListener('click', async () => {
    clearTimeout(saveT); await persist();
    if (!Object.keys(N()).length && !Store.Data.sessions.length) { toast('There is nothing to download yet'); return; }
    const name = `prayer-record-${today}.csv`;
    const file = new File([csv()], name, { type: 'text/csv' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Prayer record' }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  });
  function rollDay() {
    const k = dayKey();
    if (k !== today) { const wasToday = current === today; today = k; if (wasToday) current = today; if ($('v-notes').classList.contains('on')) render(); }
  }
  Store.onChange(() => { if ($('v-notes').classList.contains('on') && document.activeElement !== $('note')) render(); renderLog(); });
  async function storageNote() {
    const p = await Store.persisted();
    if (Store.Auth.token) { $('storenote').textContent = 'Notes and prayer times are kept with your account and synced across your devices.'; return; }
    $('storenote').textContent = Store.usingFallback
      ? 'Notes are kept in this browser’s basic storage. Download a copy from time to time.'
      : p ? 'Notes and prayer times are kept safely on this device. Download a copy from time to time as a backup.'
          : 'Notes and prayer times are kept on this device. Download a copy from time to time as a backup.';
  }
  return { open() { rollDay(); current = today; render(); storageNote(); }, rollDay };
})();

/* ---------- start ---------- */
renderSettings();
renderBells();
Store.init().then(() => { renderLog(); show(location.hash.slice(1)); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
