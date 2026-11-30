/* Sign in, sign up and profile. One screen for each step. */
{
'use strict';
const $ = id => document.getElementById(id);
const S = window.Store;
const screens = ['s-email', 's-code', 's-name', 's-pic', 's-profile'];
let email = '', saints = [], chosen = null, flow = 'signup';

function go(id) {
  for (const s of screens) $(s).hidden = s !== id;
  $('acct').scrollTo(0, 0);
  const f = $(id).querySelector('input:not([type=file])');
  if (f) setTimeout(() => f.focus(), 50);
  $('acctclose').textContent = id === 's-email' && !S.Auth.token ? 'Not now' : 'Close';
}
function openSheet(id) { $('acct').classList.add('on'); document.body.style.overflow = 'hidden'; go(id); }
function closeSheet() { $('acct').classList.remove('on'); document.body.style.overflow = ''; S.ls.set('signinSeen', true); }
const err = (id, m) => { $(id).textContent = m || ''; };
async function busy(btn, fn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = '…';
  try { await fn(); } finally { btn.disabled = false; btn.textContent = t; }
}

/* the round picture beside the title */
function paintMe(el, user) {
  const url = user && S.avatarURL(user.avatar);
  el.style.backgroundImage = url ? `url("${url}")` : '';
  el.textContent = url ? '' : ((user && user.name) ? user.name.trim()[0].toUpperCase() : '•');
}
function refreshButton() {
  const b = $('mebtn');
  b.hidden = !S.hasServer;
  paintMe(b, S.Auth.user);
  b.setAttribute('aria-label', S.Auth.user ? 'Your account' : 'Sign in');
}

/* step 1: email */
$('s-email').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('f-email').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return err('e-email', 'Please enter a valid email address.');
  err('e-email');
  busy(e.submitter || $('s-email').querySelector('button'), async () => {
    try { await S.startSignIn(v); email = v; $('code-to').textContent = v; $('f-code').value = ''; err('e-code'); go('s-code'); }
    catch (x) { err('e-email', x.message); }
  });
});

/* step 2: code */
$('f-code').addEventListener('input', () => {
  $('f-code').value = $('f-code').value.replace(/\D/g, '').slice(0, 6);
  if ($('f-code').value.length === 6) $('s-code').requestSubmit();
});
$('s-code').addEventListener('submit', e => {
  e.preventDefault();
  const code = $('f-code').value;
  if (code.length !== 6) return err('e-code', 'Please enter the six-digit code.');
  busy($('s-code').querySelector('button[type=submit]'), async () => {
    try {
      const r = await S.verify(email, code);
      refreshButton();
      if (!r.user.name) { flow = 'signup'; $('f-name').value = ''; go('s-name'); }
      else showProfile();
    } catch (x) { err('e-code', x.message); }
  });
});
$('resend').addEventListener('click', async () => {
  try { await S.startSignIn(email); err('e-code', 'A new code is on its way.'); } catch (x) { err('e-code', x.message); }
});
$('backemail').addEventListener('click', () => go('s-email'));

/* step 3: public name */
$('s-name').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('f-name').value.replace(/\s+/g, ' ').trim();
  if (!v) return err('e-name', 'Please enter a name.');
  busy($('s-name').querySelector('button'), async () => {
    try { await S.updateProfile({ name: v }); err('e-name'); refreshButton(); if (flow === 'signup') openPic(); else showProfile(); }
    catch (x) { err('e-name', x.message); }
  });
});

