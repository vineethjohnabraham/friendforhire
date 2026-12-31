// FriendForHire.in — hire a friend in Bengaluru. Strictly platonic.
import './env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)); // works on every Node version cPanel offers
import crypto from 'node:crypto';
import express from 'express';
import session from 'express-session';
import compression from 'compression';
import bcrypt from 'bcryptjs';
import { initDb, one, all, run, uploadDir, privateDir, dialect, isDuplicate, duplicateField } from './db.js';
import { DbStore, sessionSecret } from './session-store.js';
import { layout, sendLater, sendMail, smtpEnabled, readOutbox, esc, mailStatus } from './mailer.js';
import * as V from './validate.js';
import { sampleProfiles } from './samples.js';

const PORT = Number(process.env.PORT) || 3000;
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PROD = process.env.NODE_ENV === 'production';
const FEE = Number(process.env.JOINING_FEE) || 499;
// New Year offer: no joining fee for anyone who joins up to and including this date (India time).
const OFFER_ENDS = process.env.OFFER_ENDS || '2027-01-31';
const ADMIN_EMAILS = (process.env.ADMIN_EMAIL || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const PUBLIC = path.join(HERE, 'public');
// Who gets "someone joined, please verify" emails: SUPERADMIN_EMAIL plus everyone in ADMIN_EMAIL.
const NOTIFY_EMAILS = [...new Set([...ADMIN_EMAILS, ...(process.env.SUPERADMIN_EMAIL || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean)])];

const offerActive = () => Date.now() <= new Date(`${OFFER_ENDS}T23:59:59+05:30`).getTime();

try {
  await initDb();
} catch (e) {
  const why = `Database connection failed (${e.code || 'error'}): ${e.message}\nCheck DB_HOST, DB_NAME, DB_USER and DB_PASSWORD, and that the user is added to the database with ALL PRIVILEGES.`;
  try { fs.appendFileSync(path.join(HERE, 'startup-error.log'), `[${new Date().toISOString()}] ${why}\n\n`); } catch { /* ignore */ }
  console.error(why);
  const down = express();
  down.use((req, res) => res.status(503).send('<!doctype html><meta charset="utf-8"><title>FriendForHire</title><body style="background:#07070b;color:#fff;font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h1 style="color:#ff2d95">We\'ll be right back</h1><p>FriendForHire is getting ready. Please try again in a few minutes.</p></div>'));
  down.listen(Number(process.env.PORT) || 3000);
  await new Promise(() => {}); // keep the maintenance page running; fix .env and restart
}
setImmediate(() => seedDemo().catch((e) => console.error(e)));

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());

// Everyone ends up on https://<APP_URL host>. Visitors who type http:// or reach the
// site through another address of the same hosting account (www., hosting sub-domains)
// are sent to the real one, so the browser never shows "Not secure".
const CANON = new URL(APP_URL);
/** True when the visitor used plain http. Hosting set-ups mark this in different ways. */
function arrivedOnHttp(req) {
  const h = (k) => String(req.headers[k] || '').split(',')[0].trim().toLowerCase();
  // Our host (Apache + Passenger) adds "x-forwarded-proto: https" to secure visits and nothing
  // to plain http ones, so in production a missing marker means http.
  if (PROD && !h('x-forwarded-proto')) return true;
  return h('x-forwarded-proto') === 'http' || h('x-forwarded-scheme') === 'http' || h('x-scheme') === 'http' ||
    h('x-forwarded-ssl') === 'off' || h('front-end-https') === 'off' || h('x-forwarded-port') === '80';
}
app.use((req, res, next) => {
  if (!PROD || CANON.protocol !== 'https:') return next();
  const host = String(req.headers.host || '').toLowerCase();
  const plainHttp = arrivedOnHttp(req);
  const otherAddress = host !== CANON.host && host.includes(CANON.hostname);
  if ((plainHttp || otherAddress) && (req.method === 'GET' || req.method === 'HEAD')) return res.redirect(301, `${CANON.origin}${req.originalUrl}`);
  next();
});

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=63072000');
  next();
});

app.use(session({
  store: new DbStore(),
  secret: sessionSecret(),
  name: 'ffh.sid',
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD, maxAge: 30 * 864e5 },
}));

// Registration and photo changes carry images, so they get a bigger body limit.
app.use(['/api/register', '/api/me/photo'], express.json({ limit: '5mb' }));
app.use(express.json({ limit: '50kb' }));
app.use('/review', express.urlencoded({ extended: false, limit: '10kb' }));

// Changes must come as JSON from our own pages (blocks cross-site form posts).
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'Send JSON' });
  next();
});

app.use('/uploads', express.static(uploadDir, { maxAge: '7d', fallthrough: false }));

// Release stamp: a fingerprint of the site files, the same in every server process.
// The first page a browser loads after an update tells it to drop its saved copies
// (Clear-Site-Data), and open pages see the new stamp and offer "Reload now".
const RELEASE = (() => {
  const h = crypto.createHash('sha1');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f); else h.update(e.name).update(fs.readFileSync(f));
    }
  };
  walk(PUBLIC);
  for (const f of ['server.bundle.mjs', 'server.js']) {
    try { h.update(fs.readFileSync(path.join(HERE, f))); break; } catch { /* next */ }
  }
  return h.digest('hex').slice(0, 12);
})();

app.get('/api/version', (req, res) => {
  const pick = ['x-forwarded-proto', 'x-forwarded-scheme', 'x-scheme', 'x-forwarded-ssl', 'front-end-https', 'x-forwarded-port', 'x-forwarded-host'];
  const scheme = Object.fromEntries(pick.filter((k) => req.headers[k]).map((k) => [k, String(req.headers[k]).slice(0, 40)]));
  res.set('Cache-Control', 'no-store').json({ release: RELEASE, scheme: { ...scheme, protocol: req.protocol, http: arrivedOnHttp(req) } });
});

app.use((req, res, next) => {
  const page = req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/uploads/') && (!path.extname(req.path) || req.path.endsWith('.html'));
  if (page && !new RegExp(`(?:^|;\\s*)ffh_release=${RELEASE}(?:;|$)`).test(req.headers.cookie || '')) {
    res.set('Clear-Site-Data', '"cache"');
    res.append('Set-Cookie', `ffh_release=${RELEASE}; Path=/; Max-Age=31536000; SameSite=Lax${PROD ? '; Secure' : ''}`);
  }
  next();
});
// ---------------------------------------------------------------- visitor counts
// Counts unique visitors to the main pages without cookies or outside trackers: each visitor
// is a one-way scrambled code made from their IP address and browser with a secret key, so it
// can't be turned back into either. Bots, link previews and admins are not counted.
const VIEW_PAGES = { '/': 'home', '/index.html': 'home', '/browse': 'browse', '/browse.html': 'browse', '/join': 'join', '/join.html': 'join' };
const BOT_UA = /bot|crawl|spider|slurp|preview|fetch|monitor|curl|wget|python|java\/|httpclient|okhttp|axios|go-http|headless|lighthouse|pingdom|uptime|facebookexternalhit|whatsapp|telegram|discord|skype|slack|scan|check/i;
const VIEW_SALT = `views:${sessionSecret()}`;
const VIEW_UPSERT = dialect === 'mysql'
  ? 'INSERT INTO page_views (day, page, visitor, views, first_at) VALUES (?, ?, ?, 1, ?) ON DUPLICATE KEY UPDATE views = views + 1'
  : 'INSERT INTO page_views (day, page, visitor, views, first_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT(day, page, visitor) DO UPDATE SET views = views + 1';
app.use((req, res, next) => {
  const page = req.method === 'GET' && VIEW_PAGES[req.path];
  const ua = String(req.headers['user-agent'] || '');
  const prefetch = /prefetch|prerender/i.test(`${req.headers['sec-purpose'] || ''} ${req.headers.purpose || ''}`);
  if (page && ua && !BOT_UA.test(ua) && !prefetch && !req.session?.admin && !req.session?.impersonator) {
    const visitor = crypto.createHash('sha256').update(`${VIEW_SALT}|${req.ip}|${ua}`).digest('hex').slice(0, 32);
    run(VIEW_UPSERT, V.todayIST(), page, visitor, Date.now()).catch((e) => console.error('view count:', e.message));
  }
  next();
});

// Pages, scripts and styles are re-checked on every visit (cheap, thanks to ETags), so an update shows up at once.
app.use(express.static(PUBLIC, { extensions: ['html'], maxAge: 0, setHeaders: (res) => res.set('Cache-Control', 'no-cache') }));

// ---------------------------------------------------------------- helpers
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const hits = new Map();
/** Allows `max` attempts per `minutes` for this IP and key. */
function limit(key, max, minutes) {
  if (!PROD) max *= 20; // easier testing on your own computer
  return (req, res, next) => {
    const k = `${key}:${req.ip}`;
    const now = Date.now();
    const h = (hits.get(k) || []).filter((t) => t > now - minutes * 60e3);
    if (h.length >= max) return res.status(429).json({ error: 'Too many tries. Take a breather and try again in a bit.' });
    h.push(now);
    hits.set(k, h);
    next();
  };
}
setInterval(() => { const cut = Date.now() - 3600e3; for (const [k, v] of hits) if (!v.some((t) => t > cut)) hits.delete(k); }, 600e3).unref();

async function currentUser(req) {
  if (!req.session.userId) return null;
  const u = await one('SELECT * FROM users WHERE id = ?', req.session.userId);
  if (!u || u.status === 'banned') { req.session.userId = null; return null; }
  if (!u.last_seen || Date.now() - Number(u.last_seen) > 300e3) run('UPDATE users SET last_seen = ? WHERE id = ?', Date.now(), u.id).catch(() => {});
  return u;
}

const isAdmin = (req, u) => !req.session.impersonator && (req.session.admin === true) ||
  !req.session.impersonator && Boolean(u && u.email_verified && ADMIN_EMAILS.includes(u.email));
const feeOk = (u) => u.fee_status === 'waived' || u.fee_status === 'paid';
/** Approved, email confirmed and joining fee settled: may hire and be hired. */
const active = (u) => u.status === 'approved' && Boolean(u.email_verified) && feeOk(u);

