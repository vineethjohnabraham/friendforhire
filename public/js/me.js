import { $, $$, api, chrome, toast, showFieldError, photoHtml, esc, inr, squareJpeg, loadFileImage, residencySwitch, whereLine } from './app.js';

const cfg = await chrome();
let me;
try { me = await api('/api/me'); } catch { location.href = '/login?next=/me'; throw new Error('login'); }
const params = new URLSearchParams(location.search);
if (params.get('verified')) toast('Email confirmed ✅');

function renderStatus() {
  const steps = [];
  if (!me.email_verified) steps.push(`📧 Confirm your email — we sent a link to <b>${esc(me.email)}</b>. <a href="#" id="resend">Send it again</a>`);
  if (me.status === 'pending') steps.push(`🕵️ Our team is checking your live selfie against your photo and socials. Usually within 24 hours.${me.status_note ? ` (${esc(me.status_note)})` : ''}`);
  if (me.status === 'rejected') steps.push(`⚠️ We couldn't verify you yet: <b>${esc(me.status_note)}</b>. Fix it below or reply to our email.`);
  if (me.status === 'approved' && me.email_verified && !me.browse?.visible && me.browse?.why?.length) steps.push(`👀 You're not listed in Browse because: ${esc(me.browse.why.join('; ').replace('chose "Only hire friends"', 'you chose “Only hire friends” (switch to “Hire & get hired” under Edit profile)'))}.`);
  if (!me.story?.unique_fact) steps.push('✨ Add <a href="#edit" id="go-story">your story</a> (something unique, what you\'re proud of, your dream) so people know why to hang out with you.');
  if (me.status === 'approved' && me.fee_status === 'due') steps.push(`💳 Your joining fee of ${inr(cfg.offer.fee)} is due. Email <a href="mailto:hello@friendforhire.in">hello@friendforhire.in</a> to pay and activate your profile.`);
  const pill = me.active ? '<span class="status-pill approved">✓ Verified &amp; live</span>' : `<span class="status-pill ${me.status === 'approved' ? 'pending' : esc(me.status)}">${me.status === 'approved' ? 'Almost there' : me.status === 'pending' ? 'Verification pending' : esc(me.status)}</span>`;
  $('#status').innerHTML = `<div class="card glow"><div class="status-card">
    <div class="ph" style="width:84px;border-radius:50%;flex:none">${photoHtml(me)}</div>
    <div style="flex:1"><h1 style="margin:0 0 6px">Hey ${esc(me.first_name)} 👋</h1><div class="small muted" style="margin-bottom:6px">${whereLine(me)}</div>${pill}
    ${me.fee_status === 'waived' ? ' <span class="tag">🎉 Joining fee waived — New Year offer</span>' : ''}</div>
    ${me.active && me.is_friend ? `<a class="btn small ghost" href="/friend/${me.id}">View my public profile</a>` : ''}</div>
    ${steps.length ? `<ul style="margin:16px 0 0;padding-left:20px">${steps.map((s) => `<li style="margin:6px 0">${s}</li>`).join('')}</ul>` : ''}</div>`;
  $('#resend')?.addEventListener('click', async (e) => {
    e.preventDefault();
    try { await api('/api/resend-verify', { method: 'POST', body: {} }); toast('Sent! Check your inbox (and spam) 📬'); } catch (err) { toast(err.message, true); }
  });
}

