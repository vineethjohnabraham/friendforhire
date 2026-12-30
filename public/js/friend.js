import { $, $$, api, chrome, photoHtml, esc, inr, toast, showFieldError, GENDER_EMOJI, whereLine } from './app.js';
import { icon } from './icons.js';

const cfg = await chrome();
const id = Number(location.pathname.split('/').pop());
let f;
try {
  f = await api(`/api/friends/${id}`);
} catch (err) {
  if (err.status === 401) { location.replace(`/join?next=${encodeURIComponent(location.pathname)}`); throw err; }
  if (err.status === 403) { $('#profile').innerHTML = `<div class="center-page"><h1>Almost there ⏳</h1><p class="lead">${esc(err.message)}</p><a class="btn" href="/me">Go to my profile</a></div>`; throw err; }
  $('#profile').innerHTML = '<div class="center-page"><h1>This friend isn\'t available 😢</h1><a class="btn" href="/browse">Browse other friends</a></div>';
  throw new Error('not found');
}
document.title = `${f.first_name}, ${f.age} · FriendForHire.in`;
const me = cfg.me;
const isMe = me && me.id === f.id;
const v = f.verified;
const st = f.story || {};
const HL = [
  ['unique_fact', 'sparkle', 'Something unique about me'],
  ['achievements', 'star', "I'm proud of"],
  ['dreams', 'sun', 'My dream'],
  ['fav_spot', 'pin', 'Favourite Bengaluru spot'],
  ['ask_me', 'message', 'Ask me about'],
].filter(([k]) => st[k]);
const highlights = HL.length ? `<div class="highlights">${HL.map(([k, ic, label]) => `<div class="hl"><span class="hl-ic">${icon(ic)}</span><div><div class="small muted">${label}</div><div>${esc(st[k])}</div></div></div>`).join('')}</div>` : '';
const tick = (ok, label) => `<div class="${ok ? 'y' : 'n'}">${ok ? '✅' : '◻️'} ${label}</div>`;

