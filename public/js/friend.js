import { $, api, chrome, photoHtml, esc, inr, toast, showFieldError, GENDER_EMOJI, whereLine } from './app.js';

const cfg = await chrome();
const id = Number(location.pathname.split('/').pop());
let f;
try {
  f = await api(`/api/friends/${id}`);
} catch (err) {
  if (err.status === 401) { location.replace(`/join?next=${encodeURIComponent(location.pathname)}`); throw err; }
  $('#profile').innerHTML = '<div class="center-page"><h1>This friend isn\'t available 😢</h1><a class="btn" href="/browse">Browse other friends</a></div>';
  throw new Error('not found');
}
document.title = `${f.first_name}, ${f.age} · FriendForHire.in`;
const v = f.verified;
const tick = (ok, label) => `<div class="${ok ? 'y' : 'n'}">${ok ? '✅' : '◻️'} ${label}</div>`;
$('#profile').innerHTML = `<div class="profile">
  <div>
    <div class="ph">${photoHtml(f, f.online ? '<span class="online">Online now</span>' : '')}</div>
    <div class="card" style="margin-top:16px">
      <b>Verification</b>
      <div class="verif">${tick(v.selfie, 'Live selfie matched to photo')}${tick(v.email, 'Email confirmed')}${tick(v.linkedin, 'LinkedIn linked')}${tick(v.instagram, 'Instagram linked')}</div>
    </div>
  </div>
  <div>
    <span class="tag">${GENDER_EMOJI[f.gender] || ''} ${esc(cfg.genders[f.gender])} · ${f.age}</span>
    <h1 class="mega" style="font-size:clamp(40px,6vw,72px);margin:14px 0">${esc(f.first_name)} <span class="pink">✦</span></h1>
    <p style="font-size:20px">${esc(f.tagline)}</p>
    <p class="muted">${whereLine(f)}${f.languages ? ` · 🗣️ ${esc(f.languages)}` : ''}${f.meetups ? ` · 🤝 ${f.meetups} meetups` : ''}</p>
    <div class="card glow" style="margin:22px 0">
      <p style="white-space:pre-line;margin:0">${esc(f.bio)}</p>
    </div>
    <h3>Down for</h3>
    <div class="chips">${f.activities.map((a) => `<span class="chip on">${esc(a)}</span>`).join('')}</div>
    ${f.is_friend ? `<div class="card" style="margin-top:26px;display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap">
      <div><span class="rate" style="font:900 34px var(--display);color:var(--pink)">${inr(f.rate)}</span><span class="muted">/hour</span><div class="small muted">Strictly platonic · public places · 8 am – 10 pm</div></div>
      <button class="btn" id="hire-btn">Hire ${esc(f.first_name)} as a friend 💖</button></div>` : ''}
    <p class="small" style="margin-top:20px"><a href="#" id="report-link">🚩 Report this profile</a></p>
    ${f.demo ? '<p class="small muted">Sample profile for preview.</p>' : ''}
  </div></div>`;

// ---- hire dialog
const dlg = $('#hire-dlg');
const form = $('#hire-form');
$('#h-name').textContent = f.first_name;
$('#h-act').innerHTML = f.activities.map((a) => `<option>${esc(a)}</option>`).join('');
const times = [];
for (let m = 8 * 60; m <= 21 * 60; m += 30) times.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
$('#h-time').innerHTML = times.map((t) => `<option ${t === '17:00' ? 'selected' : ''}>${t}</option>`).join('');
$('#h-hours').innerHTML = [1, 2, 3, 4, 5, 6].map((h) => `<option value="${h}" ${h === 2 ? 'selected' : ''}>${h} hour${h > 1 ? 's' : ''}</option>`).join('');
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
form.date.min = f.residency === 'visiting' && f.visit_from > today ? f.visit_from : today;
if (f.residency === 'visiting') form.date.max = f.visit_to;
form.date.value = form.date.min;
const total = () => { $('#h-total').textContent = inr(f.rate * Number(form.hours.value)); };
form.hours.addEventListener('change', total);
total();

$('#hire-btn')?.addEventListener('click', () => {
  if (!cfg.me) { location.href = `/join?next=${encodeURIComponent(location.pathname)}`; return; }
  if (cfg.me.status !== 'approved') { toast("You can hire once your profile is verified. Hang tight! ⏳", true); return; }
  dlg.showModal();
});
$('#h-cancel').addEventListener('click', () => dlg.close());
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(form));
  body.agree = form.agree.checked;
  body.friend_id = f.id;
  body.hours = Number(body.hours);
  try {
    await api('/api/hires', { method: 'POST', body });
    dlg.close();
    toast(`Request sent to ${f.first_name}! We'll email you when they reply 🎉`);
    setTimeout(() => { location.href = '/me#hires'; }, 1500);
  } catch (err) {
    if (!showFieldError(form, err.field, err.message)) toast(err.message, true);
  }
});

// ---- report dialog
const rd = $('#report-dlg');
$('#r-name').textContent = f.first_name;
$('#r-reason').innerHTML = cfg.reportReasons.map((r) => `<option>${esc(r)}</option>`).join('');
$('#report-link').addEventListener('click', (e) => {
  e.preventDefault();
  if (!cfg.me) { location.href = '/login'; return; }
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
