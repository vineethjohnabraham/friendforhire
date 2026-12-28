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
  down.use((req, res) => res.status(503).send('<!doctype html><meta charset="utf-8"><title>FriendForHire</title><body style="background:#07070b;color:#fff;font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h1 style="color:#ff2d95">We\'ll be right back 💖</h1><p>FriendForHire is getting ready. Please try again in a few minutes.</p></div>'));
  down.listen(Number(process.env.PORT) || 3000);
  await new Promise(() => {}); // keep the maintenance page running; fix .env and restart
}
setImmediate(() => seedDemo().catch((e) => console.error(e)));

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https://randomuser.me; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  if (PROD) res.set('Strict-Transport-Security', 'max-age=31536000');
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
app.use(express.static(PUBLIC, { extensions: ['html'], maxAge: PROD ? '1h' : 0 }));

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

const isAdmin = (req, u) => req.session.admin === true || Boolean(u && u.email_verified && ADMIN_EMAILS.includes(u.email));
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

async function sendVerify(u) {
  const t = await makeToken(u.id, 'verify', 48);
  sendLater({
    to: u.email,
    subject: 'Confirm your email for FriendForHire 💖',
    ...layout({
      heading: `Hey ${firstName(u.name)}, you're almost in!`,
      intro: 'Tap below to confirm your email. After that our team checks your selfie against your profile photo and socials, usually within 24 hours.',
      button: 'Confirm my email',
      url: `${APP_URL}/auth/verify?t=${t}`,
      outro: "Didn't sign up? Ignore this email and nothing happens.",
    }),
  });
}

function notifyAdmins(subject, intro, url = `${APP_URL}/admin`) {
  for (const to of NOTIFY_EMAILS) sendLater({ to, subject, ...layout({ heading: subject, intro, button: 'Open admin', url }) });
}

/** What other members may see about someone. Never the email, phone, date of birth or social links. */
function publicProfile(u) {
  return {
    id: u.id,
    name: u.name,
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
    activities: u.activities ? u.activities.split('|') : [],
    rate: u.rate,
    photo: photoUrl(u.photo),
    verified: { selfie: u.status === 'approved', email: Boolean(u.email_verified), linkedin: Boolean(u.linkedin), instagram: Boolean(u.instagram) },
    online: u.last_seen && Date.now() - Number(u.last_seen) < 15 * 60e3,
    member_since: Number(u.created_at),
    demo: Boolean(u.is_demo),
  };
}

function ownProfile(u, req) {
  return {
    ...publicProfile(u),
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
    offer: { active: offerActive(), ends: OFFER_ENDS, fee: FEE },
    activities: V.ACTIVITIES,
    localities: V.LOCALITIES,
    genders: V.GENDERS,
    residency: V.RESIDENCY,
    reportReasons: V.REPORT_REASONS,
    me: u ? { id: u.id, first_name: firstName(u.name), photo: photoUrl(u.photo), status: u.status, admin: isAdmin(req, u) }
      : req.session.admin ? { id: 0, first_name: 'Admin', photo: '', status: 'approved', admin: true } : null,
  });
}));

app.get('/api/stats', wrap(async (req, res) => {
  const r = await one("SELECT COUNT(*) AS n FROM users WHERE status = 'approved' AND is_friend = 1");
  res.json({ friends: Number(r.n) });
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
    if (!linkedin && !instagram) throw new V.Invalid('linkedin', 'Add your LinkedIn or Instagram so we can check you are real');
    const place = placeFields(b);
    const isFriend = b.is_friend !== false;
    const tagline = V.text(b.tagline, 'tagline', 120);
    const bio = V.text(b.bio, 'bio', 1200, { required: isFriend, min: 40 });
    const acts = V.activities(b.activities);
    if (isFriend && !acts.length) throw new V.Invalid('activities', 'Pick at least one thing you like doing');
    const rate = V.rate(b.rate, isFriend);
    const languages = V.text(b.languages, 'languages', 200);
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
  req.session.userId = id;
  res.redirect('/me?verified=1');
}));