$('#profile').innerHTML = `<div class="profile">
  <div>
    <div class="ph">${photoHtml(f, f.online ? '<span class="online">Online now</span>' : '')}</div>
    ${!isMe && f.bookable ? `<a class="btn ghost" style="width:100%;margin-top:14px" href="/messages?with=${f.id}">💬 Message ${esc(f.first_name)}</a>` : ''}
    <div class="card" style="margin-top:16px">
      <b>Verification</b>
      <div class="verif">${f.demo ? '<div class="n">◻️ Unverified profile</div><div class="small muted">This is a preview profile, not a verified member, so booking and messages are off.</div>' : `${tick(v.selfie, 'Live selfie matched to photo')}${tick(v.email, 'Email confirmed')}${tick(v.linkedin, 'LinkedIn linked')}${tick(v.instagram, 'Instagram linked')}`}</div>
    </div>
  </div>
  <div>
    <span class="tag">${GENDER_EMOJI[f.gender] || ''} ${esc(cfg.genders[f.gender])} · ${f.age}</span>
    <h1 class="mega" style="font-size:clamp(40px,6vw,72px);margin:14px 0">${esc(f.first_name)} <span class="pink">✦</span></h1>
    ${st.occupation ? `<p class="occ">${icon('briefcase')} ${esc(st.occupation)}</p>` : ''}
    <p style="font-size:20px">${esc(f.tagline)}</p>
    <p class="muted">${whereLine(f)}${f.languages ? ` · ${icon('chat2', 'ic sm')} ${esc(f.languages)}` : ''}${f.meetups ? ` · ${icon('heart', 'ic sm')} ${f.meetups} meetups` : ''}</p>
    ${f.bio ? `<div class="card glow" style="margin:22px 0"><p style="white-space:pre-line;margin:0">${esc(f.bio)}</p></div>` : ''}
    ${highlights}
    <h3>Down for</h3>
    <div class="chips">${f.activities.map((a) => `<span class="chip on">${esc(a)}</span>`).join('')}</div>
    ${!f.demo && !f.bookable && !isMe ? `<div class="card" style="margin-top:26px"><b>◻️ Not verified yet</b><p class="muted" style="margin:6px 0 0">${esc(f.first_name)} joined recently and is waiting for our live-selfie check. Booking and messages open as soon as they're verified.</p><a class="btn small" style="margin-top:12px" href="/browse">See verified friends</a></div>` : ''}
    ${f.demo ? `<div class="card" style="margin-top:26px"><b>◻️ Unverified profile</b><p class="muted" style="margin:6px 0 0">This is a preview profile, not a verified member, so it can't be booked or messaged. Look for the <b>✓ Verified</b> badge to book a real, checked friend.</p><a class="btn small" style="margin-top:12px" href="/browse">See verified friends</a></div>` : ''}
    ${f.is_friend && !isMe && f.bookable ? `<div class="card glow book" id="book">
      <div class="book-head"><div><h2 style="margin:0">Book ${esc(f.first_name)}</h2><div class="small muted">Strictly platonic · public places · pay after you meet</div></div>
        <div><span class="rate" style="font:800 30px var(--display);color:var(--pink)">${inr(f.rate)}</span><span class="muted">/hour</span></div></div>
      <div class="small muted" style="margin:14px 0 6px">1. Pick a day</div>
      <div class="days" id="days"></div>
      <div class="small muted" style="margin:16px 0 6px">2. Pick a start time</div>
      <div class="slots" id="slots"></div>
      <form id="hire-form" class="hidden" novalidate>
        <div class="small muted" style="margin:16px 0 6px">3. The plan</div>
        <div class="row">
          <div class="f"><label>How long?</label><select name="hours" id="h-hours"></select></div>
          <div class="f"><label>Activity</label><select name="activity">${f.activities.map((a) => `<option>${esc(a)}</option>`).join('')}</select></div>
        </div>
        <div class="f"><label>Where? <span class="hint">public place only — cafe, mall, park, venue</span></label><input name="place" maxlength="160" placeholder="e.g. Third Wave Coffee, 12th Main Indiranagar"></div>
        <div class="f"><label>Say hi <span class="hint">(optional)</span></label><textarea name="note" maxlength="500" placeholder="What would make this hangout great?"></textarea></div>
        <input type="hidden" name="date"><input type="hidden" name="start_time">
        <div class="f"><label class="check"><input type="checkbox" name="agree"> I confirm this meetup is strictly platonic, in a public place, and I'll follow the community rules.</label></div>
        <div class="book-foot"><div><b id="h-when"></b><div>Total <b class="pink" id="h-total"></b></div></div><button class="btn">Request booking 🚀</button></div>
      </form>
    </div>` : ''}
    <p class="small" style="margin-top:20px"><a href="#" id="report-link">🚩 Report this profile</a></p>
  </div></div>`;

// ---- booking: days → slots → plan
const form = $('#hire-form');
if (form) {
  const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  let first = todayIST;
  if (f.residency === 'visiting' && f.visit_from > first) first = f.visit_from;
  const days = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(first, i);
    if (f.residency === 'visiting' && d > f.visit_to) break;
    days.push(d);
  }
  const label = (d) => {
    const x = new Date(`${d}T12:00:00Z`);
    return { wd: d === todayIST ? 'Today' : x.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }), day: x.getUTCDate(), mon: x.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }) };
  };
  $('#days').innerHTML = days.map((d) => { const l = label(d); return `<button type="button" class="day" data-d="${d}"><span>${l.wd}</span><b>${l.day}</b><span>${l.mon}</span></button>`; }).join('')
    || '<p class="muted">No dates available right now.</p>';

  let picked = null;
  const pretty = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const ampm = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
  const total = () => {
    $('#h-total').textContent = inr(f.rate * Number(form.hours.value || 1));
    $('#h-when').textContent = picked ? `${pretty(form.date.value)}, ${ampm(picked.time)} · ${form.hours.value} hr` : '';
  };
  form.hours.addEventListener('change', total);

  async function loadDay(d) {
    $$('#days .day').forEach((b) => b.classList.toggle('on', b.dataset.d === d));
    form.classList.add('hidden');
    picked = null;
    $('#slots').innerHTML = '<span class="muted small">Loading…</span>';
    try {
      const r = await api(`/api/friends/${f.id}/slots?date=${d}`);
      form.date.value = d;
      $('#slots').innerHTML = r.slots.length
        ? r.slots.map((s) => `<button type="button" class="slot" data-t="${s.time}" data-max="${s.max_hours}">${ampm(s.time)}</button>`).join('')
        : `<p class="muted small">${esc(f.first_name)} has no free times on this day. Try another day.</p>`;
    } catch (err) { $('#slots').innerHTML = `<p class="muted small">${esc(err.message)}</p>`; }
  }
  $('#days').addEventListener('click', (e) => { const b = e.target.closest('.day'); if (b) loadDay(b.dataset.d); });
  $('#slots').addEventListener('click', (e) => {
    const b = e.target.closest('.slot');
    if (!b) return;
    $$('#slots .slot').forEach((x) => x.classList.toggle('on', x === b));
    picked = { time: b.dataset.t, max: Number(b.dataset.max) };
    form.start_time.value = picked.time;
    const keep = Math.min(Number(form.hours.value) || 2, picked.max);
    form.hours.innerHTML = Array.from({ length: picked.max }, (_, i) => i + 1).map((h) => `<option value="${h}" ${h === keep ? 'selected' : ''}>${h} hour${h > 1 ? 's' : ''}</option>`).join('');
    form.classList.remove('hidden');
    total();
  });
  if (days.length) loadDay(days[0]);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!me) { location.href = `/join?next=${encodeURIComponent(location.pathname)}`; return; }
    if (!me.active) { toast(me.status === 'approved' ? 'Your joining fee is pending, so you can\'t book yet.' : 'You can book once your profile is verified. Hang tight! ⏳', true); return; }
    const body = Object.fromEntries(new FormData(form));
    body.agree = form.agree.checked;
    body.friend_id = f.id;
    body.hours = Number(body.hours);
    try {
      const r = await api('/api/hires', { method: 'POST', body });
      location.href = `/me?requested=${r.id}#hires`;
    } catch (err) {
      if (err.field === 'start_time' || err.field === 'date') loadDay(form.date.value);
      if (!showFieldError(form, err.field, err.message)) toast(err.message, true);
    }
  });
}

// ---- report dialog
const rd = $('#report-dlg');
$('#r-name').textContent = f.first_name;
$('#r-reason').innerHTML = cfg.reportReasons.map((r) => `<option>${esc(r)}</option>`).join('');
$('#report-link').addEventListener('click', (e) => {
  e.preventDefault();
  if (!me) { location.href = '/login'; return; }
  rd.showModal();
});
$('#r-cancel').addEventListener('click', () => rd.close());
$('#report-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/reports', { method: 'POST', body: { target_id: f.id, ...Object.fromEntries(new FormData(e.target)) } });
    rd.close();
    toast('Thanks. Our team will look at this quickly 🛡️');
  } catch (err) { toast(err.message, true); }
});
