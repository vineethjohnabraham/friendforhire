// Every rule for what members may enter. The browser checks the same things for
// quick feedback, but the server is the one that decides.

export const ACTIVITIES = [
  'Coffee & chats', 'Movie buddy', 'Dinner / lunch companion', 'Cafe hopping', 'Shopping buddy', 'Foodie trail',
  'Bengaluru city tour', 'Local guide for visitors', 'City walk & sightseeing', 'Concert / event plus-one',
  'Wedding / party plus-one (platonic)', 'Office party / networking plus-one', 'Reels / YouTube co-star',
  'Photography walk', 'Gym / run buddy', 'Sports match buddy', 'Trekking / day trip', 'Weekend day-out buddy',
  'Gaming', 'Board games', 'Study / co-working buddy', 'Book club', 'Language practice',
  'Help settling into Bengaluru', 'Just listen & talk',
];

export const LOCALITIES = [
  'Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Jayanagar', 'JP Nagar', 'BTM Layout', 'Marathahalli',
  'Electronic City', 'Hebbal', 'Yelahanka', 'Malleshwaram', 'Rajajinagar', 'MG Road / Brigade Road', 'Bellandur',
  'Sarjapur Road', 'Banashankari', 'Basavanagudi', 'Frazer Town', 'RT Nagar', 'Bannerghatta Road', 'Kalyan Nagar',
];

export const GENDERS = { boy: 'Boy', girl: 'Girl', nonbinary: 'Non-binary' };

export const REPORT_REASONS = [
  'Asked for non-platonic / sexual activity', 'Harassment or abuse', 'Fake profile / catfish', 'Asked for money outside the booking',
  'Did not show up', 'Underage', 'Unsafe behaviour', 'Other',
];

// Selfie liveness prompts: the member must do this in the live camera selfie,
// so a photo copied from the internet can't pass the admin check.
export const SELFIE_CHALLENGES = [
  'Show a peace sign ✌️ next to your face', 'Touch your left ear with your right hand', 'Give a thumbs up 👍 under your chin',
  'Hold up three fingers next to your cheek', 'Cover one eye with your hand', 'Point at your nose',
  'Hold your palm open next to your face', 'Make an OK sign 👌 near your eye',
];

// Words that mean someone wants more than a platonic meetup. Used on bios, hire
// requests and chat. Matching is on whole words, so normal sentences aren't caught.
const BLOCKED = [
  'sex', 'sexy', 'sexual', 'hookup', 'hook up', 'escort', 'escorts', 'nsfw', 'nude', 'nudes', 'naked', 'intimate', 'intimacy',
  'body massage', 'b2b', 'happy ending', 'sugar daddy', 'sugar mommy', 'sugar baby', 'fwb', 'friends with benefits', 'one night',
  'onlyfans', 'romance', 'romantic', 'cuddle', 'cuddling', 'kiss', 'kissing', 'make out', 'bedroom', 'hotel room',
  'overnight', 'sleepover', 'girlfriend experience', 'boyfriend experience', 'gfe', 'bfe', 'call girl', 'call boy', 'erotic',
  'fetish', 'horny', 'lingerie', 'stripper', 'webcam', 'video call nude', 'sext', 'sexting', 'dating', 'date night',
];
const BLOCKED_RE = new RegExp(`(^|[^a-z])(${BLOCKED.map((w) => w.replace(/ /g, '\\s+')).join('|')})(?=$|[^a-z])`, 'i');

/** Returns the blocked phrase if the text crosses the platonic line, else ''. */
export function nonPlatonic(text) {
  const m = BLOCKED_RE.exec(String(text || '').toLowerCase());
  return m ? m[2] : '';
}

// Throw-away inbox providers, rejected at sign-up.
const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com',
  'getnada.com', 'sharklasers.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com',
  'emailondeck.com', 'mohmal.com', 'tempail.com', 'burnermail.io', 'mailnesia.com', 'spamgourmet.com', 'moakt.com',
]);

export class Invalid extends Error {
  constructor(field, message) { super(message); this.field = field; }
}

const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

export function email(v) {
  const e = str(v, 190).toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e)) throw new Invalid('email', 'Enter a valid email address');
  if (DISPOSABLE.has(e.split('@')[1])) throw new Invalid('email', 'Use your real email, not a temporary inbox');
  return e;
}