const auth = wrap(async (req, res, next) => {
  const u = await currentUser(req);
  if (!u) return res.status(401).json({ error: 'Log in first' });
  req.user = u;
  next();
});
const adminOnly = wrap(async (req, res, next) => {
  const u = await currentUser(req);
  if (!isAdmin(req, u)) return res.status(403).json({ error: 'Admins only' });
  req.user = u;
  next();
});

/** The photo other members may see: none when the member chose to hide it. */
const shownPhoto = (photo, show) => (Number(show ?? 0) ? photoUrl(photo) : '');
const photoUrl = (p) => (!p ? '' : p.startsWith('https://') ? p : `/uploads/${p}`);
const firstName = (n) => String(n).split(' ')[0];
const randomToken = () => crypto.randomBytes(32).toString('hex');
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function makeToken(userId, kind, hours) {
  const t = randomToken();
  await run('DELETE FROM tokens WHERE user_id = ? AND kind = ?', userId, kind);
  await run('INSERT INTO tokens (token, user_id, kind, expires) VALUES (?, ?, ?, ?)', hashToken(t), userId, kind, Date.now() + hours * 3600e3);
  return t;
}
async function useToken(t, kind) {
  if (!/^[a-f0-9]{64}$/.test(String(t || ''))) return null;
  const row = await one('SELECT * FROM tokens WHERE token = ? AND kind = ?', hashToken(t), kind);
  if (!row) return null;
  await run('DELETE FROM tokens WHERE token = ?', row.token);
  return Number(row.expires) > Date.now() ? row.user_id : null;
}

function saveImage(img, dir, prefix) {
  const file = `${prefix}-${crypto.randomBytes(8).toString('hex')}.${img.ext}`;
  fs.writeFileSync(path.join(dir, file), img.buf);
  return file;
}

async function sendVerify(u, { wait = false } = {}) {
  const t = await makeToken(u.id, 'verify', 48);
  return (wait ? sendMail : sendLater)({
    to: u.email,
    subject: 'Confirm your email for FriendForHire',
    ...layout({
      heading: `Hey ${firstName(u.name)}, you're almost in!`,
      intro: 'Tap below to confirm your email. After that our team checks your selfie against your profile photo, usually within 24 hours.',
      button: 'Confirm my email',
      url: `${APP_URL}/auth/verify?t=${t}`,
      outro: "Didn't sign up? Ignore this email and nothing happens.",
    }),
  });
}

function notifyAdmins(subject, intro, url = `${APP_URL}/admin`) {
  for (const to of NOTIFY_EMAILS) sendLater({ to, subject, ...layout({ heading: subject, intro, button: 'Open admin', url }) });
}

/** Why a member is or isn't listed in Browse (same rules as /api/friends). */
function browseStatus(u) {
  const why = [];
  if (u.status === 'rejected' || u.status === 'banned') why.push(`status is "${u.status}"`);
  if (!u.is_friend) why.push('chose "Only hire friends"');
  if (u.residency === 'visiting' && u.visit_to && u.visit_to < V.todayIST()) why.push('their visit dates have ended');
  const pendingWhy = [];
  if (u.status !== 'approved') pendingWhy.push('not approved yet');
  if (!u.email_verified) pendingWhy.push('email not confirmed');
  if (!feeOk(u)) pendingWhy.push('joining fee not paid');
  return { visible: why.length === 0, why, bookable: why.length === 0 && pendingWhy.length === 0, pending: pendingWhy };
}

/** What other members may see about someone. Never the email, phone, date of birth or social links. */
function publicProfile(u) {
  return {
    id: u.id,
    name: firstName(u.name), // surnames are never shown to other members or visitors
    first_name: firstName(u.name),
    gender: u.gender,
    age: V.age(u.dob),
    city: u.city,
    locality: u.locality,
    residency: u.residency,
    home_city: u.home_city,
    visit_from: u.visit_from || '',
    visit_to: u.visit_to || '',
    tagline: u.tagline,
    bio: u.bio,
    languages: u.languages,
    story: Object.fromEntries(V.STORY.map((f) => [f.key, u[f.key] || ''])),
    activities: u.activities ? u.activities.split('|') : [],
    rate: u.rate,
    photo: shownPhoto(u.photo, u.show_photo),
    bookable: active(u) && Boolean(u.is_friend) && !u.is_demo,
    verified: { selfie: u.status === 'approved' && Boolean(u.email_verified) && !u.is_demo, email: Boolean(u.email_verified), linkedin: Boolean(u.linkedin), instagram: Boolean(u.instagram) },
    // Sample profiles show as online while SAMPLES_ONLINE isn't "false" (set it to false later to turn this off).
    online: (u.is_demo && process.env.SAMPLES_ONLINE !== 'false') || Boolean(u.last_seen && Date.now() - Number(u.last_seen) < 15 * 60e3),
    member_since: Number(u.created_at),
    demo: Boolean(u.is_demo),
  };
}

function ownProfile(u, req) {
  return {
    ...publicProfile(u),
    name: u.name,
    photo: photoUrl(u.photo),
    show_photo: Boolean(Number(u.show_photo ?? 0)),
    email: u.email,
    phone: u.phone,
    dob: u.dob,
    linkedin: u.linkedin || '',
    instagram: u.instagram || '',
    is_friend: Boolean(u.is_friend),
    status: u.status,
    status_note: u.status_note,
    email_verified: Boolean(u.email_verified),
    fee_status: u.fee_status,
    active: active(u),
    admin: isAdmin(req, u),
    browse: browseStatus(u),
  };
}

/** Lives in Bengaluru (area required) or visiting (visit dates required); everyone says where they are from. */
function placeFields(b) {
  const residency = V.residency(b.residency);
  const home_city = V.homeCity(b.home_city);
  const locality = V.locality(b.locality);
  if (residency === 'local' && !locality) throw new V.Invalid('locality', 'Choose your area in Bengaluru');
  const dates = residency === 'visiting' ? V.visit(b.visit_from, b.visit_to) : { visit_from: null, visit_to: null };
  return { residency, home_city, locality, ...dates };
}

// ---------------------------------------------------------------- config
app.get('/api/config', wrap(async (req, res) => {
  const u = await currentUser(req);
  res.json({
    release: RELEASE,
    offer: { active: offerActive(), ends: OFFER_ENDS, fee: FEE },
    activities: V.ACTIVITIES,
    localities: V.LOCALITIES,
    genders: V.GENDERS,
    residency: V.RESIDENCY,
    reportReasons: V.REPORT_REASONS,
    story: V.STORY,
    me: u ? { id: u.id, first_name: firstName(u.name), photo: photoUrl(u.photo), status: u.status, admin: isAdmin(req, u), active: active(u), unread: await unreadCount(u.id), requests: Number((await one("SELECT COUNT(*) AS n FROM hires WHERE friend_id = ? AND status = 'pending'", u.id)).n), impersonating: req.session.impersonator ? u.name : '' }
      : req.session.admin ? { id: 0, first_name: 'Admin', photo: '', status: 'approved', admin: true } : null,
  });
}));

