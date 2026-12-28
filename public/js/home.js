import { $, $$, api, chrome, friendCard, photoHtml, esc, inr } from './app.js';

const cfg = await chrome();

const EMOJI = ['☕', '🍿', '🍽️', '🧋', '🛍️', '🥘', '🛺', '🧭', '🗺️', '🎤', '💃', '🤝', '🎬', '📸', '🏃', '🏏', '⛰️', '🌅', '🎮', '🎲', '💻', '📚', '🗣️', '🏡', '🫶'];
$('#acts').innerHTML = cfg.activities.map((a, i) => `<a class="card" href="/browse?activity=${encodeURIComponent(a)}" style="text-decoration:none;color:inherit">
  <div class="emoji-big">${EMOJI[i] || '✨'}</div><b>${esc(a)}</b></a>`).join('');

const words = ['Movie buddy', 'Strictly platonic', 'Cafe hopping', 'Selfie verified', 'Gig plus-one', 'No cap', 'Trek squad', 'Bengaluru', 'Rent a bestie'];
$('#marquee').innerHTML = [...words, ...words].map((w) => `<span>${w} ✦</span>`).join('');

$('#fee-old').textContent = inr(cfg.offer.fee);
const ends = new Date(`${cfg.offer.ends}T23:59:59+05:30`);
if (cfg.offer.active) {
  $('#offer-text').textContent = `Join by ${ends.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} and pay zero joining fee — normally ${inr(cfg.offer.fee)}.`;
  const tick = () => {
    const s = Math.max(0, Math.floor((ends - Date.now()) / 1000));
    const parts = [[Math.floor(s / 86400), 'days'], [Math.floor(s / 3600) % 24, 'hrs'], [Math.floor(s / 60) % 60, 'min'], [s % 60, 'sec']];
    $('#countdown').innerHTML = parts.map(([n, l]) => `<div><b>${String(n).padStart(2, '0')}</b>${l}</div>`).join('');
  };
  tick();
  setInterval(tick, 1000);
} else {
  $('#offer').classList.add('hidden');
}

let all = [];
function render(g) {
  const list = (g ? all.filter((f) => f.gender === g) : all).slice(0, 8);
  $('#featured').innerHTML = list.map(friendCard).join('') || '<p class="muted">New friends are being verified right now. Check back soon!</p>';
}
$$('#g-seg button').forEach((b) => b.addEventListener('click', () => {
  $$('#g-seg button').forEach((x) => x.classList.toggle('on', x === b));
  render(b.dataset.g);
}));

try {
  all = await api('/api/friends');
  render('');
  const n = all.length;
  $('#live-count').textContent = n ? `${n}+ friends` : 'New friends';
  const top = all.slice(0, 3);
  $('#stack').insertAdjacentHTML('afterbegin', top.map((f) => `<a class="pc" href="${cfg.me ? `/friend/${f.id}` : `/join?next=${encodeURIComponent(`/friend/${f.id}`)}`}" style="text-decoration:none;color:inherit">
    <div class="ph">${photoHtml(f, f.verified.selfie ? '<span class="badge">✓ Verified</span>' : '<span class="badge" style="color:#fff">Sample</span>')}</div>
    <div class="meta"><b>${esc(f.first_name)}, ${f.age}</b><div class="small muted">${esc(f.activities[0] || '')} · <span class="pink">${inr(f.rate)}/hr</span></div></div></a>`).join(''));
} catch { /* the page still works without the list */ }
