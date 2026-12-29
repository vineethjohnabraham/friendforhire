// Database layer:
// - MySQL / MariaDB on the cPanel server when DB_HOST is set
// - SQLite (Node's built-in node:sqlite, file data/friendsforhire.db) on your own computer
//
//   await one(sql, ...params)  -> first row or undefined
//   await all(sql, ...params)  -> array of rows
//   await run(sql, ...params)  -> { insertId, changes }
//
// All times are stored as milliseconds since 1970 (BIGINT), so both engines behave the same.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)); // works on every Node version cPanel offers

export const dataDir = process.env.DATA_DIR || path.join(HERE, 'data');
export const uploadDir = path.join(dataDir, 'uploads'); // public profile photos
export const privateDir = path.join(dataDir, 'private'); // selfies, only admins can see them
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(privateDir, { recursive: true });

// Profile "story" columns, added to older databases on start.
const STORY_COLS = [["occupation",80],["unique_fact",200],["achievements",300],["dreams",300],["fav_spot",80],["ask_me",120]];

export const dialect = process.env.DB_HOST ? 'mysql' : 'sqlite';

const MYSQL_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  name VARCHAR(60) NOT NULL,
  gender VARCHAR(10) NOT NULL,
  dob CHAR(10) NOT NULL,
  phone VARCHAR(15) NOT NULL,
  city VARCHAR(40) NOT NULL DEFAULT 'Bengaluru',
  locality VARCHAR(60) NOT NULL DEFAULT '',
  residency VARCHAR(10) NOT NULL DEFAULT 'local',
  home_city VARCHAR(80) NOT NULL DEFAULT '',
  visit_from CHAR(10) NULL,
  visit_to CHAR(10) NULL,
  tagline VARCHAR(120) NOT NULL DEFAULT '',
  bio VARCHAR(1200) NOT NULL DEFAULT '',
  languages VARCHAR(200) NOT NULL DEFAULT '',
  activities VARCHAR(400) NOT NULL DEFAULT '',
  rate INT NOT NULL DEFAULT 0,
  is_friend TINYINT(1) NOT NULL DEFAULT 1,
  linkedin VARCHAR(200) NULL,
  instagram VARCHAR(60) NULL,
  photo VARCHAR(120) NOT NULL DEFAULT '',
  show_photo TINYINT(1) NOT NULL DEFAULT 0,
  photo_choice_set TINYINT(1) NOT NULL DEFAULT 0,
  occupation VARCHAR(80) NOT NULL DEFAULT '',
  unique_fact VARCHAR(200) NOT NULL DEFAULT '',
  achievements VARCHAR(300) NOT NULL DEFAULT '',
  dreams VARCHAR(300) NOT NULL DEFAULT '',
  fav_spot VARCHAR(80) NOT NULL DEFAULT '',
  ask_me VARCHAR(120) NOT NULL DEFAULT '',
  selfie VARCHAR(120) NOT NULL DEFAULT '',
  selfie_challenge VARCHAR(120) NOT NULL DEFAULT '',
  email_verified TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'pending',
  status_note VARCHAR(300) NOT NULL DEFAULT '',
  fee_status VARCHAR(10) NOT NULL DEFAULT 'due',
  is_demo TINYINT(1) NOT NULL DEFAULT 0,
  last_seen BIGINT NULL,
  created_at BIGINT NOT NULL,
  UNIQUE KEY uq_users_email (email),
  UNIQUE KEY uq_users_phone (phone),
  UNIQUE KEY uq_users_linkedin (linkedin),
  UNIQUE KEY uq_users_instagram (instagram),
  KEY idx_users_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tokens (
  token CHAR(64) PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  kind VARCHAR(10) NOT NULL,
  expires BIGINT NOT NULL,
  KEY idx_tokens_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) PRIMARY KEY,
  sess TEXT NOT NULL,
  expires BIGINT NOT NULL,
  KEY idx_sessions_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS hires (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id INT UNSIGNED NOT NULL,
  friend_id INT UNSIGNED NOT NULL,
  date CHAR(10) NOT NULL,
  start_time CHAR(5) NOT NULL,
  hours INT NOT NULL,
  activity VARCHAR(40) NOT NULL,
  place VARCHAR(160) NOT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  rate INT NOT NULL,
  total INT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending',
  created_at BIGINT NOT NULL,
  KEY idx_hires_client (client_id),
  KEY idx_hires_friend (friend_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS messages (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  hire_id INT UNSIGNED NOT NULL,
  sender_id INT UNSIGNED NOT NULL,
  body VARCHAR(1000) NOT NULL,
  created_at BIGINT NOT NULL,
  KEY idx_messages_hire (hire_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reports (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_id INT UNSIGNED NOT NULL,
  target_id INT UNSIGNED NOT NULL,
  reason VARCHAR(40) NOT NULL,
  details VARCHAR(1000) NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'open',
  created_at BIGINT NOT NULL,
  KEY idx_reports_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS availability (
  user_id INT UNSIGNED NOT NULL,
  weekday TINYINT NOT NULL,
  start_hour TINYINT NOT NULL,
  end_hour TINYINT NOT NULL,
  KEY idx_availability_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS dms (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  from_id INT UNSIGNED NOT NULL,
  to_id INT UNSIGNED NOT NULL,
  body VARCHAR(1000) NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  KEY idx_dms_from (from_id),
  KEY idx_dms_to (to_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS page_views (
  day CHAR(10) NOT NULL,
  page VARCHAR(20) NOT NULL,
  visitor CHAR(32) NOT NULL,
  views INT UNSIGNED NOT NULL DEFAULT 1,
  first_at BIGINT NOT NULL,
  PRIMARY KEY (day, page, visitor),
  KEY idx_pv_page_day (page, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
`;

const SQLITE_SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,
  dob TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  locality TEXT NOT NULL DEFAULT '',
  residency TEXT NOT NULL DEFAULT 'local',
  home_city TEXT NOT NULL DEFAULT '',
  visit_from TEXT,
  visit_to TEXT,
  tagline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  languages TEXT NOT NULL DEFAULT '',
  activities TEXT NOT NULL DEFAULT '',
  rate INTEGER NOT NULL DEFAULT 0,
  is_friend INTEGER NOT NULL DEFAULT 1,
  linkedin TEXT UNIQUE,
  instagram TEXT UNIQUE,
  photo TEXT NOT NULL DEFAULT '',
  show_photo INTEGER NOT NULL DEFAULT 0,
  photo_choice_set INTEGER NOT NULL DEFAULT 0,
  occupation TEXT NOT NULL DEFAULT '',
  unique_fact TEXT NOT NULL DEFAULT '',
  achievements TEXT NOT NULL DEFAULT '',
  dreams TEXT NOT NULL DEFAULT '',
  fav_spot TEXT NOT NULL DEFAULT '',
  ask_me TEXT NOT NULL DEFAULT '',
  selfie TEXT NOT NULL DEFAULT '',
  selfie_challenge TEXT NOT NULL DEFAULT '',
  email_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  status_note TEXT NOT NULL DEFAULT '',
  fee_status TEXT NOT NULL DEFAULT 'due',
  is_demo INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE TABLE IF NOT EXISTS tokens (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS hires (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL, friend_id INTEGER NOT NULL,
  date TEXT NOT NULL, start_time TEXT NOT NULL, hours INTEGER NOT NULL,
  activity TEXT NOT NULL, place TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  rate INTEGER NOT NULL, total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hires_client ON hires(client_id);
CREATE INDEX IF NOT EXISTS idx_hires_friend ON hires(friend_id);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, hire_id INTEGER NOT NULL, sender_id INTEGER NOT NULL,
  body TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_hire ON messages(hire_id);
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, target_id INTEGER NOT NULL,
  reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS availability (
  user_id INTEGER NOT NULL, weekday INTEGER NOT NULL, start_hour INTEGER NOT NULL, end_hour INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_availability_user ON availability(user_id);
CREATE TABLE IF NOT EXISTS dms (
  id INTEGER PRIMARY KEY AUTOINCREMENT, from_id INTEGER NOT NULL, to_id INTEGER NOT NULL,
  body TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dms_from ON dms(from_id);
CREATE INDEX IF NOT EXISTS idx_dms_to ON dms(to_id);
CREATE TABLE IF NOT EXISTS page_views (
  day TEXT NOT NULL, page TEXT NOT NULL, visitor TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 1, first_at INTEGER NOT NULL,
  PRIMARY KEY (day, page, visitor)
);
CREATE INDEX IF NOT EXISTS idx_pv_page_day ON page_views(page, day);
`;

let impl;

async function mysqlImpl() {
  const mysql = (await import('mysql2/promise')).default;
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    charset: 'utf8mb4',
    connectionLimit: Number(process.env.DB_POOL) || 8,
    waitForConnections: true,
    enableKeepAlive: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
  });
  return {
    one: async (sql, ...p) => (await pool.query(sql, p))[0][0],
    all: async (sql, ...p) => (await pool.query(sql, p))[0],
    run: async (sql, ...p) => {
      const [r] = await pool.query(sql, p);
      return { insertId: r.insertId, changes: r.affectedRows };
    },
    async init() {
      const stmts = MYSQL_SCHEMA.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
      for (const s of stmts) await pool.query(s);
      // Upgrades for databases created by an earlier version
      const [cols] = await pool.query("SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'");
      if (!cols.some((r) => r.c === 'show_photo')) await pool.query('ALTER TABLE users ADD COLUMN show_photo TINYINT(1) NOT NULL DEFAULT 0');
      if (!cols.some((r) => r.c === 'photo_choice_set')) await pool.query('ALTER TABLE users ADD COLUMN photo_choice_set TINYINT(1) NOT NULL DEFAULT 0');
      // Photos stay hidden until the member has chosen to show them
      await pool.query('UPDATE users SET show_photo = 0 WHERE photo_choice_set = 0 AND show_photo = 1');
      for (const [c, n] of STORY_COLS) if (!cols.some((r) => r.c === c)) await pool.query(`ALTER TABLE users ADD COLUMN ${c} VARCHAR(${n}) NOT NULL DEFAULT ''`);
    },
  };
}

async function sqliteImpl() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(dataDir, 'friendsforhire.db'));
  return {
    one: async (sql, ...p) => db.prepare(sql).get(...p),
    all: async (sql, ...p) => db.prepare(sql).all(...p),
    run: async (sql, ...p) => {
      const r = db.prepare(sql).run(...p);
      return { insertId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async init() {
      db.exec(SQLITE_SCHEMA);
      const have = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
      if (!have.includes('show_photo')) db.exec('ALTER TABLE users ADD COLUMN show_photo INTEGER NOT NULL DEFAULT 0');
      if (!have.includes('photo_choice_set')) db.exec('ALTER TABLE users ADD COLUMN photo_choice_set INTEGER NOT NULL DEFAULT 0');
      db.exec('UPDATE users SET show_photo = 0 WHERE photo_choice_set = 0 AND show_photo = 1');
      for (const [c] of STORY_COLS) if (!have.includes(c)) db.exec(`ALTER TABLE users ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
    },
  };
}

export async function initDb() {
  impl = dialect === 'mysql' ? await mysqlImpl() : await sqliteImpl();
  await impl.init();
}

export const one = (...a) => impl.one(...a);
export const all = (...a) => impl.all(...a);
export const run = (...a) => impl.run(...a);

/** True when the error is a unique-key clash (duplicate email, phone, social…). */
export function isDuplicate(e) {
  return e?.code === 'ER_DUP_ENTRY' || /UNIQUE constraint failed/i.test(e?.message || '');
}
/** Which column clashed, if the engine says so. */
export function duplicateField(e) {
  const m = String(e?.message || '');
  for (const f of ['email', 'phone', 'linkedin', 'instagram']) if (m.includes(f)) return f;
  return '';
}