/** Public, anonymous member counts by area and hometown for the home page (no names or profiles). */
let statsCache = { at: 0, data: null };
const titleCase = (t) => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
app.get('/api/stats', wrap(async (req, res) => {
  if (statsCache.data && Date.now() - statsCache.at < 5 * 60e3) return res.json(statsCache.data);
  const rows = await all("SELECT gender, residency, locality, home_city, is_friend FROM users WHERE status IN ('approved','pending')");
  const count = (key) => {
    const m = new Map();
    for (const r of rows) { const k = key(r); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return [...m].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  };
  const areas = count((r) => r.residency === 'local' && r.locality);
  const hometowns = count((r) => { const c = titleCase(String(r.home_city || '').split(',')[0]); return c && !/^(bengaluru|bangalore)$/i.test(c) ? c : ''; });
  const data = {
    members: rows.length,
    friends: rows.filter((r) => r.is_friend).length,
    boys: rows.filter((r) => r.gender === 'boy').length,
    girls: rows.filter((r) => r.gender === 'girl').length,
    locals: rows.filter((r) => r.residency === 'local').length,
    visitors: rows.filter((r) => r.residency === 'visiting').length,
    areas: areas.slice(0, 12),
    area_count: areas.length,
    hometowns: hometowns.slice(0, 12),
    hometown_count: hometowns.length,
  };
  statsCache = { at: Date.now(), data };
  res.json(data);
}));

// ---------------------------------------------------------------- sign up
app.post('/api/selfie-challenge', (req, res) => {
  const c = V.SELFIE_CHALLENGES[crypto.randomInt(V.SELFIE_CHALLENGES.length)];
  req.session.selfieChallenge = c;
  res.json({ challenge: c });
});

app.post('/api/register', limit('register', 5, 60), wrap(async (req, res) => {
  const b = req.body || {};
  try {
    if (b.agree !== true) throw new V.Invalid('agree', 'You need to accept the platonic-only rules');
    const email = V.email(b.email);
    const password = V.password(b.password, email);
    const name = V.name(b.name);
    const gender = V.gender(b.gender);
    const dob = V.dob(b.dob);
    const phone = V.phone(b.phone);
    const linkedin = V.linkedin(b.linkedin);
    const instagram = V.instagram(b.instagram);
    const place = placeFields(b);
    const isFriend = b.is_friend !== false;
    const tagline = V.text(b.tagline, 'tagline', 120);
    const bio = V.text(b.bio, 'bio', 1200, { required: isFriend, min: 40 });
    const acts = V.activities(b.activities);
    if (isFriend && !acts.length) throw new V.Invalid('activities', 'Pick at least one thing you like doing');
    const rate = V.rate(b.rate, isFriend);
    const languages = V.text(b.languages, 'languages', 200);
    const storyVals = V.story(b);
    const photo = V.image(b.photo, 'photo');
    const selfie = V.image(b.selfie, 'selfie');
    const challenge = req.session.selfieChallenge;
    if (!challenge) throw new V.Invalid('selfie', 'Take your live selfie again');
    if (await one('SELECT id FROM users WHERE email = ?', email)) throw new V.Invalid('email', 'That email already has an account. Log in instead.');

    const hash = await bcrypt.hash(password, 12);
    const photoFile = saveImage(photo, uploadDir, 'p');
    const selfieFile = saveImage(selfie, privateDir, 's');
    let r;
    try {
      r = await run(`INSERT INTO users (email, password_hash, name, gender, dob, phone, locality, residency, home_city, visit_from, visit_to, tagline, bio, languages, activities, rate,
        is_friend, linkedin, instagram, photo, selfie, selfie_challenge, status, fee_status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      email, hash, name, gender, dob, phone, place.locality, place.residency, place.home_city, place.visit_from, place.visit_to, tagline, bio, languages, acts.join('|'), rate,
      isFriend ? 1 : 0, linkedin, instagram, photoFile, selfieFile, challenge, offerActive() ? 'waived' : 'due', Date.now());
    } catch (e) {
      fs.rmSync(path.join(uploadDir, photoFile), { force: true });
      fs.rmSync(path.join(privateDir, selfieFile), { force: true });
      if (!isDuplicate(e)) throw e;
      const f = duplicateField(e) || 'email';
      const msg = { email: 'That email already has an account', phone: 'That mobile number is already registered', linkedin: 'That LinkedIn profile is already linked to an account', instagram: 'That Instagram is already linked to an account' }[f];
      throw new V.Invalid(f, msg);
    }
    delete req.session.selfieChallenge;
    await run(`UPDATE users SET ${Object.keys(storyVals).map((k) => `${k} = ?`).join(', ')}, show_photo = ?, photo_choice_set = 1 WHERE id = ?`, ...Object.values(storyVals), b.show_photo === true ? 1 : 0, r.insertId);
    const u = await one('SELECT * FROM users WHERE id = ?', r.insertId);
    await new Promise((ok, fail) => req.session.regenerate((e) => (e ? fail(e) : ok())));
    req.session.userId = u.id;
    await sendVerify(u);
    notifyNewMember(u, 'New member to verify');
    res.json({ ok: true });
  } catch (e) {
    if (e instanceof V.Invalid) return res.status(400).json({ error: e.message, field: e.field });
    throw e;
  }
}));

app.get('/auth/verify', wrap(async (req, res) => {
  const id = await useToken(req.query.t, 'verify');
  if (!id) return res.redirect('/login?verify=expired');
  await run('UPDATE users SET email_verified = 1 WHERE id = ?', id);
  await new Promise((ok, fail) => req.session.regenerate((e) => (e ? fail(e) : ok())));
  req.session.userId = id;
  res.redirect('/me?verified=1');
}));

app.post('/api/resend-verify', limit('resend', 3, 60), auth, wrap(async (req, res) => {
  if (!req.user.email_verified) await sendVerify(req.user);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- log in
let superFails = [];
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-x1!', 10);

app.post('/api/login', limit('login', 10, 15), wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const regen = () => new Promise((ok, fail) => req.session.regenerate((e) => (e ? fail(e) : ok())));

  const sid = (process.env.SUPERADMIN_ID || '').toLowerCase();
  const spw = process.env.SUPERADMIN_PASSWORD || '';
  if (sid && spw && email === sid) {
    // Guessing from many IPs at once: after 20 wrong tries in an hour the superadmin login pauses.
    const now = Date.now();
    superFails = superFails.filter((t) => t > now - 3600e3);
    if (superFails.length >= 20) return res.status(429).json({ error: 'Too many tries. Take a breather and try again in a bit.' });
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(spw).digest();
    if (!crypto.timingSafeEqual(a, b)) { superFails.push(now); return res.status(401).json({ error: 'Wrong email or password' }); }
    await regen();
    req.session.admin = true;
    return res.json({ ok: true, next: '/admin' });
  }

  const u = await one('SELECT * FROM users WHERE email = ?', email);
  const ok = await bcrypt.compare(password, u?.password_hash || DUMMY_HASH);
  if (!u || !ok || u.is_demo) return res.status(401).json({ error: 'Wrong email or password' });
  if (u.status === 'banned') return res.status(403).json({ error: 'This account has been suspended for breaking the community rules.' });
  await regen();
  req.session.userId = u.id;
  res.json({ ok: true, next: '/me' });
}));

app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.post('/api/forgot', limit('forgot', 5, 60), wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE email = ?', String(req.body?.email || '').trim().toLowerCase());
  if (u && !u.is_demo && u.status !== 'banned') {
    const t = await makeToken(u.id, 'reset', 2);
    sendLater({
      to: u.email,
      subject: 'Reset your FriendForHire password',
      ...layout({ heading: 'Forgot your password?', intro: 'No stress. Tap below to choose a new one. The link works for 2 hours.', button: 'Choose a new password', url: `${APP_URL}/reset?t=${t}`, outro: "If you didn't ask for this, ignore this email. Your password stays the same." }),
    });
  }
  res.json({ ok: true }); // same answer either way, so emails can't be fished for
}));

app.post('/api/reset', limit('reset', 10, 60), wrap(async (req, res) => {
  const u0 = await one('SELECT t.user_id, u.email FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token = ? AND t.kind = ?', hashToken(String(req.body?.t || '')), 'reset');
  let password;
  try { password = V.password(req.body?.password, u0?.email || ''); } catch (e) { return res.status(400).json({ error: e.message, field: 'password' }); }
  const id = await useToken(req.body?.t, 'reset');
  if (!id) return res.status(400).json({ error: 'That link has expired. Ask for a new one.' });
  await run('UPDATE users SET password_hash = ? WHERE id = ?', await bcrypt.hash(password, 12), id);
  await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${id},%`).catch(() => {});
  await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${id}}%`).catch(() => {});
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- my profile
app.get('/api/me', auth, wrap(async (req, res) => res.json({ ...ownProfile(req.user, req), availability: await availabilityOf(req.user.id) })));

app.put('/api/me', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const u = req.user;
  try {
    const isFriend = b.is_friend !== false;
    const fields = {
      tagline: V.text(b.tagline, 'tagline', 120),
      bio: V.text(b.bio, 'bio', 1200, { required: isFriend, min: 40 }),
      languages: V.text(b.languages, 'languages', 200),
      ...V.story(b),
      ...placeFields(b),
      activities: V.activities(b.activities).join('|'),
      rate: V.rate(b.rate, isFriend),
      is_friend: isFriend ? 1 : 0,
      show_photo: b.show_photo === true ? 1 : 0,
      photo_choice_set: 1,
    };
    if (isFriend && !fields.activities) throw new V.Invalid('activities', 'Pick at least one thing you like doing');
    await run(`UPDATE users SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(fields), u.id);
    res.json(ownProfile(await one('SELECT * FROM users WHERE id = ?', u.id), req));
  } catch (e) {
    if (e instanceof V.Invalid) return res.status(400).json({ error: e.message, field: e.field });
    throw e;
  }
}));

// A new photo has to be checked against the selfie again.
app.post('/api/me/photo', limit('photo', 10, 60), auth, wrap(async (req, res) => {
  let img;
  try { img = V.image(req.body?.photo, 'photo'); } catch (e) { return res.status(400).json({ error: e.message }); }
  const file = saveImage(img, uploadDir, 'p');
  if (req.user.photo) fs.rmSync(path.join(uploadDir, path.basename(req.user.photo)), { force: true });
  const recheck = req.user.status === 'approved' || req.user.status === 'rejected';
  await run(`UPDATE users SET photo = ?${recheck ? ", status = 'pending', status_note = 'New photo — checking it again'" : ''} WHERE id = ?`, file, req.user.id);
  if (recheck) notifyNewMember(await one('SELECT * FROM users WHERE id = ?', req.user.id), 'Photo changed — verify again');
  res.json(ownProfile(await one('SELECT * FROM users WHERE id = ?', req.user.id), req));
}));

// ---------------------------------------------------------------- browse
/** Only approved members (and admins) may see other members. Returns the member, or sends a 401/403 and returns false. */
async function browseGate(req, res) {
  const me = await currentUser(req);
  if (req.session.admin || isAdmin(req, me) || (me && active(me))) return me || {};
  if (!me) { res.status(401).json({ error: 'Join free and get approved to see members.', locked: 'join' }); return false; }
  const why = me.status === 'rejected' ? "Your profile wasn't approved. Update it from My profile and we'll check it again."
    : !me.email_verified ? 'Confirm your email first. Then our team checks your profile and you can browse members.'
    : me.status !== 'approved' ? "Our team is checking your profile. You can browse members as soon as you're approved."
    : 'Settle your joining fee to start browsing members.';
  res.status(403).json({ error: why, locked: 'pending' });
  return false;
}

/**
 * Locked preview of Browse for visitors and members waiting for approval.
 * Anonymous on purpose: no ids, names, photos, taglines or bios — only an initial, age, area and price.
 */
app.get('/api/teaser', wrap(async (req, res) => {
  const rows = await all(`SELECT name, gender, dob, residency, locality, home_city, rate, activities, is_demo, status, email_verified, last_seen
    FROM users WHERE status IN ('approved','pending') AND is_friend = 1 AND (residency = 'local' OR visit_to >= ?)
    ORDER BY (status = 'approved' AND email_verified = 1) DESC, is_demo ASC, last_seen DESC, id DESC LIMIT 24`, V.todayIST());
  const total = await one("SELECT COUNT(*) AS n FROM users WHERE status IN ('approved','pending') AND is_friend = 1");
  res.json({
    total: Number(total.n),
    cards: rows.map((u, i) => ({
      k: i,
      initial: String(u.name || '?').trim().charAt(0).toUpperCase(),
      gender: u.gender,
      age: V.age(u.dob),
      where: u.residency === 'visiting' ? `Visiting from ${String(u.home_city || '').split(',')[0]}` : u.locality,
      rate: u.rate,
      activity: (u.activities || '').split('|')[0] || 'Hang out',
      verified: u.status === 'approved' && Boolean(u.email_verified) && !u.is_demo,
      online: (u.is_demo && process.env.SAMPLES_ONLINE !== 'false') || Boolean(u.last_seen && Date.now() - Number(u.last_seen) < 15 * 60e3),
    })),
  });
}));

