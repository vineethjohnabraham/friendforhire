import { $, $$, api, chrome, toast, showFieldError, squareJpeg, loadFileImage, esc, inr, residencySwitch } from './app.js';

const cfg = await chrome();
const nextUrl = new URLSearchParams(location.search).get('next');
if (cfg.me) location.href = nextUrl?.startsWith('/') ? nextUrl : '/me';
if (nextUrl) $('#why-join').classList.remove('hidden');
const form = $('#join');
const STEPS = 7;
// The LinkedIn / Instagram step is switched off for now. Set to true to ask for socials again.
const ASK_SOCIALS = false;
const SHOWN = Array.from({ length: STEPS }, (_, i) => i + 1).filter((s) => ASK_SOCIALS || s !== 2);
const nextStep = (n) => (n + 1 === 2 && !ASK_SOCIALS ? 3 : n + 1);
const prevStep = (n) => (n - 1 === 2 && !ASK_SOCIALS ? 1 : n - 1);
let step = 1;

$('#fee-line').innerHTML = cfg.offer.active
  ? `🎉 New Year offer: <b class="pink">₹0 joining fee</b> (normally ${inr(cfg.offer.fee)}) if you join by ${new Date(cfg.offer.ends + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.`
  : `Joining fee: ${inr(cfg.offer.fee)}, due once your profile is verified.`;

// ---- chips
const chipGroup = (el, options, input, multi) => {
  el.innerHTML = Object.entries(options).map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}">${esc(l)}</button>`).join('');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    if (multi) {
      if (!b.classList.contains('on') && $$('.chip.on', el).length >= 10) return toast('Pick up to 10', true);
      b.classList.toggle('on');
    } else $$('.chip', el).forEach((c) => c.classList.toggle('on', c === b));
    input.value = $$('.chip.on', el).map((c) => c.dataset.v).join('|');
  });
};
chipGroup($('#gender-chips'), { boy: '🧑🏻 Boy', girl: '👩🏻 Girl', nonbinary: '🧑 Non-binary' }, form.gender, false);
chipGroup($('#act-chips'), Object.fromEntries(cfg.activities.map((a) => [a, a])), form.activities, true);
residencySwitch(form, cfg.localities);

let isFriend = true;
$('#role-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  isFriend = b.dataset.v === '1';
  $$('#role-seg button').forEach((x) => x.classList.toggle('on', x === b));
  $('.friend-only').classList.toggle('hidden', !isFriend);
});

// ---- password meter
form.password.addEventListener('input', () => {
  const p = form.password.value;
  const score = [p.length >= 10, /[a-z]/i.test(p) && /\d/.test(p), /[^a-z0-9]/i.test(p), p.length >= 14].filter(Boolean).length;
  $('#pw-bar').style.width = `${score * 25}%`;
  $('#pw-bar').style.background = ['#ff5a5a', '#ff5a5a', '#ffd23d', '#3dffa8', '#3dffa8'][score];
});
// Date of birth as DD/MM/YYYY: slashes are added while typing.
form.dob.addEventListener('input', () => {
  const digits = form.dob.value.replace(/\D/g, '').slice(0, 8);
  form.dob.value = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
});
function dobAge(s) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (!m) return NaN;
  const born = new Date(+m[3], +m[2] - 1, +m[1]);
  if (born.getDate() !== +m[1] || born.getMonth() !== +m[2] - 1) return NaN;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age--;
  return age;
}

// ---- profile photo
$('#photo-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const img = await loadFileImage(file);
    if (Math.min(img.naturalWidth, img.naturalHeight) < 300) throw new Error('That photo is too small. Use one at least 300 px wide.');
    form.photo.value = squareJpeg(img);
    $('#photo-preview').outerHTML = `<img id="photo-preview" src="${form.photo.value}" alt="Your photo">`;
  } catch (err) { toast(err.message, true); }
});

// ---- live selfie
let stream;
const video = $('#video');
async function loadChallenge() {
  const r = await api('/api/selfie-challenge', { method: 'POST', body: {} });
  $('#challenge').textContent = `Your pose: ${r.challenge}`;
}
$('#cam-start').addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1080 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    $('#cam-start').classList.add('hidden');
    $('#cam-snap').classList.remove('hidden');
  } catch {
    toast('We need your camera for the live selfie. Allow camera access in your browser settings.', true);
  }
});
$('#cam-snap').addEventListener('click', () => {
  form.selfie.value = squareJpeg(video, 720).replace(/^/, '');
  // mirror back so it looks like the preview
  const shot = $('#selfie-shot');
  shot.src = form.selfie.value;
  shot.style.transform = 'scaleX(-1)';
  shot.classList.remove('hidden');
  video.classList.add('hidden');
  $('#oval').classList.add('hidden');
  stopCam();
  $('#cam-snap').classList.add('hidden');
  $('#cam-retake').classList.remove('hidden');
});
$('#cam-retake').addEventListener('click', async () => {
  form.selfie.value = '';
  $('#selfie-shot').classList.add('hidden');
  video.classList.remove('hidden');
  $('#oval').classList.remove('hidden');
  $('#cam-retake').classList.add('hidden');
  await loadChallenge();
  $('#cam-start').click();
});
const stopCam = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

