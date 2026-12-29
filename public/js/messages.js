import { $, api, chrome, toast, photoHtml, esc } from './app.js';

const cfg = await chrome();
if (!cfg.me?.id) { location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; throw new Error('login'); }
const withParam = new URLSearchParams(location.search).get('with');
let current = withParam === null || withParam === '' ? null : Number(withParam); // 0 = FriendForHire Team

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

async function loadConvos() {
  const list = await api('/api/conversations');
  $('#convos').innerHTML = list.length ? list.map((c) => `<a class="convo${c.user.id === current ? ' on' : ''}" href="?with=${c.user.id}" data-id="${c.user.id}">
      <div class="pic ph">${photoHtml(c.user)}</div>
      <div class="txt"><b>${esc(c.user.name)}</b><span class="small muted">${c.last.mine ? 'You: ' : ''}${esc(c.last.body.slice(0, 60))}</span></div>
      <div class="meta"><span class="small muted">${ago(c.last.at)}</span>${c.unread ? `<i class="badge-n" style="position:static">${c.unread}</i>` : ''}</div></a>`).join('')
    : '<p class="muted small">No conversations yet. Visit a profile and tap “💬 Message”.</p>';
}

let lastCount = -1;
async function loadThread(scroll = false) {
  if (current === null || Number.isNaN(current)) return;
  let t;
  try { t = await api(`/api/dm/${current}`); } catch (err) { $('#thread').innerHTML = `<p class="muted">${esc(err.message)}</p>`; return; }
  const box = $('#thread');
  const fresh = !box.querySelector('.msgs');
  if (fresh) {
    box.innerHTML = `<div class="thread-head"><div class="pic ph">${photoHtml(t.user)}</div><b>${esc(t.user.name)}</b>
        ${t.user.team ? '<span class="small muted">Official messages from our team</span>' : `<a class="small" href="/friend/${t.user.id}">View profile</a>`}</div>
      <div class="msgs"></div>
      ${t.can_send ? `<form class="send"><input name="body" maxlength="1000" autocomplete="off" placeholder="Write a message…"><button class="btn small">Send</button></form>`
        : `<p class="small muted" style="margin:10px 0 0">${t.user.demo ? "This is a sample profile, so it can't receive messages." : cfg.me.active ? "This member can't receive messages right now." : 'You can send messages once your profile is verified.'}</p>`}`;
    $('form.send', box)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = e.target.body;
      const body = input.value.trim();
      if (!body) return;
      input.disabled = true;
      try { await api(`/api/dm/${current}`, { method: 'POST', body: { body } }); input.value = ''; await loadThread(true); loadConvos(); } catch (err) { toast(err.message, true); }
      input.disabled = false;
      input.focus();
    });
  }
  const msgs = $('.msgs', box);
  if (t.messages.length !== lastCount || fresh) {
    msgs.innerHTML = t.messages.map((m) => `<div class="m ${m.mine ? 'mine' : ''}">${esc(m.body)}<span class="at">${ago(m.at)}</span></div>`).join('')
      || (t.user.team ? '<p class="small muted">Questions about your profile or a hangout? Write to our team here.</p>' : `<p class="small muted">Say hi to ${esc(t.user.name)} 👋 and plan something fun. Keep it public, keep it platonic.</p>`);
    if (scroll || fresh || t.messages.length > lastCount) msgs.scrollTop = msgs.scrollHeight;
    lastCount = t.messages.length;
  }
}

$('#convos').addEventListener('click', (e) => {
  const a = e.target.closest('.convo');
  if (!a) return;
  e.preventDefault();
  current = Number(a.dataset.id);
  history.replaceState(null, '', `?with=${current}`);
  $('#thread').innerHTML = '';
  lastCount = -1;
  loadThread(true);
  loadConvos();
});

await loadConvos();
await loadThread(true);
setInterval(() => { if (!document.hidden) { loadThread(); loadConvos(); } }, 8000);