app.get('/api/friends', wrap(async (req, res) => {
  const me = await browseGate(req, res);
  if (!me) return;
  const where = ["status IN ('approved','pending')", 'is_friend = 1'];
  const p = [];
  if (me.id) { where.push('id <> ?'); p.push(me.id); }
  if (V.GENDERS[req.query.gender]) { where.push('gender = ?'); p.push(req.query.gender); }
  where.push("(residency = 'local' OR visit_to >= ?)");
  p.push(V.todayIST());
  if (V.RESIDENCY[req.query.residency]) { where.push('residency = ?'); p.push(req.query.residency); }
  if (/^\d{4}-\d\d-\d\d$/.test(req.query.on || '')) { where.push("(residency = 'local' OR (visit_from <= ? AND visit_to >= ?))"); p.push(req.query.on, req.query.on); }
  if (V.LOCALITIES.includes(req.query.locality)) { where.push('locality = ?'); p.push(req.query.locality); }
  if (V.ACTIVITIES.includes(req.query.activity)) { where.push('activities LIKE ?'); p.push(`%${req.query.activity}%`); }
  const max = Number(req.query.max);
  if (max > 0) { where.push('rate <= ?'); p.push(max); }
  const q = String(req.query.q || '').trim().slice(0, 40);
  if (q) { where.push('(name LIKE ? OR tagline LIKE ? OR bio LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const order = req.query.sort === 'price' ? 'rate ASC' : "(status = 'approved' AND email_verified = 1) DESC, is_demo ASC, last_seen DESC, id DESC";
  const rows = await all(`SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 60`, ...p);
  res.json(rows.map(publicProfile));
}));

app.get('/api/friends/:id', wrap(async (req, res) => {
  const own = req.session.userId && req.session.userId === Number(req.params.id);
  if (!own && !(await browseGate(req, res))) return;
  const u = await one("SELECT * FROM users WHERE id = ? AND status IN ('approved','pending')", Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'This friend is not available' });
  const done = await one("SELECT COUNT(*) AS n FROM hires WHERE friend_id = ? AND status = 'completed'", u.id);
  res.json({ ...publicProfile(u), is_friend: Boolean(u.is_friend), meetups: Number(done.n) });
}));

// ---------------------------------------------------------------- hires
const HIRE_SQL = `SELECT h.*, c.name AS client_name, c.photo AS client_photo, c.show_photo AS client_show, f.name AS friend_name, f.photo AS friend_photo, f.show_photo AS friend_show
  FROM hires h JOIN users c ON c.id = h.client_id JOIN users f ON f.id = h.friend_id`;

function hireView(h, me) {
  const mine = h.client_id === me.id ? 'client' : 'friend';
  return {
    id: h.id, role: mine, date: h.date, start_time: h.start_time, hours: h.hours, activity: h.activity, place: h.place,
    note: h.note, rate: h.rate, total: h.total, status: h.status, created_at: Number(h.created_at),
    other: mine === 'client'
      ? { id: h.friend_id, name: firstName(h.friend_name), photo: shownPhoto(h.friend_photo, h.friend_show) }
      : { id: h.client_id, name: firstName(h.client_name), photo: shownPhoto(h.client_photo, h.client_show) },
  };
}

app.get('/api/hires', auth, wrap(async (req, res) => {
  const rows = await all(`${HIRE_SQL} WHERE h.client_id = ? OR h.friend_id = ? ORDER BY h.date DESC, h.start_time DESC LIMIT 100`, req.user.id, req.user.id);
  res.json(rows.map((h) => hireView(h, req.user)));
}));

app.post('/api/hires', limit('hire', 20, 60), auth, wrap(async (req, res) => {
  const me = req.user;
  const b = req.body || {};
  if (!active(me)) return res.status(403).json({ error: 'Your profile needs to be verified before you can hire. Hang tight!' });
  try {
    if (b.agree !== true) throw new V.Invalid('agree', 'Please confirm this meetup is strictly platonic and in a public place');
    const f = await one("SELECT * FROM users WHERE id = ? AND status = 'approved' AND email_verified = 1 AND is_friend = 1", Number(b.friend_id) || 0);
    if (!f || !feeOk(f)) throw new V.Invalid('friend_id', 'This friend is not available');
    if (f.is_demo) throw new V.Invalid('friend_id', 'This is a sample profile, so it can\'t be hired. Real friends are being verified now!');
    if (f.id === me.id) throw new V.Invalid('friend_id', "You can't hire yourself, bestie");
    const hours = Math.round(Number(b.hours));
    if (!(hours >= 1 && hours <= 6)) throw new V.Invalid('hours', 'Book between 1 and 6 hours');
    const date = V.hireDate(b.date);
    const start = V.hireTime(b.start_time, hours);
    if (!(await slotFree(f, date, start, hours))) throw new V.Invalid('start_time', `${firstName(f.name)} isn't free for ${hours} hour${hours > 1 ? 's' : ''} from ${start} on that day. Pick another time.`);
    if (f.residency === 'visiting' && (date < f.visit_from || date > f.visit_to)) {
      throw new V.Invalid('date', `${firstName(f.name)} is in Bengaluru from ${prettyDate(f.visit_from)} to ${prettyDate(f.visit_to)}. Pick a date in that window.`);
    }
    const activity = String(b.activity || '');
    if (!V.ACTIVITIES.includes(activity)) throw new V.Invalid('activity', 'Choose an activity');
    const place = V.text(b.place, 'place', 160, { required: true, min: 5 });
    if (/\b(home|house|flat|apartment|room|hotel|lodge|pg|hostel|airbnb|oyo)\b/i.test(place)) {
      throw new V.Invalid('place', 'Meet only in public places like cafes, malls, parks or venues. Homes and hotel rooms are not allowed.');
    }
    const note = V.text(b.note, 'note', 500);
    const open = await one("SELECT COUNT(*) AS n FROM hires WHERE client_id = ? AND status = 'pending'", me.id);
    if (Number(open.n) >= 5) throw new V.Invalid('friend_id', 'You have 5 requests waiting. Wait for replies before sending more.');
    const r = await run(`INSERT INTO hires (client_id, friend_id, date, start_time, hours, activity, place, note, rate, total, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`, me.id, f.id, date, start, hours, activity, place, note, f.rate, f.rate * hours, Date.now());
    if (!f.is_demo) {
      sendLater({
        to: f.email,
        subject: `${firstName(me.name)} wants to hang out! 🎉`,
        ...layout({
          heading: `New hire request from ${firstName(me.name)}`,
          intro: `${activity} · ${prettyDate(date)} at ${start} · ${hours} hr${hours > 1 ? 's' : ''}\nWhere: ${place}\nYou earn: ₹${f.rate * hours}${note ? `\n\n“${note}”` : ''}`,
          button: 'Accept or decline',
          url: `${APP_URL}/me#hires`,
          outro: 'Strictly platonic. Meet only in public. If anything feels off, decline and report it.',
        }),
      });
    }
    sendLater({
      to: me.email,
      subject: `Request sent to ${firstName(f.name)} ⏳`,
      ...layout({
        heading: `Your request is with ${firstName(f.name)}`,
        intro: `${activity} · ${prettyDate(date)} at ${start} · ${hours} hr${hours > 1 ? 's' : ''}\nWhere: ${place}\nTotal: ₹${f.rate * hours} (pay after you meet)\n\nWe'll email you as soon as ${firstName(f.name)} accepts or declines. You can also follow it on My hangouts.`,
        button: 'See my hangouts',
        url: `${APP_URL}/me#hires`,
        outro: 'Strictly platonic, public places only. Never pay anything in advance.',
      }),
    });
    res.json({ ok: true, id: r.insertId });
  } catch (e) {
    if (e instanceof V.Invalid) return res.status(400).json({ error: e.message, field: e.field });
    throw e;
  }
}));

const prettyDate = (d) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

const TRANSITIONS = {
  accept: { who: 'friend', from: ['pending'], to: 'accepted' },
  decline: { who: 'friend', from: ['pending'], to: 'declined' },
  cancel: { who: 'any', from: ['pending', 'accepted'], to: 'cancelled' },
  complete: { who: 'client', from: ['accepted'], to: 'completed' },
};

app.post('/api/hires/:id/:action', auth, wrap(async (req, res, next) => {
  const t = TRANSITIONS[req.params.action];
  if (!t) return next(); // e.g. /messages, handled below
  const h = await one(`${HIRE_SQL} WHERE h.id = ?`, Number(req.params.id) || 0);
  const me = req.user;
  if (!h || (h.client_id !== me.id && h.friend_id !== me.id)) return res.status(404).json({ error: 'Not found' });
  const role = h.client_id === me.id ? 'client' : 'friend';
  if (t.who !== 'any' && t.who !== role) return res.status(403).json({ error: 'Not allowed' });
  if (!t.from.includes(h.status)) return res.status(409).json({ error: `This request is already ${h.status}` });
  await run('UPDATE hires SET status = ? WHERE id = ?', t.to, h.id);

  const other = await one('SELECT * FROM users WHERE id = ?', role === 'client' ? h.friend_id : h.client_id);
  if (other && !other.is_demo) {
    const words = { accepted: 'accepted your hire request 🎉', declined: "can't make it this time", cancelled: 'cancelled the meetup', completed: 'marked your meetup as done' }[t.to];
    sendLater({
      to: other.email,
      subject: `${firstName(me.name)} ${words}`,
      ...layout({
        heading: `${firstName(me.name)} ${words}`,
        intro: `${h.activity} · ${prettyDate(h.date)} at ${h.start_time} · ${h.place}`,
        button: 'Open FriendForHire',
        url: `${APP_URL}/me#hires`,
        outro: t.to === 'accepted' ? 'Chat in the app to plan. Keep it public, keep it platonic, and never pay anything outside the agreed amount.' : '',
      }),
    });
  }
  res.json({ ok: true, status: t.to });
}));

async function hireFor(req, res) {
  const h = await one('SELECT * FROM hires WHERE id = ?', Number(req.params.id) || 0);
  if (!h || (h.client_id !== req.user.id && h.friend_id !== req.user.id)) { res.status(404).json({ error: 'Not found' }); return null; }
  return h;
}

app.get('/api/hires/:id/messages', auth, wrap(async (req, res) => {
  const h = await hireFor(req, res);
  if (!h) return;
  const rows = await all('SELECT id, sender_id, body, created_at FROM messages WHERE hire_id = ? ORDER BY id ASC LIMIT 300', h.id);
  res.json(rows.map((m) => ({ id: m.id, mine: m.sender_id === req.user.id, body: m.body, at: Number(m.created_at) })));
}));

app.post('/api/hires/:id/messages', limit('msg', 60, 10), auth, wrap(async (req, res) => {
  const h = await hireFor(req, res);
  if (!h) return;
  if (!['pending', 'accepted'].includes(h.status)) return res.status(409).json({ error: 'This chat is closed' });
  let body;
  try { body = V.text(req.body?.body, 'body', 1000, { required: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  await run('INSERT INTO messages (hire_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)', h.id, req.user.id, body, Date.now());
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- reports
app.post('/api/reports', limit('report', 10, 60), auth, wrap(async (req, res) => {
  const target = await one('SELECT id, name FROM users WHERE id = ?', Number(req.body?.target_id) || 0);
  const reason = String(req.body?.reason || '');
  if (!target || target.id === req.user.id) return res.status(400).json({ error: 'Choose who to report' });
  if (!V.REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'Choose a reason' });
  const details = String(req.body?.details || '').trim().slice(0, 1000);
  await run('INSERT INTO reports (reporter_id, target_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)', req.user.id, target.id, reason, details, Date.now());
  notifyAdmins('🚩 New report', `${req.user.name} reported ${target.name}: ${reason}`);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- admin
app.get('/api/admin/stats', adminOnly, wrap(async (req, res) => {
  const rows = await all('SELECT status, COUNT(*) AS n FROM users WHERE is_demo = 0 GROUP BY status');
  const hires = await all('SELECT status, COUNT(*) AS n FROM hires GROUP BY status');
  const reports = await one("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'");
  res.json({
    users: Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])),
    hires: Object.fromEntries(hires.map((r) => [r.status, Number(r.n)])),
    open_reports: Number(reports.n),
    samples: Number((await one('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1')).n),
    mail: mailStatus,
    notify: NOTIFY_EMAILS,
  });
}));

app.get('/api/admin/users', adminOnly, wrap(async (req, res) => {
  const samples = req.query.status === 'samples';
  const everyone = req.query.status === 'all';
  const status = ['pending', 'approved', 'rejected', 'banned'].includes(req.query.status) ? req.query.status : 'pending';
  const q = String(req.query.q || '').trim().slice(0, 60);
  const p = samples || everyone ? [] : [status];
  let where = samples ? 'is_demo = 1' : everyone ? '1 = 1' : 'status = ? AND is_demo = 0';
  if (q) { where += ' AND (name LIKE ? OR email LIKE ? OR phone LIKE ?)'; p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = await all(`SELECT * FROM users WHERE ${where} ORDER BY ${samples ? 'id ASC' : `created_at ${status === 'pending' ? 'ASC' : 'DESC'}`} LIMIT 100`, ...p);
  res.json(rows.map((u) => ({
    ...publicProfile(u), name: u.name, photo: photoUrl(u.photo), show_photo: Boolean(Number(u.show_photo ?? 0)), email: u.email, phone: u.phone, dob: V.ddmmyyyy(u.dob), linkedin: u.linkedin, instagram: u.instagram,
    selfie_challenge: u.selfie_challenge, email_verified: Boolean(u.email_verified), status: u.status, status_note: u.status_note,
    fee_status: u.fee_status, is_friend: Boolean(u.is_friend), created_at: Number(u.created_at), demo: Boolean(u.is_demo), browse: browseStatus(u),
  })));
}));

// The selfie is private: only admins can see it, never cached by browsers or proxies.
app.get('/admin/selfie/:id', adminOnly, wrap(async (req, res) => {
  const u = await one('SELECT selfie FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u?.selfie) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(privateDir, path.basename(u.selfie)));
}));

app.post('/api/admin/users/:id/:action', adminOnly, wrap(async (req, res, next) => {
  if (req.params.action === 'login-as' || req.params.action === 'message') return next(); // handled below
  const u = await one('SELECT * FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const err = await adminAction(u, req.params.action, String(req.body?.note || '').trim().slice(0, 300));
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

/** Removes a member completely, without emailing them: photos, selfie, hangouts, chats, reports, logins. */
async function deleteMember(u) {
  // The account row goes first, so the email, phone and socials are free again even if
  // a later clean-up step fails. Every other step is tried on its own.
  await run('DELETE FROM users WHERE id = ?', u.id);
  const steps = [
    async () => { for (const h of await all('SELECT id FROM hires WHERE client_id = ? OR friend_id = ?', u.id, u.id)) await run('DELETE FROM messages WHERE hire_id = ?', h.id); },
    () => run('DELETE FROM messages WHERE sender_id = ?', u.id),
    () => run('DELETE FROM hires WHERE client_id = ? OR friend_id = ?', u.id, u.id),
    () => run('DELETE FROM reports WHERE reporter_id = ? OR target_id = ?', u.id, u.id),
    () => run('DELETE FROM availability WHERE user_id = ?', u.id),
    () => run('DELETE FROM dms WHERE from_id = ? OR to_id = ?', u.id, u.id),
    () => run('DELETE FROM tokens WHERE user_id = ?', u.id),
    () => run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id},%`),
    () => run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id}}%`),
    async () => { if (u.photo && !u.photo.startsWith('https://')) fs.rmSync(path.join(uploadDir, path.basename(u.photo)), { force: true }); },
    async () => { if (u.selfie) fs.rmSync(path.join(privateDir, path.basename(u.selfie)), { force: true }); },
  ];
  for (const step of steps) {
    try { await step(); } catch (e) { console.error(`delete member ${u.id}: clean-up step failed:`, e.message); }
  }
}

/** Approve, reject, ban, delete… Returns an error message, or '' when done. */
async function adminAction(u, a, note) {
  if (a === 'approve') {
    await run("UPDATE users SET status = 'approved', status_note = '' WHERE id = ?", u.id);
    sendLater({ to: u.email, subject: "You're verified! Welcome to FriendForHire", ...layout({
      heading: `You're in, ${firstName(u.name)}! ✅`,
      intro: `Your selfie matched your profile and you now have the verified badge.${u.is_friend ? ' Your profile is live, so people can hire you as a friend.' : ''}${feeOk(u) ? '' : `\n\nOne last step: your joining fee of ₹${FEE} is due before you can hire or be hired.`}`,
      button: 'Open my profile', url: `${APP_URL}/me`,
      outro: 'Remember: strictly platonic, public places only, and report anything that feels off.',
    }) });
  } else if (a === 'reject') {
    if (!note) return 'Write the reason, so they know what to fix';
    await run("UPDATE users SET status = 'rejected', status_note = ? WHERE id = ?", note, u.id);
    sendLater({ to: u.email, subject: 'We could not verify your FriendForHire profile', ...layout({
      heading: 'We need a little more from you', intro: `We couldn't verify your profile yet.\n\nReason: ${note}`,
      button: 'Fix my profile', url: `${APP_URL}/me`, outro: 'Reply to this email if you think we got it wrong.',
    }) });
  } else if (a === 'ban') {
    await run("UPDATE users SET status = 'banned', status_note = ? WHERE id = ?", note || 'Broke the community rules', u.id);
    await run("UPDATE hires SET status = 'cancelled' WHERE (client_id = ? OR friend_id = ?) AND status IN ('pending','accepted')", u.id, u.id);
    await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id},%`).catch(() => {});
    await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id}}%`).catch(() => {});
  } else if (a === 'unban') {
    await run("UPDATE users SET status = 'pending', status_note = '' WHERE id = ?", u.id);
  } else if (a === 'confirm-email') {
    await run('UPDATE users SET email_verified = 1 WHERE id = ?', u.id);
  } else if (a === 'resend-verify') {
    if (u.email_verified) return 'Their email is already confirmed';
    if (u.is_demo) return 'Sample profiles have no mailbox';
    try { await sendVerify(u, { wait: true }); } catch (e) { return `Sending failed: ${e.code || ''} ${e.response || e.message}`; }
  } else if (a === 'delete') {
    await deleteMember(u);
  } else if (a === 'show-photo' || a === 'hide-photo') {
    if (a === 'show-photo' && !u.photo) return 'This member has no photo to show';
    await run('UPDATE users SET show_photo = ?, photo_choice_set = 1 WHERE id = ?', a === 'show-photo' ? 1 : 0, u.id);
  } else if (a === 'fee-paid') {
    await run("UPDATE users SET fee_status = 'paid' WHERE id = ?", u.id);
  } else if (a === 'waive-fee') {
    await run("UPDATE users SET fee_status = 'waived' WHERE id = ?", u.id);
  } else {
    return 'Unknown action';
  }
  return '';
}

app.get('/api/admin/reports', adminOnly, wrap(async (req, res) => {
  const rows = await all(`SELECT r.*, a.name AS reporter_name, a.email AS reporter_email, t.name AS target_name, t.email AS target_email, t.status AS target_status
    FROM reports r JOIN users a ON a.id = r.reporter_id JOIN users t ON t.id = r.target_id
    WHERE r.status = 'open' ORDER BY r.id DESC LIMIT 100`);
  res.json(rows.map((r) => ({ ...r, created_at: Number(r.created_at) })));
}));

// Unique visitors and page views for the main pages (India dates).
app.get('/api/admin/views', adminOnly, wrap(async (req, res) => {
  const today = V.todayIST();
  const back = (n) => new Date(new Date(`${today}T00:00:00Z`).getTime() - n * 864e5).toISOString().slice(0, 10);
  const span = async (page, from, to = today) => {
    const r = await one('SELECT COUNT(DISTINCT visitor) AS visitors, COALESCE(SUM(views), 0) AS views FROM page_views WHERE page = ? AND day >= ? AND day <= ?', page, from, to);
    return { visitors: Number(r.visitors), views: Number(r.views) };
  };
  const first = await one('SELECT MIN(day) AS d FROM page_views');
  const out = { since: first?.d || null, pages: {} };
  for (const page of ['home', 'browse', 'join']) {
    out.pages[page] = { today: await span(page, today), yesterday: await span(page, back(1), back(1)), d7: await span(page, back(6)), d30: await span(page, back(29)), all: await span(page, '0000-00-00') };
  }
  const rows = await all('SELECT day, page, COUNT(*) AS visitors FROM page_views WHERE day >= ? GROUP BY day, page', back(13));
  out.daily = Array.from({ length: 14 }, (_, i) => {
    const day = back(13 - i);
    const get = (p) => Number(rows.find((r) => r.day === day && r.page === p)?.visitors || 0);
    return { day, home: get('home'), browse: get('browse'), join: get('join') };
  });
  res.set('Cache-Control', 'no-store').json(out);
}));

app.post('/api/admin/reports/:id/close', adminOnly, wrap(async (req, res) => {
  await run("UPDATE reports SET status = 'closed' WHERE id = ?", Number(req.params.id) || 0);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- availability & slots
// Friends set weekly hours (like bookmyhour). Until they do, every day 10 am – 8 pm is open.
const DEFAULT_HOURS = [10, 20];
const istNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
};
const weekdayOf = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

async function availabilityOf(userId) {
  const rows = await all('SELECT weekday, start_hour, end_hour FROM availability WHERE user_id = ? ORDER BY weekday, start_hour', userId);
  return rows.length ? rows.map((r) => ({ weekday: Number(r.weekday), start: Number(r.start_hour), end: Number(r.end_hour) }))
    : [0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, start: DEFAULT_HOURS[0], end: DEFAULT_HOURS[1], default: true }));
}

/** Free one-hour start times for a friend on a date, each with how many hours in a row are free. */
async function freeSlots(f, date) {
  if (f.residency === 'visiting' && (date < f.visit_from || date > f.visit_to)) return [];
  const now = istNow();
  if (date < now.date) return [];
  const ranges = (await availabilityOf(f.id)).filter((r) => r.weekday === weekdayOf(date));
  const busy = (await all("SELECT start_time, hours FROM hires WHERE friend_id = ? AND date = ? AND status IN ('pending','accepted')", f.id, date))
    .map((h) => { const [hh, mm] = h.start_time.split(':').map(Number); const st = hh * 60 + mm; return [st, st + Number(h.hours) * 60]; });
  const isFree = (m) => !busy.some(([a, b]) => m < b && m + 60 > a);
  const out = [];
  for (const r of ranges) {
    for (let h = Math.max(r.start, 8); h < Math.min(r.end, 22); h++) {
      const m = h * 60;
      if (date === now.date && m < now.minutes + 60) continue;
      if (!isFree(m)) continue;
      let run = 1;
      while (h + run < Math.min(r.end, 22) && isFree(m + run * 60) && run < 6) run++;
      out.push({ time: hhmm(m), max_hours: run });
    }
  }
  return out;
}

async function slotFree(f, date, start, hours) {
  const slot = (await freeSlots(f, date)).find((s) => s.time === start);
  return Boolean(slot && slot.max_hours >= hours);
}

app.get('/api/friends/:id/slots', wrap(async (req, res) => {
  if (!(await browseGate(req, res))) return;
  const f = await one("SELECT * FROM users WHERE id = ? AND status = 'approved' AND is_friend = 1", Number(req.params.id) || 0);
  if (!f) return res.status(404).json({ error: 'Not available' });
  const date = /^\d{4}-\d\d-\d\d$/.test(req.query.date || '') ? req.query.date : istNow().date;
  res.json({ date, slots: await freeSlots(f, date) });
}));

app.put('/api/me/availability', auth, wrap(async (req, res) => {
  const list = Array.isArray(req.body?.availability) ? req.body.availability : null;
  if (!list || list.length > 21) return res.status(400).json({ error: 'Invalid availability' });
  const clean = [];
  for (const r of list) {
    const w = Number(r.weekday); const st = Number(r.start); const en = Number(r.end);
    if (![0, 1, 2, 3, 4, 5, 6].includes(w) || !(st >= 8 && st < 22) || !(en > st && en <= 22)) return res.status(400).json({ error: 'Hours must be between 8 am and 10 pm' });
    clean.push([w, st, en]);
  }
  await run('DELETE FROM availability WHERE user_id = ?', req.user.id);
  for (const [w, st, en] of clean) await run('INSERT INTO availability (user_id, weekday, start_hour, end_hour) VALUES (?, ?, ?, ?)', req.user.id, w, st, en);
  if (!clean.length) await run('INSERT INTO availability (user_id, weekday, start_hour, end_hour) VALUES (?, 0, 8, 8)', req.user.id); // "not available" marker
  res.json({ availability: await availabilityOf(req.user.id) });
}));

// ---------------------------------------------------------------- direct messages
// Verified members can message each other. Every message is checked for non-platonic words,
// the recipient gets an email (at most one per conversation every 15 minutes), and the
// admins get a copy of every message by email.
// Messages from admins come from "FriendForHire Team" (user id 0), not from a person.
const TEAM = { id: 0, name: 'FriendForHire Team', photo: '/img/favicon.svg', team: true };
const unreadCount = async (uid) => Number((await one('SELECT COUNT(*) AS n FROM dms WHERE to_id = ? AND is_read = 0', uid)).n);
const lastMailed = new Map();

app.get('/api/conversations', auth, wrap(async (req, res) => {
  const me = req.user.id;
  const rows = await all(`SELECT other_id, MAX(id) AS last_id FROM (
      SELECT id, CASE WHEN from_id = ? THEN to_id ELSE from_id END AS other_id FROM dms WHERE from_id = ? OR to_id = ?
    ) t GROUP BY other_id ORDER BY last_id DESC LIMIT 100`, me, me, me);
  const out = [];
  for (const r of rows) {
    const u = Number(r.other_id) === 0 ? TEAM : await one('SELECT * FROM users WHERE id = ?', r.other_id);
    if (!u) continue;
    const last = await one('SELECT from_id, body, created_at FROM dms WHERE id = ?', r.last_id);
    const unread = await one('SELECT COUNT(*) AS n FROM dms WHERE from_id = ? AND to_id = ? AND is_read = 0', u.id, me);
    out.push({ user: u.team ? TEAM : { id: u.id, name: firstName(u.name), photo: shownPhoto(u.photo, u.show_photo) }, last: { mine: last.from_id === me, body: last.body, at: Number(last.created_at) }, unread: Number(unread.n) });
  }
  res.json(out);
}));

app.get('/api/dm/0', auth, wrap(async (req, res) => {
  const me = req.user.id;
  const rows = await all('SELECT * FROM (SELECT * FROM dms WHERE (from_id = 0 AND to_id = ?) OR (from_id = ? AND to_id = 0) ORDER BY id DESC LIMIT 300) t ORDER BY id', me, me);
  await run('UPDATE dms SET is_read = 1 WHERE from_id = 0 AND to_id = ? AND is_read = 0', me);
  res.json({ user: TEAM, can_send: true, messages: rows.map((m) => ({ id: m.id, mine: m.from_id === me, body: m.body, at: Number(m.created_at) })) });
}));

// A member writes back to the team: saved for the admin Messages tab and emailed to the admins.
app.post('/api/dm/0', limit('dm', 60, 10), auth, wrap(async (req, res) => {
  const me = req.user;
  let body;
  try { body = V.text(req.body?.body, 'body', 1000, { required: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  await run('INSERT INTO dms (from_id, to_id, body, created_at) VALUES (?, 0, ?, ?)', me.id, body, Date.now());
  for (const to of NOTIFY_EMAILS) {
    sendLater({ to, subject: `💬 ${me.name} replied to the team`, ...layout({
      heading: `${me.name} replied to the FriendForHire team`, intro: `From: ${me.name} (${me.email})\n\n“${body}”`,
      button: 'Open messages', url: `${APP_URL}/admin#messages`,
    }) });
  }
  res.json({ ok: true });
}));

app.get('/api/dm/:userId', auth, wrap(async (req, res) => {
  const me = req.user.id;
  const other = await one('SELECT * FROM users WHERE id = ?', Number(req.params.userId) || 0);
  if (!other || other.status === 'banned') return res.status(404).json({ error: 'Member not found' });
  const rows = await all('SELECT * FROM (SELECT * FROM dms WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY id DESC LIMIT 300) t ORDER BY id', me, other.id, other.id, me);
  await run('UPDATE dms SET is_read = 1 WHERE from_id = ? AND to_id = ? AND is_read = 0', other.id, me);
  res.json({
    user: { id: other.id, name: firstName(other.name), photo: shownPhoto(other.photo, other.show_photo), demo: Boolean(other.is_demo) },
    can_send: active(req.user) && !other.is_demo && other.status === 'approved',
    messages: rows.map((m) => ({ id: m.id, mine: m.from_id === me, body: m.body, at: Number(m.created_at) })),
  });
}));

app.post('/api/dm/:userId', limit('dm', 60, 10), auth, wrap(async (req, res) => {
  const me = req.user;
  const other = await one('SELECT * FROM users WHERE id = ?', Number(req.params.userId) || 0);
  if (!other || other.id === me.id || other.status === 'banned') return res.status(404).json({ error: 'Member not found' });
  if (!active(me)) return res.status(403).json({ error: 'You can send messages once your profile is verified.' });
  if (other.is_demo) return res.status(403).json({ error: "This is a sample profile, so it can't receive messages." });
  if (other.status !== 'approved') return res.status(403).json({ error: "This member can't receive messages right now." });
  let body;
  try { body = V.text(req.body?.body, 'body', 1000, { required: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  await run('INSERT INTO dms (from_id, to_id, body, created_at) VALUES (?, ?, ?, ?)', me.id, other.id, body, Date.now());

  const key = `${me.id}>${other.id}`;
  if (Date.now() - (lastMailed.get(key) || 0) > 15 * 60e3) {
    lastMailed.set(key, Date.now());
    sendLater({ to: other.email, subject: `💬 New message from ${firstName(me.name)}`, ...layout({
      heading: `${firstName(me.name)} sent you a message`, intro: `“${body.slice(0, 300)}”`,
      button: 'Reply', url: `${APP_URL}/messages?with=${me.id}`,
      outro: 'Keep it friendly and platonic. Never share money in advance. Report anything that feels off.',
    }) });
  }
  for (const to of NOTIFY_EMAILS) {
    sendLater({ to, subject: `💬 ${me.name} → ${other.name}`, ...layout({
      heading: 'New message on FriendForHire', intro: `From: ${me.name} (${me.email})\nTo: ${other.name} (${other.email})\n\n“${body}”`,
      button: 'Open all messages', url: `${APP_URL}/admin#messages`,
    }) });
  }
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- admin: messages & log in as
app.get('/api/admin/messages', adminOnly, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  const p = [];
  let where = '';
  if (q) { where = 'WHERE a.name LIKE ? OR a.email LIKE ? OR b.name LIKE ? OR b.email LIKE ? OR d.body LIKE ?'; p.push(...Array(5).fill(`%${q}%`)); }
  const dms = (await all(`SELECT d.id, d.body, d.created_at, d.is_read, d.from_id, a.name AS from_name, a.email AS from_email, d.to_id, b.name AS to_name, b.email AS to_email
    FROM dms d LEFT JOIN users a ON a.id = d.from_id LEFT JOIN users b ON b.id = d.to_id ${where} ORDER BY d.id DESC LIMIT 300`, ...p))
    // id 0 is "FriendForHire Team" (messages written by admins, or members writing back to them)
    .map((m) => ({ ...m, from_id: Number(m.from_id), to_id: Number(m.to_id),
      from_name: Number(m.from_id) === 0 ? TEAM.name : m.from_name, from_email: Number(m.from_id) === 0 ? 'sent by an admin' : m.from_email,
      to_name: Number(m.to_id) === 0 ? TEAM.name : m.to_name, to_email: Number(m.to_id) === 0 ? 'to the admins' : m.to_email }))
    .filter((m) => m.from_name != null && m.to_name != null);
  const chats = await all(`SELECT m.id, m.body, m.created_at, a.id AS from_id, a.name AS from_name, h.id AS hire_id, h.client_id, h.friend_id
    FROM messages m JOIN users a ON a.id = m.sender_id JOIN hires h ON h.id = m.hire_id ORDER BY m.id DESC LIMIT 100`);
  res.json({ dms: dms.map((m) => ({ ...m, created_at: Number(m.created_at) })), hire_chats: chats.map((m) => ({ ...m, created_at: Number(m.created_at) })) });
}));

// Admin writes to a member as "FriendForHire Team". The email only says a message is waiting;
// the text itself stays on the site, so the member logs in to read it.
app.post('/api/admin/users/:id/message', adminOnly, wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'Member not found' });
  if (u.is_demo) return res.status(400).json({ error: 'Sample profiles have no inbox' });
  let body;
  try { body = V.text(req.body?.body, 'body', 1000, { required: true }); } catch (e) { return res.status(400).json({ error: e.message }); }
  await run('INSERT INTO dms (from_id, to_id, body, created_at) VALUES (0, ?, ?, ?)', u.id, body, Date.now());
  try {
    await sendMail({ to: u.email, subject: 'You have a new message on FriendForHire 📬', ...layout({
      heading: `Hi ${firstName(u.name)}, you have a new message`,
      intro: 'The FriendForHire team has sent you a message. It is waiting in your inbox on FriendForHire. Log in to read it and reply.',
      button: 'Log in to read it', url: `${APP_URL}/messages?with=0`,
      outro: 'For your privacy we never put the message itself in emails.',
    }) });
  } catch (e) {
    return res.json({ ok: true, emailed: false, warning: `Message saved in their inbox, but the email failed: ${e.code || ''} ${e.response || e.message}` });
  }
  res.json({ ok: true, emailed: true });
}));

app.post('/api/admin/users/:id/login-as', adminOnly, wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'Member not found' });
  req.session.impersonator = { admin: req.session.admin === true, userId: req.session.admin ? null : req.user?.id ?? null };
  req.session.admin = false;
  req.session.userId = u.id;
  res.json({ ok: true, next: '/me' });
}));

app.post('/api/admin/back', wrap(async (req, res) => {
  const imp = req.session.impersonator;
  if (!imp) return res.status(400).json({ error: 'Not viewing as a member' });
  delete req.session.impersonator;
  req.session.admin = imp.admin;
  req.session.userId = imp.userId;
  res.json({ ok: true, next: '/admin' });
}));

// ---------------------------------------------------------------- review from email
// The "new member" email carries a signed link, valid 14 days, that opens a review page for
// that one member without logging in. Opening it changes nothing (mail scanners open links);
// only pressing Approve / Reject on the page does.
const REVIEW_SECRET = sessionSecret();
const reviewSig = (id, exp) => crypto.createHmac('sha256', REVIEW_SECRET).update(`review:${id}:${exp}`).digest('hex').slice(0, 40);
function reviewUrl(id) {
  const exp = Date.now() + 14 * 864e5;
  return `${APP_URL}/review/${id}?exp=${exp}&sig=${reviewSig(id, exp)}`;
}
function reviewOk(req) {
  const id = Number(req.params.id) || 0;
  const exp = Number(req.query.exp || req.body?.exp) || 0;
  const sig = String(req.query.sig || req.body?.sig || '');
  const want = reviewSig(id, exp);
  return exp > Date.now() && sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)) ? id : 0;
}

function notifyNewMember(u, subject) {
  if (!NOTIFY_EMAILS.length) return;
  const attachments = [];
  if (u.photo && !u.photo.startsWith('https://')) attachments.push({ filename: 'profile-photo.jpg', path: path.join(uploadDir, path.basename(u.photo)), cid: 'photo@ffh' });
  if (u.selfie) attachments.push({ filename: 'live-selfie.jpg', path: path.join(privateDir, path.basename(u.selfie)), cid: 'selfie@ffh' });
  const cell = (cid, label) => `<td width="50%" style="padding:4px;vertical-align:top"><div style="font-size:12px;color:#9a9aad;margin-bottom:4px">${label}</div><img src="cid:${cid}" width="240" style="width:100%;max-width:240px;border-radius:14px;border:2px solid #ff2d95;display:block"></td>`;
  const row = (k, v) => v ? `<tr><td style="color:#9a9aad;padding:3px 10px 3px 0;font-size:14px;white-space:nowrap">${k}</td><td style="font-size:14px;color:#fff">${v}</td></tr>` : '';
  const where = u.residency === 'visiting' ? `Visiting from ${esc(u.home_city)} · ${esc(u.visit_from)} to ${esc(u.visit_to)}` : `Lives in Bengaluru (${esc(u.locality)}) · from ${esc(u.home_city)}`;
  const extra = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr>${cell('photo@ffh', 'Profile photo')}${cell('selfie@ffh', `Live selfie — asked to: ${esc(u.selfie_challenge)}`)}</tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px">
${row('Name', esc(u.name))}${row('Gender, age', `${esc(V.GENDERS[u.gender])}, ${V.age(u.dob)} (DOB ${esc(V.ddmmyyyy(u.dob))})`)}${row('Email', `${esc(u.email)} ${u.email_verified ? '✅ confirmed' : '⏳ not confirmed yet'}`)}
${row('Mobile', esc(u.phone))}${row('Where', where)}
${row('LinkedIn', u.linkedin ? `<a href="${esc(u.linkedin)}" style="color:#ff7ac0">${esc(u.linkedin)}</a>` : '')}
${row('Instagram', u.instagram ? `<a href="https://www.instagram.com/${esc(u.instagram)}/" style="color:#ff7ac0">@${esc(u.instagram)}</a>` : '')}
${row('Wants to', u.is_friend ? `be hired at ₹${u.rate}/hr · ${esc(String(u.activities || '').split('|').join(', '))}` : 'only hire friends')}
${row('Tagline', esc(u.tagline))}</table>`;
  for (const to of NOTIFY_EMAILS) {
    sendLater({
      to,
      subject: `${subject}: ${u.name}`,
      attachments,
      ...layout({
        heading: `${subject} 🕵️`,
        intro: 'Check that the live selfie (with the requested pose) is the same person as the profile photo (and their LinkedIn / Instagram, if they added one). Then approve or reject with one click.',
        extra,
        button: 'Review & approve',
        url: reviewUrl(u.id),
        outro: 'The review link works for 14 days and only for this member. Opening it changes nothing until you press a button.',
      }),
    });
  }
}

function reviewPage(res, body, status = 200) {
  res.status(status).set('Cache-Control', 'private, no-store').set('X-Robots-Tag', 'noindex').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Review member · FriendForHire</title>
<script src="/js/https.js"></script><link rel="stylesheet" href="/css/style.css"></head><body><main class="wrap" style="max-width:860px;padding:30px 0">
<a class="logo" href="/"><img class="logo-mark" src="/img/favicon.svg" alt=""> friend<span>for</span>hire<small>.in</small></a>${body}</main></body></html>`);
}

app.get('/review/:id/selfie', wrap(async (req, res) => {
  const id = reviewOk(req);
  if (!id) return res.status(403).end();
  const u = await one('SELECT selfie FROM users WHERE id = ?', id);
  if (!u?.selfie) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(privateDir, path.basename(u.selfie)));
}));

app.get('/review/:id', wrap(async (req, res) => {
  const id = reviewOk(req);
  if (!id) return reviewPage(res, '<h1 style="margin-top:30px">This review link has expired</h1><p class="muted">Open <a href="/admin">the admin page</a> instead.</p>', 403);
  const u = await one('SELECT * FROM users WHERE id = ?', id);
  if (!u) return reviewPage(res, '<h1 style="margin-top:30px">Member not found</h1>', 404);
  const p = publicProfile(u);
  const q = `exp=${encodeURIComponent(req.query.exp)}&sig=${encodeURIComponent(req.query.sig)}`;
  const hidden = `<input type="hidden" name="exp" value="${esc(req.query.exp)}"><input type="hidden" name="sig" value="${esc(req.query.sig)}">`;
  const done = req.query.done ? `<div class="card" style="border-color:var(--ok);margin:16px 0">✅ ${esc(req.query.done)}</div>` : '';
  reviewPage(res, `${done}
  <h1 style="margin:24px 0 6px">${esc(u.name)} <span class="status-pill ${esc(u.status)}">${esc(u.status)}</span></h1>
  <p class="muted">${esc(V.GENDERS[u.gender])}, ${V.age(u.dob)} (DOB ${esc(V.ddmmyyyy(u.dob))}) · ${esc(u.email)} ${u.email_verified ? '✅' : '(email not confirmed yet)'} · 📱 ${esc(u.phone)}<br>${u.residency === 'visiting' ? `✈️ Visiting from ${esc(u.home_city)}, ${esc(u.visit_from)} → ${esc(u.visit_to)}` : `🏠 Bengaluru local · ${esc(u.locality)} · from ${esc(u.home_city)}`}</p>
  <div class="row" style="margin:18px 0">
    <div><div class="small muted">Profile photo</div><div class="ph" style="border-radius:18px;border:2px solid var(--pink)">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}</div></div>
    <div><div class="small muted">Live selfie — asked to: <b>${esc(u.selfie_challenge)}</b></div><div class="ph" style="border-radius:18px;border:2px solid var(--pink)"><img src="/review/${u.id}/selfie?${q}" alt=""></div></div>
  </div>
  <p>${u.linkedin ? `<a class="btn small dark" href="${esc(u.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>` : ''} ${u.instagram ? `<a class="btn small dark" href="https://www.instagram.com/${esc(u.instagram)}/" target="_blank" rel="noopener noreferrer">@${esc(u.instagram)} ↗</a>` : ''}</p>
  <div class="card" style="margin:14px 0"><b>${esc(u.tagline)}</b><p class="muted" style="white-space:pre-line">${esc(u.bio)}</p>
    <div class="small">${u.is_friend ? `Wants to be hired at ₹${u.rate}/hr · ${esc(p.activities.join(', '))}` : 'Only hiring friends'}</div></div>
  <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;margin-top:20px">
    <form method="post" action="/review/${u.id}">${hidden}<input type="hidden" name="action" value="approve"><button class="btn ok" ${u.status === 'approved' ? 'disabled' : ''}>✓ Approve ${esc(firstName(u.name))}</button></form>
    <form method="post" action="/review/${u.id}" style="flex:1;min-width:260px;display:flex;gap:8px">${hidden}<input type="hidden" name="action" value="reject">
      <input name="note" required maxlength="300" placeholder="Reason to reject (emailed to them)"><button class="btn danger">Reject</button></form>
  </div>
  <form method="post" action="/review/${u.id}" class="card" style="margin-top:24px;border-color:#5a1f28">${hidden}<input type="hidden" name="action" value="delete">
    <b>Delete this member</b> <span class="small muted">— removes the account, photos, selfie, hangouts and chats. No email is sent. Can't be undone.</span>
    <label class="check" style="margin:10px 0"><input type="checkbox" name="confirm" value="yes" required> Yes, delete ${esc(u.name)} permanently</label>
    <button class="btn small danger">Delete permanently</button></form>
  <p class="small muted" style="margin-top:24px">More options (ban, fees, reports) are on <a href="/admin">the admin page</a>.</p>`);
}));

app.post('/review/:id', limit('review', 60, 10), wrap(async (req, res) => {
  const id = reviewOk(req);
  if (!id) return reviewPage(res, '<h1 style="margin-top:30px">This review link has expired</h1>', 403);
  const u = await one('SELECT * FROM users WHERE id = ?', id);
  const action = ['approve', 'reject', 'delete'].includes(req.body?.action) ? req.body.action : '';
  if (!u || !action) return reviewPage(res, '<h1 style="margin-top:30px">Nothing to do</h1>', 400);
  if (action === 'delete') {
    if (req.body?.confirm !== 'yes') return reviewPage(res, '<h1 style="margin-top:30px">Tick the box to confirm the delete</h1><p><a href="javascript:history.back()">Go back</a></p>', 400);
    await deleteMember(u);
    return reviewPage(res, `<div class="card" style="margin-top:30px;border-color:var(--ok)">🗑️ ${esc(u.name)} was deleted. No email was sent.</div><p style="margin-top:16px"><a href="/admin">Open the admin page</a></p>`);
  }
  if (u.status === 'banned') return reviewPage(res, '<h1 style="margin-top:30px">This member is banned</h1><p>Use the admin page.</p>', 409);
  const err = await adminAction(u, action, String(req.body?.note || '').trim().slice(0, 300));
  if (err) return reviewPage(res, `<h1 style="margin-top:30px">${esc(err)}</h1><p><a href="javascript:history.back()">Go back</a></p>`, 400);
  const msg = action === 'approve' ? `${firstName(u.name)} is approved and has been emailed.` : `${firstName(u.name)} was rejected and told why.`;
  res.redirect(303, `/review/${id}?exp=${encodeURIComponent(req.body.exp)}&sig=${encodeURIComponent(req.body.sig)}&done=${encodeURIComponent(msg)}`);
}));

app.post('/api/admin/free-email', adminOnly, wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!email.includes('@')) return res.status(400).json({ error: 'Enter an email address' });
  const u = await one('SELECT * FROM users WHERE LOWER(email) = ?', email);
  if (!u) return res.json({ ok: true, found: false });
  await deleteMember(u);
  const still = await one('SELECT id FROM users WHERE LOWER(email) = ?', email);
  if (still) return res.status(500).json({ error: 'The account could not be deleted. Check the server log.' });
  res.json({ ok: true, found: true, name: u.name });
}));

app.post('/api/admin/samples/add', adminOnly, wrap(async (req, res) => res.json({ ok: true, added: await addSamples() })));
app.post('/api/admin/samples/remove', adminOnly, wrap(async (req, res) => res.json({ ok: true, removed: await removeSamples() })));

// Sends a test email right now and reports the exact error, to sort out mail settings.
app.post('/api/admin/test-email', adminOnly, wrap(async (req, res) => {
  const to = String(req.body?.to || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(to)) return res.status(400).json({ error: 'Enter an email address' });
  if (!smtpEnabled) return res.status(400).json({ error: 'This server has no way to send email: SMTP_HOST is not set and sendmail was not found. Add SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS, then restart.' });
  try {
    await sendMail({ to, subject: 'Test email from FriendForHire ✅', ...layout({ heading: 'Email works! 🎉', intro: 'This is a test email from FriendForHire. If you can read this, emails to members are working.', button: 'Open admin', url: `${APP_URL}/admin` }) });
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: `Sending failed: ${e.code || ''} ${e.response || e.message}` });
  }
}));

// ---------------------------------------------------------------- dev mailbox
if (!smtpEnabled && !PROD) {
  app.get('/dev/outbox', (req, res) => {
    const mails = readOutbox();
    res.set('Content-Security-Policy', "default-src 'self'; style-src 'unsafe-inline'; img-src * data:; frame-src 'self'");
    res.send(`<!doctype html><meta charset="utf-8"><title>Dev outbox</title><body style="font-family:sans-serif;background:#111;color:#eee;padding:20px">
      <h1>Dev outbox <small style="color:#888">(emails that would be sent from hello@friendforhire.in)</small></h1>
      ${mails.map((m, i) => `<details ${i ? '' : 'open'} style="margin:10px 0;background:#1b1b24;padding:10px;border-radius:10px"><summary><b>${esc(m.subject)}</b> → ${esc(m.to)} <small>${esc(m.at)}</small></summary>
      <iframe sandbox srcdoc="${esc(m.html)}" style="width:100%;height:520px;border:0;margin-top:10px"></iframe></details>`).join('') || '<p>No emails yet.</p>'}`);
  });
}

// ---------------------------------------------------------------- pages
app.get('/friend/:id', (req, res) => res.sendFile(path.join(PUBLIC, 'friend.html')));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC, '404.html')));

app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That upload is too large' });
  const st = Number(err.status || err.statusCode);
  if (st >= 400 && st < 500) return res.headersSent ? next(err) : res.status(st).json({ error: st === 404 ? 'Not found' : 'Bad request' });
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong on our side. Try again.' });
});

app.listen(PORT, () => {
  console.log(`FriendForHire running on ${APP_URL}, release ${RELEASE} (${dialect}${smtpEnabled ? ', SMTP on' : ', emails → /dev/outbox'})`);
});

// ---------------------------------------------------------------- sample profiles
// 50 sample members without photos (see samples.js). Added on start when SEED_DEMO=true and
// none exist yet, or with the buttons on the admin page. They can't log in or get emails.
async function addSamples() {
  const have = await one('SELECT COUNT(*) AS n FROM users WHERE is_demo = 1');
  if (Number(have.n) > 0) return 0;
  const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 4);
  const now = Date.now();
  let added = 0;
  for (const [i, p] of sampleProfiles().entries()) {
    try {
      await run(`INSERT INTO users (email, password_hash, name, gender, dob, phone, photo, locality, residency, home_city, visit_from, visit_to,
        tagline, bio, languages, activities, rate, is_friend, email_verified, status, fee_status, is_demo, last_seen, created_at)
        VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'approved', 'waived', 1, ?, ?)`,
      `sample+${i + 1}@friendforhire.in`, hash, p.name, p.gender, p.dob, `9000000${String(i + 1).padStart(3, '0')}`, p.locality, p.residency,
      p.home_city, p.visit_from, p.visit_to, p.tagline, p.bio, p.languages, p.activities, p.rate,
      p.online ? now - i * 30e3 : now - (2 + i) * 3600e3, now - i * 864e5);
      await run('UPDATE users SET occupation = ?, unique_fact = ?, achievements = ?, dreams = ?, fav_spot = ?, ask_me = ? WHERE email = ?',
        p.occupation, p.unique_fact, p.achievements, p.dreams, p.fav_spot, p.ask_me, `sample+${i + 1}@friendforhire.in`);
      added++;
    } catch (e) { if (!isDuplicate(e)) throw e; }
  }
  return added;
}

async function removeSamples() {
  const rows = await all('SELECT * FROM users WHERE is_demo = 1');
  for (const u of rows) await deleteMember(u);
  return rows.length;
}

/** Gives older sample profiles a story, so their pages aren't empty. */
async function fillSampleStories() {
  const rows = await all("SELECT id, email FROM users WHERE is_demo = 1 AND unique_fact = ''");
  if (!rows.length) return;
  const list = sampleProfiles();
  for (const u of rows) {
    const n = Number((/^sample\+(\d+)@/.exec(u.email) || [])[1]);
    const p = list[(n || u.id) % list.length];
    await run('UPDATE users SET occupation = ?, unique_fact = ?, achievements = ?, dreams = ?, fav_spot = ?, ask_me = ? WHERE id = ?',
      p.occupation, p.unique_fact, p.achievements, p.dreams, p.fav_spot, p.ask_me, u.id);
  }
}

async function seedDemo() {
  await fillSampleStories().catch((e) => console.error('sample stories:', e.message));
  if (process.env.SEED_DEMO !== 'true') return;
  const n = await addSamples();
  if (n) console.log(`Added ${n} sample profiles (SEED_DEMO=true)`);
}