export function password(v, mail = '') {
  const p = String(v ?? '');
  if (p.length < 10) throw new Invalid('password', 'Password needs at least 10 characters');
  if (p.length > 100) throw new Invalid('password', 'Password is too long');
  if (!/[a-z]/i.test(p) || !/\d/.test(p) || !/[^a-z0-9]/i.test(p)) {
    throw new Invalid('password', 'Use letters, at least one number and one symbol');
  }
  const local = mail.split('@')[0];
  if (local.length >= 4 && p.toLowerCase().includes(local)) throw new Invalid('password', "Password can't contain your email name");
  return p;
}

export function name(v) {
  const n = str(v, 60).replace(/\s+/g, ' ');
  if (!/^[\p{L}][\p{L} .'-]{1,58}$/u.test(n)) throw new Invalid('name', 'Enter your real name (letters only)');
  if (!/\s/.test(n)) throw new Invalid('name', 'Enter your first and last name');
  return n;
}

export function gender(v) {
  if (!GENDERS[v]) throw new Invalid('gender', 'Choose how you identify');
  return v;
}

/** Date of birth typed as DD/MM/YYYY (also accepts YYYY-MM-DD); stored as YYYY-MM-DD. Members must be 18+. */
export function dob(v) {
  const d = str(v, 10);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(d);
  const m = dmy ? [d, dmy[3], dmy[2].padStart(2, '0'), dmy[1].padStart(2, '0')] : /^(\d{4})-(\d\d)-(\d\d)$/.exec(d);
  const born = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!born || born.getUTCDate() !== +m[3] || born.getUTCMonth() !== +m[2] - 1) throw new Invalid('dob', 'Enter your date of birth as DD/MM/YYYY');
  const now = new Date();
  let age = now.getUTCFullYear() - born.getUTCFullYear();
  if (now.getUTCMonth() < born.getUTCMonth() || (now.getUTCMonth() === born.getUTCMonth() && now.getUTCDate() < born.getUTCDate())) age--;
  if (age < 18) throw new Invalid('dob', 'You must be 18 or older to join');
  if (age > 80) throw new Invalid('dob', 'Check your date of birth');
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function age(d) {
  const [y, m, day] = d.split('-').map(Number);
  const now = new Date();
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < day)) a--;
  return a;
}

/** Indian mobile number, stored as 10 digits. */
export function phone(v) {
  const p = str(v, 20).replace(/[\s-]/g, '').replace(/^(\+91|0091|91(?=\d{10}$)|0)/, '');
  if (!/^[6-9]\d{9}$/.test(p)) throw new Invalid('phone', 'Enter a valid 10-digit Indian mobile number');
  return p;
}

/** LinkedIn profile URL, normalised to https://www.linkedin.com/in/<id>. */
export function linkedin(v) {
  const s = str(v, 200);
  if (!s) return null;
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9\-_%]{3,100})\/?(?:\?.*)?$/i.exec(s);
  if (!m) throw new Invalid('linkedin', 'Paste your LinkedIn profile link, like linkedin.com/in/your-name');
  return `https://www.linkedin.com/in/${m[1].toLowerCase()}`;
}

/** Instagram handle (without @), from a handle or a profile link. */
export function instagram(v) {
  const s = str(v, 120);
  if (!s) return null;
  const m = /^(?:@|(?:https?:\/\/)?(?:www\.)?instagram\.com\/)?([A-Za-z0-9._]{1,30})\/?(?:\?.*)?$/i.exec(s);
  if (!m || /^\.|\.$|\.\./.test(m[1])) throw new Invalid('instagram', 'Enter your Instagram handle, like @yourname');
  return m[1].toLowerCase();
}

export function text(v, field, max, { required = false, min = 0 } = {}) {
  const t = str(v, max * 2);
  if (required && t.length < Math.max(min, 1)) throw new Invalid(field, min > 1 ? `Write at least ${min} characters` : 'This is required');
  if (t.length > max) throw new Invalid(field, `Keep it under ${max} characters`);
  const bad = nonPlatonic(t);
  if (bad) throw new Invalid(field, `“${bad}” isn't allowed. FriendForHire is strictly platonic.`);
  return t;
}

export function activities(v) {
  const list = (Array.isArray(v) ? v : String(v || '').split(',')).map((a) => String(a).trim()).filter((a) => ACTIVITIES.includes(a));
  return [...new Set(list)].slice(0, 10);
}

export function locality(v) {
  const l = str(v, 60);
  if (l && !LOCALITIES.includes(l)) throw new Invalid('locality', 'Choose an area from the list');
  return l;
}