// ---- hires
const fmtDate = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
function statusText(h) {
  const n = esc(h.other.name);
  if (h.role === 'client') return { pending: `⏳ Waiting for ${n} to accept`, accepted: `✅ ${n} accepted. See you there!`, declined: `${n} can't make it`, cancelled: 'Cancelled', completed: 'Done 💖' }[h.status];
  return { pending: '🔔 Action needed: accept or decline', accepted: '✅ You accepted', declined: 'You declined', cancelled: 'Cancelled', completed: 'Done 💖' }[h.status];
}
let hires = [];
const openChats = new Set();
async function loadHires() {
  hires = await api('/api/hires');
  const box = $('#tab-hires');
  const justSent = Number(params.get('requested'));
  const sent = justSent && hires.find((h) => h.id === justSent);
  const banner = sent ? `<div class="card glow notice"><div class="big">📨</div><div><h2 style="margin:0 0 4px">Request sent to ${esc(sent.other.name)}!</h2>
    <div class="muted">${esc(sent.activity)} · ${fmtDate(sent.date)} at ${sent.start_time} · ${sent.hours}h · ${inr(sent.total)}</div>
    <div style="margin-top:6px">${sent.status === 'pending' ? `Now waiting for ${esc(sent.other.name)} to accept. We've emailed you a copy, and we'll email you again the moment they reply. You can also message them meanwhile.` : statusText(sent)}</div></div></div>` : '';
  if (!hires.length) {
    box.innerHTML = `<div class="card" style="text-align:center"><h3>No hangouts yet 👀</h3><p class="muted">${me.active ? 'Find someone fun to hang out with!' : 'Once you are verified you can hire friends and get hired.'}</p><a class="btn" href="/browse">Browse friends</a></div>`;
    return;
  }
  // Requests waiting for my answer first, then upcoming, then the rest
  const rank = (h) => (h.role === 'friend' && h.status === 'pending' ? 0 : ['pending', 'accepted'].includes(h.status) ? 1 : 2);
  const sorted = [...hires].sort((x, y) => rank(x) - rank(y));
  box.innerHTML = banner + sorted.map((h) => {
    const acts = [];
    if (h.role === 'friend' && h.status === 'pending') acts.push(['accept', '✓ Accept', 'ok'], ['decline', 'Decline', 'danger']);
    if (h.role === 'client' && h.status === 'accepted') acts.push(['complete', 'Mark done', 'ok']);
    if (['pending', 'accepted'].includes(h.status)) acts.push(['cancel', 'Cancel', 'dark']);
    acts.push(['report', '🚩', 'dark']);
    const attention = h.role === 'friend' && h.status === 'pending';
    return `<div class="hire${attention ? ' attention' : ''}" data-id="${h.id}">
      <div class="pic ph">${photoHtml(h.other)}</div>
      <div><b>${h.role === 'client' ? `You asked ${esc(h.other.name)} to hang out` : `${esc(h.other.name)} wants to hang out with you`}</b>
        <div style="margin:4px 0"><span class="status-pill ${h.status}">${statusText(h)}</span></div>
        <div class="small muted">${esc(h.activity)} · ${fmtDate(h.date)} at ${h.start_time} · ${h.hours}h · 📍 ${esc(h.place)} · <b class="pink">${inr(h.total)}</b></div>
        ${h.note ? `<div class="small" style="margin-top:4px">“${esc(h.note)}”</div>` : ''}</div>
      <div class="acts"><a class="btn small dark" href="/messages?with=${h.other.id}">💬 Message</a>${acts.map(([a, l, c]) => `<button class="btn small ${c}" data-act="${a}">${l}</button>`).join('')}</div>
      <div class="chat hidden"></div></div>`;
  }).join('');
}

async function toggleChat(id, keepOpen = false) {
  const row = $(`.hire[data-id="${id}"]`);
  const box = $('.chat', row);
  if (!keepOpen && !box.classList.contains('hidden')) { box.classList.add('hidden'); openChats.delete(id); return; }
  openChats.add(id);
  box.classList.remove('hidden');
  const msgs = await api(`/api/hires/${id}/messages`);
  box.innerHTML = `<div class="msgs">${msgs.map((m) => `<div class="m ${m.mine ? 'mine' : ''}">${esc(m.body)}</div>`).join('') || '<div class="small muted">Say hi and plan the details. Keep it public, keep it platonic 🤝</div>'}</div>
    <form><input name="body" maxlength="1000" placeholder="Type a message…" autocomplete="off"><button class="btn small">Send</button></form>`;
  const list = $('.msgs', box);
  list.scrollTop = list.scrollHeight;
  $('form', box).addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = e.target.body.value.trim();
    if (!body) return;
    try { await api(`/api/hires/${id}/messages`, { method: 'POST', body: { body } }); toggleChat(id, true); } catch (err) { toast(err.message, true); }
  });
}

$('#tab-hires').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = Number(b.closest('.hire').dataset.id);
  const act = b.dataset.act;
  if (act === 'chat') return toggleChat(id);
  if (act === 'report') {
    const h = hires.find((x) => x.id === id);
    const reason = prompt(`Report ${h.other.name}? Type what happened:\n\n${cfg.reportReasons.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n\nEnter the number:`);
    const r = cfg.reportReasons[Number(reason) - 1];
    if (!r) return;
    try { await api('/api/reports', { method: 'POST', body: { target_id: h.other.id, reason: r } }); toast('Reported. Our team will look into it 🛡️'); } catch (err) { toast(err.message, true); }
    return;
  }
  if (act === 'cancel' && !confirm('Cancel this hangout?')) return;
  try { await api(`/api/hires/${id}/${act}`, { method: 'POST', body: {} }); await loadHires(); toast('Done ✓'); } catch (err) { toast(err.message, true); }
});

