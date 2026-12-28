# FriendsForHire.in

Hire a verified friend in Bengaluru, by the hour. Strictly platonic. For locals and people visiting Bengaluru.

- Node.js 20.11+ · Express 5 · MySQL on rydelabs (cPanel), SQLite on your own computer
- Emails from hello@friendsforhire.in (on your computer they appear at http://localhost:3000/dev/outbox)

## Run on your computer

```
npm install
cp .env.example .env   # then set DB_HOST= and SMTP_HOST= to empty, SEED_DEMO=true
npm run dev
```

Open http://localhost:3000.

## Put it live

See [DEPLOY.md](DEPLOY.md). The cPanel app folder is `/home/rydelabs35/friendforhire_app`, startup file `app.cjs`.

## Where things are

| File | What it does |
|---|---|
| `server.js` | All pages and API routes, admin, sample friends |
| `validate.js` | Sign-up rules, platonic word filter, activities, areas |
| `db.js` | Tables for MySQL and SQLite, created on first start |
| `mailer.js` | Branded emails |
| `public/` | Pages, styles and browser scripts |
