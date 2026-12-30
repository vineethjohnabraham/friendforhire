// Shared bits for every page: API helper, top bar, footer, toasts, friend cards.
import { icon } from './icons.js';
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || 'Something went wrong');
    e.field = data.field;
    e.status = res.status;
    throw e;
  }
  return data;
}

let toastTimer;
export function toast(msg, err = false) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.append(t); }
  t.textContent = msg;
  t.classList.toggle('err', err);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
}

const HUES = ['#ff2d95', '#b14dff', '#ff7a3d', '#3dc2ff', '#ff4d6d', '#8a5cff'];
/** Photo, or a neon gradient with initials when there's none yet. */
export function photoHtml(p, extra = '') {
  if (p.photo) return `<img src="${esc(p.photo)}" alt="${esc(p.first_name || p.name)}" loading="lazy">${extra}`;
  const c = HUES[(p.id || 0) % HUES.length];
  return `<div class="silhouette" style="background:radial-gradient(circle at 50% 30%, ${c}55, #14101c 70%)"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="36" r="18"/><path d="M14 98c2-24 17-36 36-36s34 12 36 36z"/></svg></div>${extra}`;
}

export const GENDER_EMOJI = { boy: '', girl: '', nonbinary: '' };
export const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

/** Shown instead of member profiles to visitors and to members who are not approved yet. */
export function lockedCard(err) {
  const join = err && err.status === 401;
  const msg = join ? 'Member profiles are only visible to verified members. Join free, pass our quick live-selfie check, and start browsing once our team approves you.'
    : (err && err.message) || 'Something went wrong. Please try again.';
  const ctas = join ? '<a class="btn" href="/join">Join free</a> <a class="btn ghost" href="/login">Log in</a>' : err && err.status === 403 ? '<a class="btn" href="/me">Go to my profile</a>' : '';
  return `<div class="card locked-card" style="grid-column:1/-1">
    <div class="lock-ic" aria-hidden="true">${join ? '🔒' : '⏳'}</div>
    <h3>${join ? 'Members only, for everyone\'s safety' : 'Almost there'}</h3>
    <p class="muted">${esc(msg)}</p><p>${ctas}</p></div>`;
}

export function friendCard(f) {
  const overlay = `${f.verified?.selfie ? '<span class="badge">✓ Verified</span>' : '<span class="badge unverified">Unverified</span>'}${f.online ? '<span class="online">Online</span>' : ''}
    <div class="shade"><div class="name">${esc(f.first_name)}, ${f.age} ${GENDER_EMOJI[f.gender] || ''}</div><div class="where">${whereLine(f)}</div></div>`;
  const href = loggedIn ? `/friend/${f.id}` : `/join?next=${encodeURIComponent(`/friend/${f.id}`)}`;
  return `<a class="fcard" href="${href}"${loggedIn ? '' : ' title="Join free to see the full profile"'}>
    <div class="ph">${photoHtml(f, overlay)}</div>
    <div class="meta">
      <div class="tagline">${esc(f.tagline)}</div>
      <div class="bottom"><span class="rate">${inr(f.rate)}<small>/hr</small></span><span class="tag">${esc((f.activities || [])[0] || 'Hang out')}</span></div>
    </div></a>`;
}

let loggedIn = false;
let configPromise;
export const config = () => (configPromise ||= api('/api/config'));

/** Draws the offer bar, top nav and footer around the page content. */
export async function chrome() {
  const cfg = await config();
  const me = cfg.me;
  loggedIn = Boolean(me);
  const offer = cfg.offer.active
    ? `<div class="offer-bar">${icon('sparkle')} <b>NEW YEAR OFFER</b> · ZERO joining fee (save ${inr(cfg.offer.fee)}) for everyone who joins by ${new Date(cfg.offer.ends + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>`
    : '';
  const right = me
    ? `<a href="/browse" class="hide-m">Browse</a>${me.admin ? `<a href="/admin" class="nav-ic" title="Admin">${icon('shield')}<span class="hide-m"> Admin</span></a>` : ''}${me.id ? `<a href="/messages" class="nav-ic" title="Messages">${icon('message')}<span class="hide-m"> Messages</span>${me.unread ? `<i class="badge-n">${me.unread}</i>` : ''}</a><a href="/me#hires" class="nav-ic" title="My hangouts">${icon('calendar')}<span class="hide-m"> Hangouts</span>${me.requests ? `<i class="badge-n">${me.requests}</i>` : ''}</a>` : ''}${me.id ? `<a href="/me" title="My profile">${me.photo ? `<img class="avatar-mini" src="${esc(me.photo)}" alt="">` : `Hi ${esc(me.first_name)}`}</a>` : ''}<a class="btn small ghost" href="#" id="nav-logout">Log out</a>`
    : '<a href="/browse" class="hide-m">Browse</a><a href="/rules" class="hide-m">Safety</a><a class="btn small ghost" href="/login">Log in</a><a class="btn small" href="/join">Join free</a>';
  const imp = me?.impersonating ? `<div class="imp-bar">${icon('eye')} You're viewing the site as <b>${esc(me.impersonating)}</b>. Anything you do happens as them. <button class="btn small" id="imp-back" type="button">Back to admin</button></div>` : '';
  document.body.insertAdjacentHTML('afterbegin', `${imp}${offer}<nav class="top"><div class="wrap">
    <a class="logo" href="/"><img class="logo-mark" src="/img/favicon.svg" alt=""> friend<span>for</span>hire<small>.in</small></a>
    <div class="links">${right}</div></div></nav>`);
  document.body.insertAdjacentHTML('beforeend', `<footer><div class="wrap">
    <div><a class="logo" href="/"><img class="logo-mark" src="/img/favicon.svg" alt=""> friend<span>for</span>hire<small>.in</small></a><p>Rent a bestie in Bengaluru. Strictly platonic.<br>Questions? <a href="mailto:hello@friendforhire.in">hello@friendforhire.in</a></p></div>
    <div><a href="/browse">Browse friends</a><a href="/join">Become a friend</a><a href="/rules">Rules & safety</a><a href="/rules#terms">Terms</a><a href="/rules#privacy">Privacy</a>
    <p class="small">© ${new Date().getFullYear()} FriendForHire.in · 18+ only</p></div></div></footer>`);
  $('#imp-back')?.addEventListener('click', async () => { const r = await api('/api/admin/back', { method: 'POST', body: {} }); location.href = r.next; });
  $('#nav-logout')?.addEventListener('click', async (e) => {
    e.preventDefault();
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    location.href = '/';
  });
  watchRelease(cfg.release);
  return cfg;
}

