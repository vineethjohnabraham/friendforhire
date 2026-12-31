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

// ---- locked preview: blurred, made-up portraits (never a real member's photo)
const SKIN = ['#8d5524', '#a0673f', '#b5784a', '#c68642', '#d39a6a', '#7a4a2a'];
const HAIR = ['#120c0a', '#1d1310', '#2a1a12', '#3a2418'];
const TOPS = ['#ff2d95', '#7c3aed', '#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#f5f5f5', '#1f2937', '#eab308', '#ec4899'];
const BGS = [['#3b1d4a', '#f2a65a'], ['#123049', '#7dd3fc'], ['#2d1b12', '#fbbf24'], ['#1e293b', '#f472b6'], ['#14342b', '#a3e635'], ['#3f1d2b', '#fda4af'], ['#1f1f3a', '#c4b5fd'], ['#2b2118', '#fde68a']];

function portrait(seed, gender) {
  let s = (seed + 1) * 9301 + 49297;
  const r = (n) => { s = (s * 9301 + 49297) % 233280; return Math.floor((s / 233280) * n); };
  const [bg1, bg2] = BGS[r(BGS.length)];
  const skin = SKIN[r(SKIN.length)]; const hair = HAIR[r(HAIR.length)]; const top = TOPS[r(TOPS.length)];
  const girl = gender === 'girl' || (gender !== 'boy' && r(2) === 0);
  const tilt = r(9) - 4; const x = 50 + r(11) - 5;
  const bokeh = Array.from({ length: 6 }, () => `<circle cx="${r(100)}" cy="${r(60)}" r="${6 + r(12)}" fill="${[bg2, '#fff', '#ffd6a5'][r(3)]}" opacity=".${3 + r(4)}"/>`).join('');
  const back = girl ? `<path d="M${x - 21} 40 q-4 34 -10 58 h62 q-6 -24 -10 -58 z" fill="${hair}"/>` : '';
  const front = girl ? `<path d="M${x - 19} 38 q2 -22 19 -22 q19 0 20 22 q-8 -12 -20 -12 q-12 0 -19 12z" fill="${hair}"/>`
    : `<path d="M${x - 17} 36 q0 -19 17 -19 q17 0 17 19 q-5 -9 -17 -9 q-12 0 -17 9z" fill="${hair}"/>`;
  return `<svg class="teaser-art" viewBox="0 0 100 125" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="g${seed}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient></defs>
    <rect width="100" height="125" fill="url(#g${seed})"/>${bokeh}
    <g transform="rotate(${tilt} 50 70)">${back}
      <rect x="${x - 6}" y="52" width="12" height="14" fill="${skin}"/>
      <path d="M${x - 34} 125 q2 -52 34 -56 q32 4 34 56 z" fill="${top}"/>
      <ellipse cx="${x}" cy="40" rx="16" ry="19" fill="${skin}"/>${front}</g></svg>`;
}

/** Blurred preview cards shown instead of Browse to visitors and to members waiting for approval. */
export async function teaserGrid(err, limit = 24) {
  const join = !err || err.status === 401;
  let t = { total: 0, cards: [] };
  try { t = await api('/api/teaser'); } catch { /* show the banner alone */ }
  const href = join ? '/join' : '/me';
  const cta = join ? 'Join free to unlock' : 'Unlocks once approved';
  const banner = `<div class="card teaser-banner" style="grid-column:1/-1">
    <div><h3>🔒 ${t.total ? `${t.total.toLocaleString('en-IN')} members are waiting to meet you` : 'Members only, for everyone\'s safety'}</h3>
    <p class="muted">${join ? 'Photos and profiles are only visible to verified members. Join free, pass our quick live-selfie check, and unlock everyone once our team approves you.' : esc(err.message)}</p></div>
    <p class="teaser-ctas">${join ? '<a class="btn" href="/join">Join free &amp; unlock</a><a class="btn ghost" href="/login">Log in</a>' : '<a class="btn" href="/me">Go to my profile</a>'}</p></div>`;
  const cards = t.cards.slice(0, limit).map((c) => `<a class="fcard teaser" href="${href}" title="${cta}">
    <div class="ph">${portrait(c.k, c.gender)}
      ${c.verified ? '<span class="badge">✓ Verified</span>' : ''}${c.online ? '<span class="online">Online</span>' : ''}
      <span class="lock-pill">${icon('lock', 'ic sm')} ${cta}</span>
      <div class="shade"><div class="name">${esc(c.initial)}<span class="blur-txt">●●●●</span>, ${c.age} ${GENDER_EMOJI[c.gender] || ''}</div><div class="where">${esc(c.where || 'Bengaluru')}</div></div></div>
    <div class="meta"><div class="tagline"><span class="blur-txt">Loves long chats over filter coffee and weekend plans</span></div>
      <div class="bottom"><span class="rate">${inr(c.rate)}<small>/hr</small></span><span class="tag">${esc(c.activity)}</span></div></div></a>`).join('');
  return banner + cards;
}
