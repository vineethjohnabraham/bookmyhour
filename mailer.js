// Email sending.
// - With SMTP_HOST set: sends real email through that SMTP server (any provider:
//   Gmail/Google Workspace, Zoho, Amazon SES, Brevo, Mailgun, SendGrid…).
// - Without it (local development): emails are saved to data/outbox/ and can be
//   read at http://localhost:3000/dev/outbox. The link is also printed in the console.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { dataDir } from './db.js';

const outboxDir = path.join(dataDir, 'outbox');
const FROM = process.env.MAIL_FROM || 'BookMyHour.in <no-reply@bookmyhour.in>';

export const smtpEnabled = Boolean(process.env.SMTP_HOST);
/** The address in MAIL_FROM, used as the organizer of calendar invites. */
export const fromAddress = (FROM.match(/<([^>]+)>/)?.[1] || FROM).trim();

const transport = smtpEnabled
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    })
  : null;

// Every email sent or failed is noted in data/mail.log (readable in cPanel's File Manager).
// Passwords are never written to it.
export function mailLog(line) {
  try {
    const file = path.join(dataDir, 'mail.log');
    if (fs.existsSync(file) && fs.statSync(file).size > 1_000_000) fs.renameSync(file, `${file}.old`);
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${line}\n`);
  } catch { /* ignore */ }
}
if (smtpEnabled) {
  mailLog(`started  SMTP ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587} as ${process.env.SMTP_USER || '-'}, links use ${process.env.APP_URL || '(APP_URL not set)'}`);
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Branded HTML email with one call-to-action button. */
export function layout({ heading, intro, button, url, outro, unsubscribe }) {
  const html = `<!doctype html><html><body style="margin:0;background:#1f5eff;font-family:Helvetica,Arial,sans-serif;color:#0e0f12">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:28px;overflow:hidden">
      <tr><td style="padding:22px 28px 0;font:700 22px Helvetica,Arial,sans-serif;letter-spacing:-1px;color:#0e0f12">
        <span style="display:inline-block;width:22px;height:22px;border-radius:50%;background:#ffc83d;vertical-align:-3px;margin-right:6px"></span>BookMy<span style="color:#1a4fd6">Hour</span><span style="font:13px Helvetica,Arial,sans-serif;color:#6a7085">.in</span></td></tr>
      <tr><td style="padding:22px 28px 8px"><h1 style="margin:0 0 12px;font:700 28px/1.15 Helvetica,Arial,sans-serif;letter-spacing:-1px">${escHtml(heading)}</h1>
        <p style="margin:0 0 22px;font-size:16px;line-height:1.6;color:#4b5160">${escHtml(intro).replace(/\n/g, '<br>')}</p>
        <a href="${escHtml(url)}" style="display:inline-block;background:#0e0f12;color:#ffffff;text-decoration:none;font:700 15px Helvetica,Arial,sans-serif;padding:14px 28px;border-radius:999px">${escHtml(button)}</a>
        <p style="margin:22px 0 0;font-size:13px;color:#6a7085;line-height:1.5">Or paste this link into your browser:<br><a href="${escHtml(url)}" style="color:#1a4fd6;word-break:break-all">${escHtml(url)}</a></p>
        <p style="margin:20px 0 26px;font-size:14px;color:#6a7085;line-height:1.6">${escHtml(outro)}</p></td></tr>
      <tr><td style="background:#f3f5f9;padding:16px 28px;font-size:12px;color:#697083">BookMyHour.in · Book trainers, mentors, healers, readers and teachers.${unsubscribe ? `<br><a href="${escHtml(unsubscribe)}" style="color:#697083">Unsubscribe from news and reminders</a>` : ''}</td></tr>
    </table></td></tr></table></body></html>`;
  const text = `${heading}\n\n${intro}\n\n${button}: ${url}\n\n${outro}\n\n-- BookMyHour.in${unsubscribe ? `\nUnsubscribe from news and reminders: ${unsubscribe}` : ''}`;
  return { html, text };
}

// Optional hook that can send someone's email elsewhere (used for sample accounts,
// whose emails go to the site admin instead of a real mailbox).
let redirect = null;
export const setRecipientRedirect = (fn) => { redirect = fn; };

/** `invite` (optional): { method: 'REQUEST' | 'CANCEL', content: '<.ics text>' } adds a calendar invite. */
export async function sendMail({ to, subject, html, text, invite }) {
  if (redirect) {
    const r = await redirect(to);
    if (r === false) return; // nowhere to send it
    if (r) { subject = `[For ${r.label}] ${subject}`; to = r.to; }
  }
  if (transport) {
    try {
      await transport.sendMail({
        from: FROM, to, subject, html, text,
        ...(invite && { icalEvent: { method: invite.method, filename: 'invite.ics', content: invite.content } }),
      });
      mailLog(`sent     to ${to}: ${subject}`);
    } catch (e) {
      mailLog(`FAILED   to ${to}: ${subject}\n         ${e.code || ''} ${e.message} (server ${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 587}, user ${process.env.SMTP_USER || '-'})`);
      throw e;
    }
    return;
  }
  fs.mkdirSync(outboxDir, { recursive: true });
  const at = new Date().toISOString();
  const file = `${at.replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}.json`;
  fs.writeFileSync(path.join(outboxDir, file), JSON.stringify({ to, subject, html, text, at, invite: invite?.content || null }));
  mailLog(`dev box  to ${to}: ${subject}`);
  const link = text.match(/https?:\/\/\S+/)?.[0];
  console.log(`📧 [dev mailbox] To ${to}: ${subject}${link ? `\n   ${link}` : ''}`);
}

/** The last lines of data/mail.log (newest last). */
export function readMailLog(lines = 30) {
  try {
    const file = path.join(dataDir, 'mail.log');
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').trim().split('\n').slice(-lines);
  } catch { return []; }
}

/** Latest emails saved in the dev outbox (newest first). */
export function readOutbox(limit = 30) {
  if (!fs.existsSync(outboxDir)) return [];
  return fs.readdirSync(outboxDir).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, limit)
    .map((f) => { try { return JSON.parse(fs.readFileSync(path.join(outboxDir, f), 'utf8')); } catch { return null; } })
    .filter(Boolean);
}

export function clearOutbox() {
  if (fs.existsSync(outboxDir)) for (const f of fs.readdirSync(outboxDir)) fs.rmSync(path.join(outboxDir, f), { force: true });
}

export { escHtml };
