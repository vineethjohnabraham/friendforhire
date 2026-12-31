import { $, $$, api, chrome, friendCard, esc, inr, teaserGrid } from './app.js';
import { activityIcon } from './icons.js';

const cfg = await chrome();

// One friendly line per activity, so each card reads like a plan with a bestie.
const BLURBS = {
  'Coffee & chats': 'Filter coffee, long talks and zero awkward silences. The easiest way to make a new friend.',
  'Movie buddy': 'Someone to split the popcorn with and argue about the ending on the way out.',
  'Dinner / lunch companion': 'No more eating alone. Good food tastes better with good company and good stories.',
  'Cafe hopping': 'Three cafes, one afternoon, endless banter. Your new bestie knows the hidden gems.',
  'Shopping buddy': 'An honest second opinion, someone to carry half the bags and hype your best finds.',
  'Foodie trail': 'Dosa at VV Puram, biryani after. Eat your way across the city with a fellow foodie.',
  'Bengaluru city tour': 'See Namma Bengaluru through a local friend\'s eyes, not a guidebook.',
  'Local guide for visitors': 'New in town? A friendly local shows you around like you\'ve always belonged here.',
  'City walk & sightseeing': 'Cubbon Park mornings, Lalbagh strolls and heritage lanes, with someone to chat with.',
  'Concert / event plus-one': 'Got two tickets and no one to go with? Sing along with a friend who is just as excited.',
  'Wedding / party plus-one (platonic)': 'Walk in with a friendly face by your side. Strictly friends, fully fun.',
  'Office party / networking plus-one': 'A confident companion who helps you break the ice and work the room.',
  'Reels / YouTube co-star': 'Ideas, takes and bloopers. Create content with a buddy who brings the energy.',
  'Photography walk': 'Golden hour, street shots and someone who actually takes good photos of you.',
  'Gym / run buddy': 'Show up, sweat, repeat. A buddy keeps you motivated and makes leg day bearable.',
  'Sports match buddy': 'Cheer for RCB together, play a game of badminton or catch the match at a sports bar.',
  'Trekking / day trip': 'Nandi Hills sunrise or a Savandurga climb. Adventures are better with a buddy.',
  'Weekend day-out buddy': 'Make your weekend more than Netflix. Plan a fun day out with a new friend.',
  'Gaming': 'Couch co-op, gaming cafes or a squad for the next match. GG with a real friend.',
  'Board games': 'Catan, Uno or chess at a board game cafe. Friendly rivalry, lots of laughs.',
  'Study / co-working buddy': 'Get things done side by side. Focus together, take chai breaks together.',
  'Book club': 'Swap reads, talk about plot twists and find someone who loves stories as much as you.',
  'Language practice': 'Learn Kannada, Hindi or English the fun way, over conversations with a patient friend.',
  'Help settling into Bengaluru': 'Moved here recently? Find a friend who helps with areas, food, transport and feeling at home.',
  'Just listen & talk': 'Sometimes you just need someone to talk to. A kind friend who listens without judging.',
};

$('#acts').innerHTML = cfg.activities.map((a) => `<a class="card act-card" href="/browse?activity=${encodeURIComponent(a)}">
  <span class="act-ic">${activityIcon(a)}</span><b>${esc(a)}</b>${BLURBS[a] ? `<p class="act-blurb">${esc(BLURBS[a])}</p>` : ''}</a>`).join('');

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

// Community dashboard: anonymous counts only, no profiles.
const fmt = (n) => Number(n).toLocaleString('en-IN');
try {
  const s = await api('/api/stats');
  if (s.members) {
    $('#live-count').textContent = `${fmt(s.members)}+ members`;
    const tile = (n, label) => `<div class="stat-tile"><b>${fmt(n)}</b><span>${label}</span></div>`;
    $('#stat-tiles').innerHTML = tile(s.members, 'members') + tile(s.girls, 'girls') + tile(s.boys, 'boys')
      + tile(s.area_count, 'Bengaluru areas') + tile(s.locals, 'locals') + tile(s.visitors, 'visiting Bengaluru');
    const max = Math.max(1, ...s.areas.map((a) => a.n));
    $('#stat-areas').innerHTML = s.areas.map((a) => `<div class="bar-row"><span class="bar-name">${esc(a.name)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(6, (a.n / max) * 100)}%"></span></span><b>${fmt(a.n)}</b></div>`).join('')
      || '<p class="muted">Be the first in your area.</p>';
    $('#stat-towns').innerHTML = s.hometowns.map((t) => `<span class="town-chip">${esc(t.name)} <b>${fmt(t.n)}</b></span>`).join('') || '<p class="muted">Members from all over India are joining.</p>';
    if (s.hometown_count > s.hometowns.length) $('#stat-towns-note').textContent = `and ${s.hometown_count - s.hometowns.length} more cities`;
    $('#community').classList.remove('hidden');
  }
} catch { /* the page still works without the stats */ }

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
} catch (err) {
  // Members are visible only to approved members.
  $('#g-seg').classList.add('hidden');
  $('#featured').innerHTML = await teaserGrid(err, 8);
}