export function rate(v, isFriend) {
  const r = Math.round(Number(v) || 0);
  if (!isFriend) return 0;
  if (r < 199 || r > 5000) throw new Invalid('rate', 'Set an hourly rate between ₹199 and ₹5,000');
  return r;
}

/**
 * A JPEG/PNG/WebP sent from the browser as a data URL. Checks the real file
 * bytes, not just the label, and the size.
 */
export function image(v, field, maxKb = 1500) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(v || ''));
  if (!m) throw new Invalid(field, 'Add a photo');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > maxKb * 1024) throw new Invalid(field, 'That photo is too large');
  if (buf.length < 8 * 1024) throw new Invalid(field, 'That photo is too small or blank');
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const png = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const webp = buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
  if (!jpeg && !png && !webp) throw new Invalid(field, "That file isn't a photo");
  return { buf, ext: jpeg ? 'jpg' : png ? 'png' : 'webp' };
}

export function hireDate(v) {
  const d = str(v, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(d)) throw new Invalid('date', 'Choose a date');
  const t = new Date(`${d}T00:00:00+05:30`).getTime();
  const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) + 'T00:00:00+05:30').getTime();
  if (!(t >= today)) throw new Invalid('date', 'Choose today or a later date');
  if (t > today + 60 * 864e5) throw new Invalid('date', 'You can book up to 60 days ahead');
  return d;
}

/** Meetups happen between 8 am and 10 pm only. */
export function hireTime(v, hours) {
  const t = str(v, 5);
  const m = /^(\d\d):(\d\d)$/.exec(t);
  if (!m || +m[2] % 15) throw new Invalid('start_time', 'Choose a start time');
  const start = +m[1] * 60 + +m[2];
  if (start < 8 * 60 || start + hours * 60 > 22 * 60) throw new Invalid('start_time', 'Meetups run between 8 am and 10 pm');
  return t;
}

export const RESIDENCY = { local: 'Lives in Bengaluru', visiting: 'Visiting Bengaluru' };

export function residency(v) {
  if (!RESIDENCY[v]) throw new Invalid('residency', 'Tell us if you live in Bengaluru or are visiting');
  return v;
}

/** Hometown / city someone is from, e.g. "Mumbai, Maharashtra". */
export function homeCity(v) {
  const c = str(v, 80).replace(/\s+/g, ' ');
  if (!/^[\p{L}][\p{L} .,'()-]{1,79}$/u.test(c)) throw new Invalid('home_city', 'Enter the city you are from');
  return c;
}

export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const dayMs = (d) => new Date(`${d}T00:00:00Z`).getTime();

/** Visit dates for people visiting Bengaluru: arrival up to a year ahead, stay up to 6 months. */
export function visit(from, to) {
  const f = str(from, 10);
  const t = str(to, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(f) || Number.isNaN(dayMs(f))) throw new Invalid('visit_from', 'When do you arrive in Bengaluru?');
  if (!/^\d{4}-\d\d-\d\d$/.test(t) || Number.isNaN(dayMs(t))) throw new Invalid('visit_to', 'When do you leave Bengaluru?');
  const today = todayIST();
  if (t < today) throw new Invalid('visit_to', 'Your leaving date has already passed');
  if (t < f) throw new Invalid('visit_to', 'Leaving date must be after arrival');
  if (dayMs(f) > dayMs(today) + 365 * 864e5) throw new Invalid('visit_from', 'Add visits up to a year ahead');
  if (dayMs(t) - dayMs(f) > 183 * 864e5) throw new Invalid('visit_to', 'Visits can be up to 6 months. Staying longer? Choose "I live in Bengaluru".');
  return { visit_from: f, visit_to: t };
}

/** YYYY-MM-DD → DD/MM/YYYY for display. */
export const ddmmyyyy = (d) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d.split('-').reverse().join('/') : d || '');

/** "Your story" fields shown as highlights on public profiles. */
export const STORY = [
  { key: 'occupation', label: 'What I do', max: 80, min: 0 },
  { key: 'unique_fact', label: 'Something unique about me', max: 200, min: 10 },
  { key: 'achievements', label: "I'm proud of", max: 300, min: 10 },
  { key: 'dreams', label: 'My dream', max: 300, min: 10 },
  { key: 'fav_spot', label: 'Favourite Bengaluru spot', max: 80, min: 0 },
  { key: 'ask_me', label: 'Ask me about', max: 120, min: 0 },
];

export function story(b) {
  const out = {};
  for (const f of STORY) out[f.key] = text(b?.[f.key], f.key, f.max, { required: f.min > 0, min: f.min });
  return out;
}
