# Put FriendForHire live on cPanel (friendforhire.in)

About 20 minutes. `<cpanel-user>` below means your cPanel user name.

## 1. Database (already created)

Database `<cpanel-user>_friendforhire`, user `friendforhire-admin`.

1. cPanel → **MySQL® Databases** → **Current Users**: note the exact user name. cPanel normally adds the prefix, so it is likely `<cpanel-user>_friendforhire-admin`.
2. **Add User To Database** → that user + `<cpanel-user>_friendforhire` → **ALL PRIVILEGES** → **Make Changes**.
3. The password was typed in a chat, so click **Change Password** on the user and set a new one. Use the new one only in `.env` (step 5).

You don't create tables by hand. The app creates `users`, `sessions`, `tokens`, `hires`, `messages` and `reports` on its first start. To check the database before launch, run `npm run db:setup` in the cPanel Terminal (step 6).

## 2. Domain and HTTPS

1. Point `friendforhire.in` at this cPanel account (Addon Domain / Domains → Create).
2. cPanel → **SSL/TLS Status** → tick `friendforhire.in` and `www.friendforhire.in` → **Run AutoSSL**.

## 3. Upload

The app lives in `/home/<cpanel-user>/friendforhire_app` (cPanel already made `public` and `tmp` inside it).

1. cPanel → **File Manager** → open `friendforhire_app`.
2. **Upload** → choose `friendforhire_app-upload.zip` → wait for 100% → go back.
3. Right-click the zip → **Extract** → extract into `/home/<cpanel-user>/friendforhire_app`. If it asks, let it overwrite.
   You now see `server.js`, `app.cjs`, `package.json` and more next to `public` and `tmp`.
4. Delete the zip.

To make a fresh zip later from GitHub: download the repo as a zip, open it, and upload the files inside the top folder (not the folder itself).

## 4. Node.js app

cPanel → **Setup Node.js App** → **Create Application**:

| Field | Value |
|---|---|
| Node.js version | 22.x (or 20.11+) |
| Application mode | Production |
| Application root | `friendforhire_app` |
| Application URL | `friendforhire.in` |
| Application startup file | `app.cjs` |

## 5. Settings

In File Manager, open `friendforhire_app` (Settings → Show Hidden Files), copy `.env.example` to `.env` and fill in the database password, `SESSION_SECRET`, the hello@ mailbox password and `SUPERADMIN_PASSWORD`.

## 6. Install and start

Edit the app → **Run NPM Install** → **Restart**. Optional check in Terminal:

```
source /home/<cpanel-user>/nodevenv/friendforhire_app/22/bin/activate && cd ~/friendforhire_app
npm run db:setup
```

It prints `OK: tables ready in <cpanel-user>_friendforhire`.

If the site shows an error, read `startup-error.log` or `stderr.log` in the app folder. `Access denied for user` means the DB user/password in `.env` is wrong or the user isn't added to the database.

## 7. Email from hello@friendforhire.in

1. cPanel → **Email Accounts** → **Create** `hello@friendforhire.in`.
2. Put its password in `SMTP_PASS`, restart the app.
3. cPanel → **Email Deliverability** → **Repair** for friendforhire.in (SPF + DKIM, so mail doesn't land in spam).
4. Every email sent or failed is noted in `data/mail.log`.

## 8. Go-live checks

- [ ] https://friendforhire.in loads with the padlock and the New Year offer bar.
- [ ] Join with a real email: the confirmation mail arrives from hello@friendforhire.in.
- [ ] The live selfie works on a phone (camera needs HTTPS).
- [ ] Log in as the superadmin → **/admin** → approve the test member → approval email arrives.
- [ ] From a second account, hire the first one → request email → accept → chat works.

## Admin

- **To verify:** profile photo next to the live selfie and the pose they were asked to do, plus links to their LinkedIn/Instagram. Approve, or reject with a reason (emailed to them).
- **Reports:** ban with one click. Banning cancels their open hangouts and logs them out.
- **Fees:** after the offer ends, new members show fee `due`. Use **Mark fee paid** once they've paid, or **Waive fee**.