app.post('/api/resend-verify', limit('resend', 3, 60), auth, wrap(async (req, res) => {
  if (!req.user.email_verified) await sendVerify(req.user);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- log in
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-x1!', 10);

app.post('/api/login', limit('login', 10, 15), wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const regen = () => new Promise((ok, fail) => req.session.regenerate((e) => (e ? fail(e) : ok())));

  const sid = (process.env.SUPERADMIN_ID || '').toLowerCase();
  const spw = process.env.SUPERADMIN_PASSWORD || '';
  if (sid && spw && email === sid) {
    const a = crypto.createHash('sha256').update(password).digest();
    const b = crypto.createHash('sha256').update(spw).digest();
    if (!crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: 'Wrong email or password' });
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
app.get('/api/me', auth, (req, res) => res.json(ownProfile(req.user, req)));

app.put('/api/me', auth, wrap(async (req, res) => {
  const b = req.body || {};
  const u = req.user;
  try {
    const isFriend = b.is_friend !== false;
    const fields = {
      tagline: V.text(b.tagline, 'tagline', 120),
      bio: V.text(b.bio, 'bio', 1200, { required: isFriend, min: 40 }),
      languages: V.text(b.languages, 'languages', 200),
      ...placeFields(b),
      activities: V.activities(b.activities).join('|'),
      rate: V.rate(b.rate, isFriend),
      is_friend: isFriend ? 1 : 0,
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
app.get('/api/friends', wrap(async (req, res) => {
  const me = await currentUser(req);
  const where = ["status = 'approved'", 'email_verified = 1', 'is_friend = 1', "fee_status IN ('waived','paid')"];
  const p = [];
  if (me) { where.push('id <> ?'); p.push(me.id); }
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
  const order = req.query.sort === 'price' ? 'rate ASC' : 'is_demo ASC, last_seen DESC, id DESC';
  const rows = await all(`SELECT * FROM users WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 60`, ...p);
  res.json(rows.map(publicProfile));
}));

app.get('/api/friends/:id', wrap(async (req, res) => {
  const u = await one("SELECT * FROM users WHERE id = ? AND status = 'approved' AND email_verified = 1", Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'This friend is not available' });
  const done = await one("SELECT COUNT(*) AS n FROM hires WHERE friend_id = ? AND status = 'completed'", u.id);
  res.json({ ...publicProfile(u), is_friend: Boolean(u.is_friend), meetups: Number(done.n) });
}));

// ---------------------------------------------------------------- hires
const HIRE_SQL = `SELECT h.*, c.name AS client_name, c.photo AS client_photo, f.name AS friend_name, f.photo AS friend_photo
  FROM hires h JOIN users c ON c.id = h.client_id JOIN users f ON f.id = h.friend_id`;

function hireView(h, me) {
  const mine = h.client_id === me.id ? 'client' : 'friend';
  return {
    id: h.id, role: mine, date: h.date, start_time: h.start_time, hours: h.hours, activity: h.activity, place: h.place,
    note: h.note, rate: h.rate, total: h.total, status: h.status, created_at: Number(h.created_at),
    other: mine === 'client'
      ? { id: h.friend_id, name: firstName(h.friend_name), photo: photoUrl(h.friend_photo) }
      : { id: h.client_id, name: firstName(h.client_name), photo: photoUrl(h.client_photo) },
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
    if (f.id === me.id) throw new V.Invalid('friend_id', "You can't hire yourself, bestie");
    const hours = Math.round(Number(b.hours));
    if (!(hours >= 1 && hours <= 6)) throw new V.Invalid('hours', 'Book between 1 and 6 hours');
    const date = V.hireDate(b.date);
    const start = V.hireTime(b.start_time, hours);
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
    const words = { accepted: 'accepted your hire request 🎉', declined: "can't make it this time", cancelled: 'cancelled the meetup', completed: 'marked your meetup as done 💖' }[t.to];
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
    mail: mailStatus,
    notify: NOTIFY_EMAILS,
  });
}));

app.get('/api/admin/users', adminOnly, wrap(async (req, res) => {
  const status = ['pending', 'approved', 'rejected', 'banned'].includes(req.query.status) ? req.query.status : 'pending';
  const q = String(req.query.q || '').trim().slice(0, 60);
  const p = [status];
  let where = 'status = ? AND is_demo = 0';
  if (q) { where += ' AND (name LIKE ? OR email LIKE ? OR phone LIKE ?)'; p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const rows = await all(`SELECT * FROM users WHERE ${where} ORDER BY created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 100`, ...p);
  res.json(rows.map((u) => ({
    ...publicProfile(u), email: u.email, phone: u.phone, dob: u.dob, linkedin: u.linkedin, instagram: u.instagram,
    selfie_challenge: u.selfie_challenge, email_verified: Boolean(u.email_verified), status: u.status, status_note: u.status_note,
    fee_status: u.fee_status, is_friend: Boolean(u.is_friend), created_at: Number(u.created_at),
  })));
}));

// The selfie is private: only admins can see it, never cached by browsers or proxies.
app.get('/admin/selfie/:id', adminOnly, wrap(async (req, res) => {
  const u = await one('SELECT selfie FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u?.selfie) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(privateDir, path.basename(u.selfie)));
}));

app.post('/api/admin/users/:id/:action', adminOnly, wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = ?', Number(req.params.id) || 0);
  if (!u) return res.status(404).json({ error: 'Not found' });
  const err = await adminAction(u, req.params.action, String(req.body?.note || '').trim().slice(0, 300));
  if (err) return res.status(400).json({ error: err });
  res.json({ ok: true });
}));

/** Removes a member completely, without emailing them: photos, selfie, hangouts, chats, reports, logins. */
async function deleteMember(u) {
  if (u.photo && !u.photo.startsWith('https://')) fs.rmSync(path.join(uploadDir, path.basename(u.photo)), { force: true });
  if (u.selfie) fs.rmSync(path.join(privateDir, path.basename(u.selfie)), { force: true });
  const hires = await all('SELECT id FROM hires WHERE client_id = ? OR friend_id = ?', u.id, u.id);
  for (const h of hires) await run('DELETE FROM messages WHERE hire_id = ?', h.id);
  await run('DELETE FROM hires WHERE client_id = ? OR friend_id = ?', u.id, u.id);
  await run('DELETE FROM reports WHERE reporter_id = ? OR target_id = ?', u.id, u.id);
  await run('DELETE FROM tokens WHERE user_id = ?', u.id);
  await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id},%`).catch(() => {});
  await run('DELETE FROM sessions WHERE sess LIKE ?', `%"userId":${u.id}}%`).catch(() => {});
  await run('DELETE FROM users WHERE id = ?', u.id);
}

/** Approve, reject, ban, delete… Returns an error message, or '' when done. */
async function adminAction(u, a, note) {
  if (a === 'approve') {
    await run("UPDATE users SET status = 'approved', status_note = '' WHERE id = ?", u.id);
    sendLater({ to: u.email, subject: "You're verified! Welcome to FriendForHire 💖", ...layout({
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
  } else if (a === 'delete') {
    await deleteMember(u);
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

app.post('/api/admin/reports/:id/close', adminOnly, wrap(async (req, res) => {
  await run("UPDATE reports SET status = 'closed' WHERE id = ?", Number(req.params.id) || 0);
  res.json({ ok: true });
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
${row('Name', esc(u.name))}${row('Gender, age', `${esc(V.GENDERS[u.gender])}, ${V.age(u.dob)} (DOB ${esc(u.dob)})`)}${row('Email', `${esc(u.email)} ${u.email_verified ? '✅ confirmed' : '⏳ not confirmed yet'}`)}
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
        intro: 'Check that the live selfie (with the requested pose) is the same person as the profile photo and their LinkedIn / Instagram. Then approve or reject with one click.',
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
<link rel="stylesheet" href="/css/style.css"></head><body><main class="wrap" style="max-width:860px;padding:30px 0">
<a class="logo" href="/">friend<span>for</span>hire<small>.in</small></a>${body}</main></body></html>`);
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
  <p class="muted">${esc(V.GENDERS[u.gender])}, ${V.age(u.dob)} · ${esc(u.email)} ${u.email_verified ? '✅' : '(email not confirmed yet)'} · 📱 ${esc(u.phone)}<br>${u.residency === 'visiting' ? `✈️ Visiting from ${esc(u.home_city)}, ${esc(u.visit_from)} → ${esc(u.visit_to)}` : `🏠 Bengaluru local · ${esc(u.locality)} · from ${esc(u.home_city)}`}</p>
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

// Sends a test email right now and reports the exact error, to sort out mail settings.
app.post('/api/admin/test-email', adminOnly, wrap(async (req, res) => {
  const to = String(req.body?.to || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(to)) return res.status(400).json({ error: 'Enter an email address' });
  if (!smtpEnabled) return res.status(400).json({ error: 'SMTP_HOST is not set, so no email can be sent. Add SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS, then restart.' });
  try {
    await sendMail({ to, subject: 'Test email from FriendForHire ✅', ...layout({ heading: 'Email works! 🎉', intro: `This test was sent from ${mailStatus.from} through ${mailStatus.host}.`, button: 'Open admin', url: `${APP_URL}/admin` }) });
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
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong on our side. Try again.' });
});

app.listen(PORT, () => {
  console.log(`FriendForHire running on ${APP_URL} (${dialect}${smtpEnabled ? ', SMTP on' : ', emails → /dev/outbox'})`);
});

// ---------------------------------------------------------------- sample friends
// SEED_DEMO=true fills an empty database with sample friends so the site looks alive
// while you demo it. They can't log in and get no emails. Delete them before launch.
async function seedDemo() {
  if (process.env.SEED_DEMO !== 'true') return;
  const n = await one('SELECT COUNT(*) AS n FROM users');
  if (Number(n.n) > 0) return;
  const people = [
    ['Aarav Sharma', 'boy', 'Koramangala', 'Your go-to cafe hopping & board games buddy ☕🎲', 'Product designer by day, filter-coffee critic by night. I know every hidden cafe in Kora and I will absolutely beat you at Catan.', 'Cafe hopping|Board games|Coffee & chats', 499, 'English, Hindi, Kannada'],
    ['Diya Menon', 'girl', 'Indiranagar', 'Thrift queen + concert plus-one 🎶', 'I will help you find the perfect fit on Commercial Street and scream lyrics with you at any gig. Strictly besties energy only.', 'Shopping buddy|Concert / event plus-one|Foodie trail', 699, 'English, Malayalam, Hindi'],
    ['Kabir Rao', 'boy', 'HSR Layout', 'Gym, runs & protein-shake pep talks 💪', 'Marathoner and certified hype man. Looking for a consistent workout partner? I show up at 6am, no excuses.', 'Gym / run buddy|Trekking / day trip|Sports match buddy', 399, 'English, Telugu'],
    ['Ananya Iyer', 'girl', 'Jayanagar', 'Bookworm who loves long walks & deep talks 📚', 'Literature grad, tea over coffee always. Let us walk around Lalbagh, talk books and life. I am a great listener.', 'Book club|Just listen & talk|City walk & sightseeing', 449, 'English, Tamil, Kannada'],
    ['Rohan Gupta', 'boy', 'Whitefield', 'Gamer & movie marathon buddy 🎮🍿', 'PS5 + PC gamer. Will watch the new Marvel release with you on day one and debate it for hours after.', 'Gaming|Movie buddy|Coffee & chats', 349, 'English, Hindi'],
    ['Meera Shetty', 'girl', 'Malleshwaram', 'Foodie trail guide — dosa to dessert 🥞', 'Born and raised in Bangalore. I will take you to the 70-year-old darshinis and the newest dessert bars in one evening.', 'Foodie trail|City walk & sightseeing|Photography walk', 599, 'Kannada, English, Tulu'],
    ['Ishaan Verma', 'boy', 'Indiranagar', 'New to Bangalore? I got you 🗺️', 'Moved here 4 years ago with zero friends. Now I help newcomers find their people, their pubs-for-mocktails and their weekend plans.', 'City walk & sightseeing|Concert / event plus-one|Coffee & chats', 549, 'English, Hindi, Punjabi'],
    ['Sara Fernandes', 'girl', 'Frazer Town', 'Photography walks & golden hour hunts 📸', 'I shoot street photography around old Bangalore. Bring your phone or camera and let us make your Insta grid pop.', 'Photography walk|Cafe hopping|Language practice', 649, 'English, Konkani, Hindi'],
    ['Aditya Kulkarni', 'boy', 'Electronic City', 'Study + co-working buddy for focused days 💻', 'Prepping for GRE? Need body-doubling to finish that side project? I am your accountability partner.', 'Study / co-working buddy|Coffee & chats|Board games', 299, 'English, Marathi, Hindi'],
    ['Nisha Reddy', 'girl', 'Hebbal', 'Trek planner & weekend escape buddy ⛰️', 'Nandi Hills sunrise? Skandagiri? I have done them all and I plan the safest group day trips.', 'Trekking / day trip|Gym / run buddy|Photography walk', 799, 'Telugu, English, Kannada'],
    ['Zoya Khan', 'girl', 'BTM Layout', 'Wedding plus-one who knows every dance step 💃', 'Need someone to make that family wedding less awkward? I am chatty, dress well and will hype the sangeet. Totally platonic, always.', 'Wedding / party plus-one (platonic)|Shopping buddy|Just listen & talk', 999, 'Hindi, Urdu, English'],
    ['Arjun Nair', 'nonbinary', 'Bellandur', 'Cricket match buddy & chill chats 🏏', 'RCB forever. Let us catch a match at Chinnaswamy or a screening and talk strategy over chai.', 'Sports match buddy|Coffee & chats|Gaming', 399, 'English, Malayalam'],
  ];
  const now = Date.now();
  const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 4);
  let i = 0;
  // Placeholder portraits from randomuser.me (made for mock profiles). Labelled as samples on the site.
  const PORTRAITS = [32, 44, 75, 65, 46, 68, 52, 90, 36, 79, 85, 22];
  const HOMES = ['Bengaluru', 'Kochi, Kerala', 'Hyderabad, Telangana', 'Chennai, Tamil Nadu', 'Delhi', 'Mangaluru, Karnataka', 'Mumbai, Maharashtra', 'Goa', 'Pune, Maharashtra', 'Vijayawada, Andhra Pradesh', 'Lucknow, Uttar Pradesh', 'Kozhikode, Kerala'];
  const today = V.todayIST();
  const plus = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  for (const [name, gender, locality, tagline, bio, acts, rate, languages] of people) {
    i++;
    const visiting = i === 8 || i === 11;
    const portrait = `https://randomuser.me/api/portraits/${gender === 'girl' ? 'women' : 'men'}/${PORTRAITS[i - 1]}.jpg`;
    await run(`INSERT INTO users (email, password_hash, name, gender, dob, phone, photo, locality, residency, home_city, visit_from, visit_to, tagline, bio, languages, activities, rate,
      is_friend, email_verified, status, fee_status, is_demo, last_seen, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 'approved', 'waived', 1, ?, ?)`,
    `demo+${i}@friendforhire.in`, hash, name, gender, `${1996 + (i % 8)}-0${1 + (i % 9)}-1${i % 9}`, `90000000${String(i).padStart(2, '0')}`, portrait,
    locality, visiting ? 'visiting' : 'local', HOMES[i - 1], visiting ? today : null, visiting ? plus(i === 8 ? 10 : 21) : null, tagline, bio, languages, acts, rate, i % 3 ? now - i * 60e3 : now - 864e5, now - i * 864e5);
  }
  console.log(`Added ${people.length} sample friends (SEED_DEMO=true)`);
}
