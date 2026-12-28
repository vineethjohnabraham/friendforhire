// express-session store kept in the app database, so logins survive restarts.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import session from 'express-session';
import { one, run, dialect, dataDir } from './db.js';

const DAY = 864e5;
const UPSERT = dialect === 'mysql'
  ? 'INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE sess = VALUES(sess), expires = VALUES(expires)'
  : 'INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires';

export class DbStore extends session.Store {
  constructor() {
    super();
    setInterval(() => run('DELETE FROM sessions WHERE expires <= ?', Date.now()).catch(() => {}), 3600e3).unref();
  }
  expiry(sess) {
    const t = sess?.cookie?.expires ? new Date(sess.cookie.expires).getTime() : NaN;
    return Number.isFinite(t) ? t : Date.now() + 30 * DAY;
  }
  get(sid, cb) {
    one('SELECT sess FROM sessions WHERE sid = ? AND expires > ?', sid, Date.now())
      .then((r) => cb(null, r ? JSON.parse(r.sess) : null), cb);
  }
  set(sid, sess, cb) {
    run(UPSERT, sid, JSON.stringify(sess), this.expiry(sess)).then(() => cb?.(null), (e) => cb?.(e));
  }
  touch(sid, sess, cb) {
    run('UPDATE sessions SET expires = ? WHERE sid = ?', this.expiry(sess), sid).then(() => cb?.(null), (e) => cb?.(e));
  }
  destroy(sid, cb) {
    run('DELETE FROM sessions WHERE sid = ?', sid).then(() => cb?.(null), (e) => cb?.(e));
  }
}

/** Uses SESSION_SECRET, or makes one once and keeps it in data/session-secret. */
export function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(dataDir, 'session-secret');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  } catch { /* first start */ }
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}