/* step 4: picture */
async function loadSaints() {
  if (saints.length) return;
  try { saints = await (await fetch('saints/saints.json')).json(); } catch { saints = []; }
}
async function openPic() {
  await loadSaints();
  const cur = S.Auth.user && S.Auth.user.avatar;
  chosen = cur && cur.startsWith('saint:') ? cur.slice(6) : null;
  $('pic-step').hidden = flow !== 'signup';
  $('picskip').hidden = flow !== 'signup';
  $('picdone').textContent = flow === 'signup' ? 'Done' : 'Save';
  renderSaints(); err('e-pic'); go('s-pic');
}
function renderSaints() {
  const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  $('saints').innerHTML = saints.map(s => `<button role="radio" aria-checked="${chosen === s.id}" data-id="${esc(s.id)}" title="${esc(s.work + ', ' + s.artist + ', ' + s.date)}">
    <img src="saints/${esc(s.id)}.jpg" alt="" loading="lazy"><span>${esc(s.name)}</span></button>`).join('');
  const c = saints.find(s => s.id === chosen);
  $('saint-credit').textContent = c ? `${c.name}: from ${c.work}, ${c.artist}, ${c.date}.` : saints.length ? 'Each picture is a detail from a work of Christian art in the public domain.' : '';
}
$('saints').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  chosen = chosen === b.dataset.id ? null : b.dataset.id; renderSaints();
});
$('picdone').addEventListener('click', () => busy($('picdone'), async () => {
  try {
    if (chosen && S.Auth.user.avatar !== 'saint:' + chosen) await S.updateProfile({ avatar: 'saint:' + chosen });
    refreshButton(); finishOrProfile();
  } catch (x) { err('e-pic', x.message); }
}));
$('picskip').addEventListener('click', finishOrProfile);
function finishOrProfile() { if (flow === 'signup') { closeSheet(); toastMsg('Welcome. Your notes will now keep in step across your devices.'); } else showProfile(); }
$('f-file').addEventListener('change', async () => {
  const f = $('f-file').files[0]; $('f-file').value = '';
  if (!f) return;
  err('e-pic', 'Uploading…');
  try {
    const blob = await squareJPEG(f, 512);
    await S.uploadAvatar(blob);
    chosen = null; renderSaints(); refreshButton(); err('e-pic', 'Your picture is saved.');
  } catch (x) { err('e-pic', x.message || 'That picture could not be used.'); }
});
/* crop to the centre square and shrink, so uploads stay small */
function squareJPEG(file, size) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(img.naturalWidth, img.naturalHeight);
      const c = document.createElement('canvas'); c.width = c.height = size;
      c.getContext('2d').drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve(b) : reject(new Error('That picture could not be read.')), 'image/jpeg', 0.86);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture could not be read.')); };
    img.src = url;
  });
}

/* profile */
function showProfile() {
  const u = S.Auth.user || {};
  paintMe($('prof-pic'), u);
  $('prof-name').textContent = u.name || 'No name yet';
  $('prof-email').textContent = u.email || '';
  const st = S.status;
  $('prof-sync').textContent = st.error === 'offline' ? 'Offline. Changes will be sent when you are connected.'
    : st.error ? 'Your notes could not be synced just now. The app will try again.'
    : st.lastSync ? 'Your notes and prayer times are synced across your devices.' : 'Syncing…';
  $('delconfirm').hidden = true;
  go('s-profile');
}
$('editname').addEventListener('click', () => { flow = 'edit'; $('f-name').value = (S.Auth.user || {}).name || ''; go('s-name'); });
$('editpic').addEventListener('click', () => { flow = 'edit'; openPic(); });
$('signout').addEventListener('click', async () => { await S.signOut(); refreshButton(); closeSheet(); toastMsg('Signed out'); });
$('signoutclear').addEventListener('click', async () => { await S.signOut(); await S.forgetDevice(); refreshButton(); closeSheet(); toastMsg('Signed out and cleared from this device'); });
$('delacct').addEventListener('click', () => { $('delconfirm').hidden = false; });
$('delno').addEventListener('click', () => { $('delconfirm').hidden = true; });
$('delyes').addEventListener('click', () => busy($('delyes'), async () => {
  try { await S.deleteAccount(); refreshButton(); closeSheet(); toastMsg('Your account has been deleted'); }
  catch (x) { $('prof-sync').textContent = x.message; }
}));

$('acctclose').addEventListener('click', closeSheet);
$('mebtn').addEventListener('click', () => {
  if (!S.Auth.token) return openSheet('s-email');
  if (!S.Auth.user || !S.Auth.user.name) { flow = 'signup'; return openSheet('s-name'); }
  openSheet('s-profile'); showProfile();
});
function toastMsg(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); setTimeout(() => t.classList.remove('on'), 2600); }

S.onChange(refreshButton);
/* first launch: offer sign-in once the data has loaded */
const ready = setInterval(() => {
  if (!document.querySelector('.view.on')) return;
  clearInterval(ready);
  refreshButton();
  if (S.hasServer && !S.Auth.token && !S.ls.get('signinSeen', false)) openSheet('s-email');
  else if (S.Auth.token && S.Auth.user && !S.Auth.user.name) { flow = 'signup'; openSheet('s-name'); }
}, 100);
}