// ---- step checks in the browser (the server checks everything again)
const err = (field, msg) => { showFieldError(form, field, msg); return false; };
function check(n) {
  showFieldError(form, null);
  const v = (k) => form[k].value.trim();
  if (n === 1) {
    if (!/^[\p{L}][\p{L} .'-]+\s[\p{L} .'-]+$/u.test(v('name'))) return err('name', 'Enter your first and last name');
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v('email'))) return err('email', 'Enter a valid email');
    const p = form.password.value;
    if (p.length < 10 || !/[a-z]/i.test(p) || !/\d/.test(p) || !/[^a-z0-9]/i.test(p)) return err('password', 'Use 10+ characters with letters, a number and a symbol');
    if (!/^(\+?91|0)?[6-9]\d{9}$/.test(v('phone').replace(/[\s-]/g, ''))) return err('phone', 'Enter a valid 10-digit mobile number');
    const age = dobAge(v('dob'));
    if (Number.isNaN(age)) return err('dob', 'Enter your date of birth as DD/MM/YYYY');
    if (age < 18) return err('dob', 'You must be 18 or older to join');
    if (age > 80) return err('dob', 'Check your date of birth');
    if (!v('gender')) return err('gender', 'Choose one');
  }
  if (n === 2 && ASK_SOCIALS && !v('linkedin') && !v('instagram')) return err('linkedin', 'Add your LinkedIn or Instagram');
  if (n === 3) {
    if (v('home_city').length < 2) return err('home_city', 'Enter the city you are from');
    if (v('residency') === 'local' && !v('locality')) return err('locality', 'Choose your area in Bengaluru');
    if (v('residency') === 'visiting') {
      if (!v('visit_from')) return err('visit_from', 'When do you arrive?');
      if (!v('visit_to') || v('visit_to') < v('visit_from')) return err('visit_to', 'Leaving date must be after arrival');
    }
  }
  if (n === 3 && isFriend) {
    if (v('bio').length < 40) return err('bio', 'Write at least 40 characters about yourself');
    if (!v('activities')) return err('activities', 'Pick at least one');
    const r = Number(v('rate'));
    if (!(r >= 199 && r <= 5000)) return err('rate', 'Between ₹199 and ₹5,000');
  }
  if (n === 4) {
    if (v('unique_fact').length < 10) return err('unique_fact', 'Tell people one unique thing about you (10+ characters)');
    if (v('achievements').length < 10) return err('achievements', 'Share something you are proud of (10+ characters)');
    if (v('dreams').length < 10) return err('dreams', 'Share a dream or goal (10+ characters)');
  }
  if (n === 5 && !v('photo')) return err('photo', 'Add your profile photo');
  if (n === 6 && !v('selfie')) return err('selfie', 'Take your live selfie');
  if (n === 7 && !form.agree.checked) return err('agree', 'Tick to accept the rules');
  return true;
}

const FIELD_STEP = { name: 1, email: 1, password: 1, phone: 1, dob: 1, gender: 1, linkedin: 2, instagram: 2, locality: 3, residency: 3, home_city: 3, visit_from: 3, visit_to: 3, tagline: 3, bio: 3, activities: 3, rate: 3, languages: 3, occupation: 4, unique_fact: 4, achievements: 4, dreams: 4, fav_spot: 4, ask_me: 4, photo: 5, selfie: 6, agree: 7 };

function show(n) {
  step = n;
  $$('.step').forEach((s) => s.classList.toggle('hidden', Number(s.dataset.step) !== n));
  $('#progress').innerHTML = SHOWN.map((s) => `<div class="${s <= n ? 'on' : ''}"></div>`).join('');
  $('#back').style.visibility = n > 1 ? 'visible' : 'hidden';
  $('#next').textContent = n === STEPS ? 'Create my account 🎉' : 'Next →';
  $('#nav').classList.toggle('hidden', n > STEPS);
  $('#have-acc').classList.toggle('hidden', n > STEPS);
  if (n === 6 && !$('#challenge').textContent.startsWith('Your pose')) loadChallenge().catch(() => {});
  if (n !== 6) stopCam();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('#back').addEventListener('click', () => show(prevStep(step)));
$('#next').addEventListener('click', async () => {
  if (!check(step)) return;
  if (step < STEPS) return show(nextStep(step));
  const d = Object.fromEntries(new FormData(form));
  const body = { ...d, activities: d.activities ? d.activities.split('|') : [], is_friend: isFriend, agree: form.agree.checked, show_photo: form.show_photo.checked, rate: Number(d.rate) };
  $('#next').disabled = true;
  $('#next').textContent = 'Creating…';
  try {
    await api('/api/register', { method: 'POST', body });
    show(8);
  } catch (e) {
    const s = FIELD_STEP[e.field];
    if (s) { show(s); setTimeout(() => showFieldError(form, e.field, e.message), 50); }
    toast(e.message, true);
  } finally {
    $('#next').disabled = false;
    if (step === STEPS) $('#next').textContent = 'Create my account 🎉';
  }
});
show(1);