// ---- edit
const form = $('#edit');
const setResidency = residencySwitch(form, cfg.localities);
$('#act-chips').innerHTML = cfg.activities.map((a) => `<button type="button" class="chip" data-v="${esc(a)}">${esc(a)}</button>`).join('');
$('#act-chips').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  b.classList.toggle('on');
  form.activities.value = $$('#act-chips .chip.on').map((c) => c.dataset.v).join('|');
});
let isFriend = me.is_friend;
const setRole = (v) => {
  isFriend = v;
  $$('#role-seg button').forEach((x) => x.classList.toggle('on', (x.dataset.v === '1') === v));
  $('.friend-only').classList.toggle('hidden', !v);
  $('.friend-hours')?.classList.toggle('hidden', !v);
};
$('#role-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setRole(b.dataset.v === '1'); });
function fillForm() {
  for (const k of ['locality', 'tagline', 'bio', 'languages', 'home_city', 'visit_from', 'visit_to']) form[k].value = me[k] || '';
  setResidency(me.residency || 'local');
  form.rate.value = me.rate || 499;
  for (const k of ['occupation', 'unique_fact', 'achievements', 'dreams', 'fav_spot', 'ask_me']) form[k].value = me.story?.[k] || '';
  form.show_photo.checked = me.show_photo !== false;
  form.activities.value = me.activities.join('|');
  $$('#act-chips .chip').forEach((c) => c.classList.toggle('on', me.activities.includes(c.dataset.v)));
  $('#my-photo').innerHTML = photoHtml(me);
  setRole(me.is_friend);
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  try {
    me = await api('/api/me', { method: 'PUT', body: { ...d, activities: d.activities ? d.activities.split('|') : [], rate: Number(d.rate), is_friend: isFriend, show_photo: form.show_photo.checked } });
    showFieldError(form, null);
    toast('Saved ✨');
  } catch (err) { if (!showFieldError(form, err.field, err.message)) toast(err.message, true); }
});
$('#photo-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const img = await loadFileImage(file);
    me = await api('/api/me/photo', { method: 'POST', body: { photo: squareJpeg(img) } });
    fillForm();
    renderStatus();
    toast('New photo saved. We\'ll check it again shortly.');
  } catch (err) { toast(err.message, true); }
});

// ---- tabs
function tab(name) {
  $$('#tabs [data-tab]').forEach((b) => b.classList.toggle('dark', b.dataset.tab !== name));
  $('#tab-hires').classList.toggle('hidden', name !== 'hires');
  $('#tab-edit').classList.toggle('hidden', name !== 'edit');
}
$$('#tabs [data-tab]').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));
$('#logout').addEventListener('click', async () => { await api('/api/logout', { method: 'POST', body: {} }); location.href = '/'; });

// ---- weekly hours
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hourOpts = (sel, from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
  .map((x) => `<option value="${x}" ${x === sel ? 'selected' : ''}>${((x + 11) % 12) + 1} ${x < 12 ? 'am' : 'pm'}</option>`).join('');
function renderHours() {
  const av = me.availability || [];
  $('#hours').innerHTML = [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const r = av.find((x) => x.weekday === w && x.end > x.start);
    return `<div class="hours-row" data-w="${w}"><label class="check" style="margin:0;min-width:130px"><input type="checkbox" ${r ? 'checked' : ''}> ${DAYS[w]}</label>
      <select class="h-from">${hourOpts(r ? r.start : 10, 8, 21)}</select><span class="muted">to</span><select class="h-to">${hourOpts(r ? r.end : 20, 9, 22)}</select></div>`;
  }).join('');
}
$('#save-hours').addEventListener('click', async () => {
  const availability = $('#hours .hours-row').filter((r) => $('input', r).checked)
    .map((r) => ({ weekday: Number(r.dataset.w), start: Number($('.h-from', r).value), end: Number($('.h-to', r).value) }));
  if (availability.some((x) => x.end <= x.start)) return toast('End time must be after start time', true);
  try { const r = await api('/api/me/availability', { method: 'PUT', body: { availability } }); me.availability = r.availability; renderHours(); toast('Hours saved 🗓️'); } catch (err) { toast(err.message, true); }
});
renderHours();

renderStatus();
fillForm();
document.addEventListener('click', (e) => { if (e.target.id === 'go-story') { e.preventDefault(); tab('edit'); form.unique_fact.focus(); } });
tab(location.hash === '#edit' ? 'edit' : 'hires');
loadHires();
setInterval(() => { if (!document.hidden && !$('#tab-hires').classList.contains('hidden')) loadHires().catch(() => {}); }, 30000);
