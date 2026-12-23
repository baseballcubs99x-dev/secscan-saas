import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Resend } from "resend";
import type { Email } from "./email";

const HOUR_MS = 60 * 60 * 1000;

interface SentRecord {
  email: string;
  host: string;
  sentAt: string; // ISO timestamp
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/**
 * Who we've emailed and who opted out. With a path it is saved to disk after
 * every change; without one (dry run) it only lives in memory.
 */
export class Ledger {
  private sent: SentRecord[] = [];
  private optedOut: string[] = [];

  constructor(private path?: string) {
    if (!path) return;
    let raw: string;
    try {
      raw = readFileSync(path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    // A corrupt file must throw: starting empty would re-email everyone.
    ({ sent: this.sent, optedOut: this.optedOut } = JSON.parse(raw));
  }

  hasOptedOut(email: string) {
    return this.optedOut.includes(normalizeEmail(email));
  }

  hasContacted(email: string) {
    return this.sent.some((r) => r.email === normalizeEmail(email));
  }

  hasContactedSite(url: string) {
    return this.sent.some((r) => r.host === hostOf(url));
  }

  sentInLastHour(now = Date.now()) {
    return this.sent.filter((r) => now - Date.parse(r.sentAt) < HOUR_MS).length;
  }

  record(email: string, url: string, now = Date.now()) {
    this.sent.push({
      email: normalizeEmail(email),
      host: hostOf(url),
      sentAt: new Date(now).toISOString(),
    });
    this.save();
  }

  /** Undo record() after a send that definitely didn't go out. */
  forget(email: string) {
    this.sent = this.sent.filter((r) => r.email !== normalizeEmail(email));
    this.save();
  }

  optOut(email: string) {
    if (this.hasOptedOut(email)) return;
    this.optedOut.push(normalizeEmail(email));
    this.save();
  }

  private save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify({ sent: this.sent, optedOut: this.optedOut }, null, 2));
  }
}

export type SendFn = (to: string, email: Email) => Promise<void>;

/** The mail service refused the email, so it is safe to try again later. */
export class RejectedError extends Error {}

/** Prints the email instead of sending it. */
export const printEmail: SendFn = async (to, email) => {
  console.log(`\n===== DRY RUN, not sent =====`);
  console.log(`To: ${to}`);
  console.log(`Subject: ${email.subject}\n`);
  console.log(email.text);
  console.log(`=============================\n`);
};

/** Really sends. Deliberately not used by index.ts yet: see "Going live" in the README. */
export function resendSender(resend: Pick<Resend, "emails">, from: string): SendFn {
  return async (to, email) => {
    const { error } = await resend.emails.send({ from, to, subject: email.subject, text: email.text });
    if (!error) return;
    // Resend reports network failures as application_error, and the email may
    // still have gone out. Anything else is a clear refusal.
    if (error.name === "application_error") throw new Error(error.message);
    throw new RejectedError(error.message);
  };
}
