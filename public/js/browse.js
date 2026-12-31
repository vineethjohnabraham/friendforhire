import { $, $$, api, chrome, friendCard, esc, teaserGrid } from './app.js';

const cfg = await chrome();
const params = new URLSearchParams(location.search);
$('#f-area').insertAdjacentHTML('beforeend', cfg.localities.map((l) => `<option>${esc(l)}</option>`).join(''));
$('#f-act').insertAdjacentHTML('beforeend', cfg.activities.map((a) => `<option>${esc(a)}</option>`).join(''));
$('#f-act').value = params.get('activity') || '';
$('#f-res').value = params.get('residency') || '';
$('#f-on').value = params.get('on') || '';
$('#f-on').min = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
let gender = params.get('gender') || '';
$$('#g-seg button').forEach((b) => b.classList.toggle('on', b.dataset.g === gender));

let timer;
async function load() {
  const q = new URLSearchParams({ gender, residency: $('#f-res').value, on: $('#f-on').value, locality: $('#f-area').value, activity: $('#f-act').value, max: $('#f-max').value, q: $('#f-q').value.trim() });
  for (const [k, v] of [...q]) if (!v) q.delete(k);
  history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
  let list;
  try {
    list = await api(`/api/friends?${q}`);
  } catch (err) {
    $('.filters').classList.add('hidden');
    $('#list').innerHTML = await teaserGrid(err);
    return;
  }
  $('#list').innerHTML = list.map(friendCard).join('') || '<div class="card" style="grid-column:1/-1;text-align:center"><h3>No one matches yet 😢</h3><p class="muted">Try another area or activity — or <a href="/join">become the friend</a> people are looking for.</p></div>';
}
$$('#g-seg button').forEach((b) => b.addEventListener('click', () => {
  gender = b.dataset.g;
  $$('#g-seg button').forEach((x) => x.classList.toggle('on', x === b));
  load();
}));
['#f-res', '#f-on', '#f-area', '#f-act', '#f-max'].forEach((s) => $(s).addEventListener('change', load));
$('#f-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
load();
