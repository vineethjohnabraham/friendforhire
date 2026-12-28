// Email, sent from hello@friendforhire.in.
// - SMTP_HOST set: sends through the hello@ mailbox on the mail server.
// - If SMTP isn't set or fails, and the server has sendmail (cPanel always does), sends
//   through the server's own mailer instead, so emails still go out.
// - Neither (your own computer): emails are saved to data/outbox and shown at /dev/outbox.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { dataDir } from './db.js';

const outboxDir = path.join(dataDir, 'outbox');
const FROM = process.env.MAIL_FROM || 'FriendForHire <hello@friendforhire.in>';
const SENDMAIL = ['/usr/sbin/sendmail', '/usr/lib/sendmail'].find((p) => { try { return fs.existsSync(p); } catch { return false; } });
const ENVELOPE = (FROM.match(/<([^>]+)>/)?.[1] || FROM).trim();

const smtp = process.env.SMTP_HOST && process.env.MAIL_TRANSPORT !== 'sendmail'
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 465,
      secure: process.env.SMTP_SECURE === 'true' || (Number(process.env.SMTP_PORT) || 465) === 465,
      auth: { user: process.env.SMTP_USER || ENVELOPE, pass: process.env.SMTP_PASS },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
    })
  : null;
const sendmail = SENDMAIL && process.env.MAIL_TRANSPORT !== 'smtp'
  ? nodemailer.createTransport({ sendmail: true, path: SENDMAIL, newline: 'unix', args: ['-f', ENVELOPE] })
  : null;

/** True when emails really go out (SMTP or the server's sendmail). */
export const smtpEnabled = Boolean(smtp || sendmail);

export const mailStatus = {
  enabled: smtpEnabled,
  host: smtp ? process.env.SMTP_HOST : sendmail ? `server sendmail (${SENDMAIL})` : '',
  port: Number(process.env.SMTP_PORT) || 465,
  user: process.env.SMTP_USER || ENVELOPE,
  from: FROM,
  check: smtp ? 'checking…' : sendmail ? `Sending through the server's sendmail (${SENDMAIL}). SMTP_HOST is not set.` : 'No way to send: SMTP_HOST is not set and there is no sendmail. Emails are only saved to data/outbox.',
};

export function mailLog(line) {
  try {
    const file = path.join(dataDir, 'mail.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* ignore */ }
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Black-and-pink branded email with one button. */
export function layout({ heading, intro, button, url, outro = '', extra = '' }) {
  const html = `<!doctype html><html><body style="margin:0;background:#0a0a0f;font-family:Helvetica,Arial,sans-serif;color:#fff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#14141c;border:1px solid #ff2d95;border-radius:24px;overflow:hidden">
<tr><td style="padding:22px 28px 0;font:800 22px Helvetica,Arial,sans-serif;letter-spacing:-0.5px">friend<span style="color:#ff2d95">for</span>hire<span style="color:#ff7ac0;font-size:14px">.in</span> 💖</td></tr>
<tr><td style="padding:20px 28px 8px">
<h1 style="margin:0 0 12px;font:800 28px/1.15 Helvetica,Arial,sans-serif;color:#fff">${esc(heading)}</h1>
<p style="margin:0 0 22px;font-size:16px;line-height:1.6;color:#d6d6e0">${esc(intro).replace(/\n/g, '<br>')}</p>
${extra}
${url ? `<a href="${esc(url)}" style="display:inline-block;background:#ff2d95;color:#fff;text-decoration:none;font:800 15px Helvetica,Arial,sans-serif;padding:14px 28px;border-radius:999px">${esc(button)}</a>
<p style="margin:20px 0 0;font-size:12px;color:#9a9aad">Or paste this link: <a href="${esc(url)}" style="color:#ff7ac0;word-break:break-all">${esc(url)}</a></p>` : ''}
${outro ? `<p style="margin:20px 0 24px;font-size:14px;color:#9a9aad;line-height:1.6">${esc(outro).replace(/\n/g, '<br>')}</p>` : '<div style="height:20px"></div>'}
</td></tr>
<tr><td style="background:#0f0f16;padding:14px 28px;font-size:12px;color:#7d7d92">FriendForHire.in · Strictly platonic friendship, Bengaluru. Never share money in advance, always meet in public places.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${heading}\n\n${intro}\n\n${url ? `${button}: ${url}\n\n` : ''}${outro}\n\n-- FriendForHire.in`;
  return { html, text };
}

export async function sendMail({ to, subject, html, text, attachments }) {
  const msg = { from: FROM, replyTo: FROM, to, subject, html, text, attachments };
  if (smtp || sendmail) {
    let firstError;
    if (smtp) {
      try {
        await smtp.sendMail(msg);
        mailLog(`sent     to ${to} via SMTP: ${subject}`);
        return;
      } catch (e) {
        firstError = e;
        mailLog(`FAILED   to ${to} via SMTP ${process.env.SMTP_HOST}: ${subject} — ${e.code || ''} ${e.response || e.message}`);
      }
    }
    if (sendmail) {
      try {
        await sendmail.sendMail({ ...msg, envelope: { from: ENVELOPE, to } });
        mailLog(`sent     to ${to} via sendmail${firstError ? ' (SMTP failed)' : ''}: ${subject}`);
        return;
      } catch (e) {
        mailLog(`FAILED   to ${to} via sendmail: ${subject} — ${e.code || ''} ${e.message}`);
        throw firstError || e;
      }
    }
    throw firstError;
  }
  fs.mkdirSync(outboxDir, { recursive: true });
  const at = new Date().toISOString();
  const file = `${at.replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}.json`;
  fs.writeFileSync(path.join(outboxDir, file), JSON.stringify({ to, subject, html, text, at, from: FROM }));
  mailLog(`dev box  to ${to}: ${subject}`);
  console.log(`  ✉  ${subject} → ${to}   (read it at /dev/outbox)`);
}

/** Sends without making the request wait or fail. */
export function sendLater(msg) {
  sendMail(msg).catch(() => {});
}

export function readOutbox() {
  if (!fs.existsSync(outboxDir)) return [];
  return fs.readdirSync(outboxDir).sort().reverse().slice(0, 50)
    .map((f) => JSON.parse(fs.readFileSync(path.join(outboxDir, f), 'utf8')));
}

// On start, log in to the mail server once and note the result in data/mail.log and on the admin page.
if (smtp) {
  smtp.verify().then(
    () => { mailStatus.check = 'OK: logged in to the mail server'; mailLog(`smtp ok   ${mailStatus.host}:${mailStatus.port} as ${mailStatus.user}`); },
    (e) => {
      mailStatus.check = `SMTP login FAILED: ${e.code || ''} ${e.response || e.message}${sendmail ? " — using the server's sendmail instead" : ''}`;
      mailLog(`smtp FAIL ${mailStatus.host}:${mailStatus.port} as ${mailStatus.user}: ${e.code || ''} ${e.response || e.message}`);
    },
  );
} else if (!sendmail && process.env.NODE_ENV === 'production') {
  mailLog('WARNING  no SMTP_HOST and no sendmail: emails are saved to data/outbox and nobody receives them');
}