export function showFieldError(form, field, msg) {
  $$('.has-error', form).forEach((el) => el.classList.remove('has-error'));
  $$('.field-error', form).forEach((el) => { el.textContent = ''; });
  if (!field) return;
  const input = form.querySelector(`[name="${field}"]`);
  const wrap = input?.closest('.f') || input?.parentElement;
  if (!wrap) return false;
  wrap.classList.add('has-error');
  let err = $('.field-error', wrap);
  if (!err) { err = document.createElement('div'); err.className = 'field-error'; wrap.append(err); }
  err.textContent = msg;
  input.focus?.();
  return true;
}

/** Shrinks a picked image to a square JPEG (data URL) so uploads stay small. */
export function squareJpeg(source, size = 720) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  const s = Math.min(w, h);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').drawImage(source, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  return c.toDataURL('image/jpeg', 0.86);
}

export function loadFileImage(file) {
  return new Promise((ok, fail) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return fail(new Error('Choose a JPG, PNG or WebP photo'));
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error("Couldn't read that photo"));
    img.src = URL.createObjectURL(file);
  });
}

const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
/** "🏠 Local · Indiranagar" or "✈️ Visiting from Goa · 2 Jan – 12 Jan". */
export function whereLine(p) {
  if (p.residency === 'visiting') return `${icon('plane', 'ic sm')} Visiting from ${esc(p.home_city)} · ${shortDate(p.visit_from)} – ${shortDate(p.visit_to)}`;
  return `${icon('home', 'ic sm')} Bengaluru local${p.locality ? ` · ${esc(p.locality)}` : ''}${p.home_city && !/bengaluru|bangalore/i.test(p.home_city) ? ` · from ${esc(p.home_city)}` : ''}`;
}

/** Hooks up the local / visiting switch used on sign-up and profile edit. */
export function residencySwitch(form, localities) {
  form.locality.insertAdjacentHTML('beforeend', localities.map((l) => `<option>${esc(l)}</option>`).join(''));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  form.visit_to.min = today;
  const set = (v) => {
    form.residency.value = v;
    $$('#res-seg button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    $('.visit-only', form).classList.toggle('hidden', v !== 'visiting');
    $('.local-lbl', form).classList.toggle('hidden', v === 'visiting');
    $('.visit-lbl', form).classList.toggle('hidden', v !== 'visiting');
  };
  $('#res-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) set(b.dataset.v); });
  return set;
}

// When the site is updated while this page is open, offer a one-click reload.
function watchRelease(current) {
  if (!current) return;
  let shown = false;
  const check = async () => {
    if (shown || document.hidden) return;
    try {
      const r = await fetch('/api/version', { cache: 'no-store' }).then((x) => x.json());
      if (r.release && r.release !== current) show();
    } catch { /* offline or restarting: try again later */ }
  };
  const show = () => {
    shown = true;
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.innerHTML = '<span>' + icon('sparkle') + ' FriendForHire was just updated.</span><button class="btn small" type="button">Reload now</button><button class="x" type="button" aria-label="Later">×</button>';
    bar.querySelector('.btn').addEventListener('click', async () => {
      try { if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k); } catch { /* ignore */ }
      location.reload();
    });
    bar.querySelector('.x').addEventListener('click', () => bar.remove());
    document.body.append(bar);
  };
  setInterval(check, 60000);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
}
