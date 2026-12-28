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
  if (me.status === 'approved' && me.fee_status === 'due') steps.push(`💳 Your joining fee of ${inr(cfg.offer.fee)} is due. Email <a href="mailto:hello@friendsforhire.in">hello@friendsforhire.in</a> to pay and activate your profile.`);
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
const LABEL = { pending: 'Waiting', accepted: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled', completed: 'Done' };
let hires = [];
const openChats = new Set();
async function loadHires() {
  hires = await api('/api/hires');
  const box = $('#tab-hires');
  if (!hires.length) {
    box.innerHTML = `<div class="card" style="text-align:center"><h3>No hangouts yet 👀</h3><p class="muted">${me.active ? 'Find someone fun to hang out with!' : 'Once you are verified you can hire friends and get hired.'}</p><a class="btn" href="/browse">Browse friends</a></div>`;
    return;
  }
  box.innerHTML = hires.map((h) => {
    const acts = [];
    if (h.role === 'friend' && h.status === 'pending') acts.push(['accept', 'Accept', 'ok'], ['decline', 'Decline', 'danger']);
    if (['pending', 'accepted'].includes(h.status)) acts.push(['chat', '💬 Chat', 'dark']);
    if (h.role === 'client' && h.status === 'accepted') acts.push(['complete', 'Mark done', 'ok']);
    if (['pending', 'accepted'].includes(h.status)) acts.push(['cancel', 'Cancel', 'dark']);
    acts.push(['report', '🚩', 'dark']);
    return `<div class="hire" data-id="${h.id}">
      <div class="pic ph">${photoHtml(h.other)}</div>
      <div><b>${h.role === 'client' ? `You hired ${esc(h.other.name)}` : `${esc(h.other.name)} wants to hire you`}</b> <span class="status-pill ${h.status}">${LABEL[h.status]}</span>
        <div class="small muted">${esc(h.activity)} · ${new Date(`${h.date}T12:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} at ${h.start_time} · ${h.hours}h · 📍 ${esc(h.place)} · <b class="pink">${inr(h.total)}</b></div>
        ${h.note ? `<div class="small" style="margin-top:4px">“${esc(h.note)}”</div>` : ''}</div>
      <div class="acts">${acts.map(([a, l, c]) => `<button class="btn small ${c}" data-act="${a}">${l}</button>`).join('')}</div>
      <div class="chat hidden"></div></div>`;
  }).join('');
  for (const id of openChats) toggleChat(id, true);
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
};
$('#role-seg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setRole(b.dataset.v === '1'); });
function fillForm() {
  for (const k of ['locality', 'tagline', 'bio', 'languages', 'home_city', 'visit_from', 'visit_to']) form[k].value = me[k] || '';
  setResidency(me.residency || 'local');
  form.rate.value = me.rate || 499;
  form.activities.value = me.activities.join('|');
  $$('#act-chips .chip').forEach((c) => c.classList.toggle('on', me.activities.includes(c.dataset.v)));
  $('#my-photo').innerHTML = photoHtml(me);
  setRole(me.is_friend);
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(form));
  try {
    me = await api('/api/me', { method: 'PUT', body: { ...d, activities: d.activities ? d.activities.split('|') : [], rate: Number(d.rate), is_friend: isFriend } });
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

renderStatus();
fillForm();
tab(location.hash === '#edit' ? 'edit' : 'hires');
loadHires();
setInterval(() => { if (!document.hidden && !$('#tab-hires').classList.contains('hidden')) loadHires().catch(() => {}); }, 30000);
