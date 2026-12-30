import { $, $$, api, chrome, toast, photoHtml, esc, inr, whereLine } from './app.js';

const cfg = await chrome();
if (!cfg.me?.admin) { location.href = '/login?next=/admin'; throw new Error('admin only'); }
let tab = location.hash === '#messages' ? 'messages' : 'pending';

async function stats() {
  const s = await api('/api/admin/stats');
  const box = (n, l) => `<div class="card"><div style="font:900 30px var(--display);color:var(--pink)">${n || 0}</div>${l}</div>`;
  const m = s.mail;
  const ok = m.check.startsWith('OK');
  const fromOk = /@friendforhire\.in>?$/i.test(m.from.trim());
  $('#mail-status').innerHTML = `· <b style="color:var(--${ok ? 'ok' : m.enabled ? 'warn' : 'bad'})">${esc(m.check)}</b> · from ${esc(m.from)}${fromOk ? '' : ' <b style="color:var(--bad)">⚠ MAIL_FROM should be an @friendforhire.in address</b>'}${m.enabled ? ` via ${esc(m.host)}:${m.port} as ${esc(m.user)}` : ''}`;
  $('#mail-notify').textContent = s.notify.length ? `"New member to verify" emails go to: ${s.notify.join(', ')}` : 'Nobody gets "new member" emails yet. Set SUPERADMIN_EMAIL (and/or ADMIN_EMAIL), then restart.';
  $('#samples-n').textContent = `${s.samples} on the site now (no photos, can't log in or be hired, labelled “Sample”)`;
  $('#stats').innerHTML = box(s.users.pending, 'Waiting for verification') + box(s.users.approved, 'Verified members')
    + box((s.hires.accepted || 0) + (s.hires.completed || 0), 'Hangouts booked') + box(s.open_reports, 'Open reports');
}

// Unique visitors (each person counted once per period) and total page views.
async function views() {
  const v = await api('/api/admin/views');
  const n = (x) => Number(x || 0).toLocaleString('en-IN');
  const h = v.pages.home;
  const cell = (label, s) => `<div class="views-cell"><div class="views-n">${n(s.visitors)}</div><div>${label}</div><div class="small muted">${n(s.views)} views</div></div>`;
  $('#views-home').innerHTML = cell('Today', h.today) + cell('Yesterday', h.yesterday) + cell('Last 7 days', h.d7) + cell('Last 30 days', h.d30) + cell('All time', h.all);
  $('#views-since').textContent = v.since ? `Unique visitors, India time · counting since ${new Date(`${v.since}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · bots and admins not counted` : 'Counting starts with the next visit · bots and admins not counted';
  const max = Math.max(1, ...v.daily.map((d) => d.home));
  $('#views-chart').innerHTML = v.daily.map((d) => {
    const label = new Date(`${d.day}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return `<div class="views-bar" title="${label}: ${d.home} unique visitors"><span class="views-bar-n">${d.home || ''}</span><i style="height:${Math.round((d.home / max) * 100)}%"></i><span class="views-bar-d">${label.split(' ')[0]}</span></div>`;
  }).join('');
  const b = v.pages.browse; const jn = v.pages.join;
  $('#views-funnel').textContent = `Last 30 days: ${n(h.d30.visitors)} saw the home page · ${n(b.d30.visitors)} opened Browse · ${n(jn.d30.visitors)} opened Join`;
}
views().catch(() => { $('#views-card').classList.add('hidden'); });

const ago = (t) => { const h = Math.round((Date.now() - t) / 3600e3); return h < 1 ? 'just now' : h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };

