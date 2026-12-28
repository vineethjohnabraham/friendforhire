// Creates all tables (login, sessions, tokens, hires, messages, reports) in the
// database from .env and checks the connection. The app also does this itself on
// first start; run this in cPanel's Terminal to check the database before launch:
//   npm run db:setup
import '../env.js';
import { initDb, one, dialect } from '../db.js';

await initDb();
const r = await one('SELECT COUNT(*) AS n FROM users');
console.log(`OK: tables ready in ${dialect === 'mysql' ? process.env.DB_NAME : 'local SQLite'} (${r.n} members)`);
process.exit(0);
