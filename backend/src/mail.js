// Fault e-mails to registered users. Needs SMTP_USER and SMTP_PASS (a Gmail app password) in .env.
import nodemailer from 'nodemailer';
import { User } from './models.js';
import { FAULTS } from './faults.js';

const { SMTP_USER, SMTP_PASS } = process.env;
const GAP_MS = 2 * 60_000;  // at most one mail per fault type in this time
const sentAt = new Map();

export const mailer = SMTP_USER && SMTP_PASS
  ? nodemailer.createTransport({ service: 'gmail', auth: { user: SMTP_USER, pass: SMTP_PASS.replace(/\s/g, '') } })
  : null;

/** Never throws and is not awaited by callers: a mail problem must not delay detection. */
export async function mailFault(code) {
  if (!mailer || Date.now() - (sentAt.get(code) ?? 0) < GAP_MS) return;
  sentAt.set(code, Date.now());
  try {
    const to = (await User.find({ email: { $exists: true, $ne: '' } }).lean()).map((u) => u.email);
    if (!to.length) return;
    const f = FAULTS[code];
    await mailer.sendMail({
      from: `"VLSI Fault Monitor" <${SMTP_USER}>`,
      to: SMTP_USER,
      bcc: to,
      subject: `Fault detected: ${f.name}`,
      text: `${f.name} (${f.severity}) was detected on the live test circuit.\n\nTime: ${new Date().toLocaleString('en-IN')}\nPossible cause: ${f.cause}\nWhat to do: ${f.solution}\n\nThis fault was identified by a fixed rule on the ESP32.`,
    });
    console.log(`Fault mail sent for ${code} to ${to.length} user(s)`);
  } catch (e) {
    sentAt.delete(code);
    console.error('Fault mail failed:', e.message);
  }
}