async function load() {
  $$('#tabs [data-s]').forEach((b) => b.classList.toggle('dark', b.dataset.s !== tab));
  $('#howto').classList.toggle('hidden', tab !== 'pending');
  const allNote = tab === 'all' ? '<p class="small muted">Everyone, whatever their status. Search by name, email or phone.</p>' : '';
  const sampleNote = tab === 'samples' ? '<p class="small muted">Sample profiles are only for show. Members can see them and their free times, but the site refuses bookings and messages to them, so their inbox and hangouts stay empty. Use “Log in as” to look around as one.</p>' : '';
  history.replaceState(null, '', tab === 'messages' ? '#messages' : location.pathname);
  if (tab === 'messages') {
    const q = $('#q').value.trim();
    const r = await api(`/api/admin/messages?q=${encodeURIComponent(q)}`);
    $('#list').innerHTML = `<p class="small muted">Every direct message between members, newest first. Search by name, email or words. A copy of each new message is also emailed to you.</p>
      ${r.dms.length ? `<table class="admin"><tr><th>When</th><th>From</th><th>To</th><th>Message</th><th></th></tr>${r.dms.map((m) => `<tr>
        <td class="small">${new Date(m.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</td>
        <td><b>${esc(m.from_name)}</b><br><span class="small muted">${esc(m.from_email)}</span></td>
        <td><b>${esc(m.to_name)}</b><br><span class="small muted">${esc(m.to_email)}${m.is_read ? ' · read' : ' · unread'}</span></td>
        <td style="white-space:pre-wrap;max-width:420px">${esc(m.body)}</td>
        <td>${m.from_id ? `<button class="btn small dark" data-msg="${m.from_id}" data-name="${esc(m.from_name)}">✉️ ${m.to_id === 0 ? 'Reply' : 'Message'}</button> <button class="btn small dark" data-loginas="${m.from_id}">Log in as sender</button>` : ''}</td></tr>`).join('')}</table>` : '<p class="muted">No messages yet.</p>'}
      ${r.hire_chats.length ? `<h3 style="margin-top:26px">Older hangout chats</h3><table class="admin">${r.hire_chats.map((m) => `<tr><td class="small">${new Date(m.created_at).toLocaleString('en-IN')}</td><td><b>${esc(m.from_name)}</b> (hangout #${m.hire_id})</td><td>${esc(m.body)}</td></tr>`).join('')}</table>` : ''}`;
    return;
  }
  if (tab === 'reports') {
    const rows = await api('/api/admin/reports');
    $('#list').innerHTML = rows.length ? `<table class="admin"><tr><th>When</th><th>Reported</th><th>By</th><th>Reason</th><th></th></tr>${rows.map((r) => `<tr>
      <td>${ago(r.created_at)}</td><td><b>${esc(r.target_name)}</b><br><span class="small muted">${esc(r.target_email)} · ${esc(r.target_status)}</span></td>
      <td>${esc(r.reporter_name)}<br><span class="small muted">${esc(r.reporter_email)}</span></td>
      <td><b>${esc(r.reason)}</b><br>${esc(r.details)}</td>
      <td><button class="btn small danger" data-ban="${r.target_id}">Ban</button> <button class="btn small dark" data-close="${r.id}">Close</button></td></tr>`).join('')}</table>`
      : '<p class="muted">No open reports 🎉</p>';
    return;
  }
  const rows = await api(`/api/admin/users?status=${tab}&q=${encodeURIComponent($('#q').value.trim())}`);
  $('#list').innerHTML = allNote + sampleNote + rows.map((u) => u.demo ? `<div class="verify-row" data-id="${u.id}" style="grid-template-columns:90px 1fr">
    <div class="shot ph">${photoHtml(u)}</div>
    <div><h3 style="margin:0">${esc(u.name)} <span class="tag">${esc(cfg.genders[u.gender])}, ${u.age}</span> <span class="tag">Sample</span></h3>
      <div class="small" style="margin:6px 0">${whereLine(u)} · ${inr(u.rate)}/hr · ${esc(u.activities.join(', '))}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small dark" data-loginas="${u.id}">👀 Log in as</button><a class="btn small dark" href="/friend/${u.id}">View profile</a><button class="btn small danger" data-a="delete">🗑️ Delete</button></div></div></div>` : `<div class="verify-row" data-id="${u.id}">
    <div><div class="small muted">Profile photo</div><div class="shot ph">${photoHtml(u)}</div></div>
    <div><div class="small muted">Live selfie</div><div class="shot"><img src="/admin/selfie/${u.id}" alt="Selfie"></div>
      <div class="small" style="margin-top:6px">Asked to: <b>${esc(u.selfie_challenge)}</b></div></div>
    <div>
      <h3 style="margin:0">${esc(u.name)} <span class="tag">${esc(cfg.genders[u.gender])}, ${u.age}</span></h3>
      <div class="small muted">${esc(u.email)} ${u.email_verified ? '✅' : '<b style="color:var(--warn)">email not confirmed</b>'} · 📱 ${esc(u.phone)} · DOB ${esc(u.dob)} · joined ${ago(u.created_at)}</div>
      <div class="small" style="margin:6px 0">${whereLine(u)}</div>
      <div class="small" style="margin:6px 0;color:var(--${u.browse.visible ? 'ok' : 'warn'})">${u.browse.visible ? (u.browse.bookable ? '✓ Shown in Browse · can be booked' : `✓ Shown in Browse as Unverified · can be booked once: ${esc(u.browse.pending.join(', '))}`) : `Not in Browse because: ${esc(u.browse.why.join('; '))}`}</div>
      <div style="margin:8px 0">${u.linkedin ? `<a class="btn small dark" href="${esc(u.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>` : ''}
        ${u.instagram ? `<a class="btn small dark" href="https://www.instagram.com/${esc(u.instagram)}/" target="_blank" rel="noopener noreferrer">@${esc(u.instagram)} ↗</a>` : ''}</div>
      <div class="small">${u.is_friend ? `Wants to be hired at <b>${inr(u.rate)}/hr</b> · ${esc(u.activities.join(', '))}` : 'Only hiring'}</div>
      ${u.tagline ? `<div class="small" style="margin-top:6px"><b>${esc(u.tagline)}</b></div>` : ''}
      ${u.bio ? `<div class="small muted" style="margin-top:4px;white-space:pre-line">${esc(u.bio)}</div>` : ''}
      <div class="small" style="margin-top:6px">Photo: <b style="color:var(--${u.photo && u.show_photo ? 'ok' : 'warn'})">${!u.photo ? 'none uploaded' : u.show_photo ? 'shown to everyone' : 'hidden (only you and they can see it)'}</b></div>
      <div class="small" style="margin-top:6px">Fee: <b>${esc(u.fee_status)}</b>${u.status_note ? ` · Note: ${esc(u.status_note)}` : ''}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">
        ${u.status !== 'approved' && u.status !== 'banned' ? '<button class="btn small ok" data-a="approve">✓ Approve</button>' : ''}
        ${u.status === 'pending' || u.status === 'approved' ? '<button class="btn small dark" data-a="reject">Reject…</button>' : ''}
        ${u.fee_status === 'due' ? '<button class="btn small dark" data-a="fee-paid">Mark fee paid</button><button class="btn small dark" data-a="waive-fee">Waive fee</button>' : ''}
        ${u.status === 'banned' ? '<button class="btn small dark" data-a="unban">Unban</button>' : '<button class="btn small danger" data-a="ban">Ban</button>'}
        ${u.email_verified ? '' : '<button class="btn small dark" data-a="resend-verify">📧 Resend verification email</button><button class="btn small dark" data-a="confirm-email">Mark email confirmed</button>'}
        ${u.photo ? (u.show_photo ? '<button class="btn small dark" data-a="hide-photo">🙈 Hide photo</button>' : '<button class="btn small dark" data-a="show-photo">🖼️ Show photo</button>') : ''}
        <button class="btn small" data-msg="${u.id}" data-name="${esc(u.name)}">✉️ Message</button>
        <button class="btn small dark" data-loginas="${u.id}">👀 Log in as</button>
        <button class="btn small danger" data-a="delete">🗑️ Delete</button>
      </div>
    </div></div>`).join('') || '<p class="muted">Nobody here.</p>';
}

$('#list').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.msg) { openMessage(b.dataset.msg, b.dataset.name); return; }
  if (b.dataset.loginas) {
    try { const r = await api(`/api/admin/users/${b.dataset.loginas}/login-as`, { method: 'POST', body: {} }); location.href = r.next; } catch (err) { toast(err.message, true); }
    return;
  }
  try {
    if (b.dataset.close) { await api(`/api/admin/reports/${b.dataset.close}/close`, { method: 'POST', body: {} }); }
    else if (b.dataset.ban) {
      const note = prompt('Why are you banning them?', 'Broke the platonic-only rules');
      if (note === null) return;
      await api(`/api/admin/users/${b.dataset.ban}/ban`, { method: 'POST', body: { note } });
    } else {
      const id = b.closest('[data-id]').dataset.id;
      const a = b.dataset.a;
      let note = '';
      if (a === 'reject') { note = prompt('Reason (emailed to them), e.g. "Selfie does not match your photo" or "LinkedIn link does not show your name"'); if (!note) return; }
      if (a === 'delete' && !confirm(`Delete ${b.closest('[data-id]').querySelector('h3').firstChild.textContent.trim()} permanently?\n\nThis removes their account, photos, selfie, hangouts and chats. No email is sent. It can't be undone.`)) return;
      if (a === 'ban') { note = prompt('Why are you banning them?', 'Broke the platonic-only rules'); if (note === null) return; }
      await api(`/api/admin/users/${id}/${a}`, { method: 'POST', body: { note } });
    }
    toast(b.dataset.a === 'show-photo' ? 'Photo is now shown on their profile and in Browse 🖼️' : b.dataset.a === 'hide-photo' ? 'Photo hidden 🙈' : b.dataset.a === 'resend-verify' ? 'Verification email sent 📧' : b.dataset.a === 'confirm-email' ? 'Email marked as confirmed ✓' : 'Done ✓');
    load();
    stats();
  } catch (err) { toast(err.message, true); }
});
$$('#tabs [data-s]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.s; load(); }));
let t;
$('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
$('#test-mail').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#mail-err').textContent = '';
  try { await api('/api/admin/test-email', { method: 'POST', body: { to: e.target.to.value } }); toast('Sent! Check that inbox (and spam) 📬'); } catch (err) { $('#mail-err').textContent = err.message; }
});
$('#free-email').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = e.target.email.value.trim();
  if (!email) return;
  if (!confirm(`Delete the account using ${email}?\n\nThis removes the account, photos, selfie, hangouts and messages. No email is sent. It can't be undone.`)) return;
  try {
    const r = await api('/api/admin/free-email', { method: 'POST', body: { email } });
    toast(r.found ? `Deleted ${r.name}. ${email} can sign up again.` : `No account uses ${email}, so it's already free to sign up.`);
    e.target.reset();
    stats();
    load();
  } catch (err) { toast(err.message, true); }
});
$('#samples-add').addEventListener('click', async () => { const r = await api('/api/admin/samples/add', { method: 'POST', body: {} }); toast(r.added ? `Added ${r.added} sample profiles` : 'Samples are already there'); stats(); });
$('#samples-remove').addEventListener('click', async () => { if (!confirm('Remove all sample profiles?')) return; const r = await api('/api/admin/samples/remove', { method: 'POST', body: {} }); toast(`Removed ${r.removed} sample profiles`); stats(); });
stats();
load();

// Write to a member as "FriendForHire Team"
const dlg = $('#msg-dialog');
const mform = $('#msg-form');
function openMessage(id, name) {
  mform.dataset.id = id;
  $('#msg-to').textContent = name;
  $('#msg-err').textContent = '';
  mform.body.value = '';
  dlg.showModal();
  mform.body.focus();
}
$('#msg-cancel').addEventListener('click', () => dlg.close());
mform.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = mform.body.value.trim();
  if (!body) return;
  $('#msg-send').disabled = true;
  try {
    const r = await api(`/api/admin/users/${mform.dataset.id}/message`, { method: 'POST', body: { body } });
    dlg.close();
    if (r.emailed) toast(`Sent ✓ ${$('#msg-to').textContent} got an email to log in and read it`);
    else toast(r.warning, true);
    if (tab === 'messages') load();
  } catch (err) { $('#msg-err').textContent = err.message; }
  $('#msg-send').disabled = false;
});
