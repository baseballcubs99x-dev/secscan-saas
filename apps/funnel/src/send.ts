import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Resend } from "resend";
import type { Email } from "./email";

const HOUR_MS = 60 * 60 * 1000;

/** The real history. An absolute path, so every command uses the same file from any folder. */
export const LEDGER_PATH = join(__dirname, "../.data/ledger.json");

interface SentRecord {
  email: string;
  host: string;
  sentAt: string; // ISO timestamp
}

const normalizeEmail = (email: string) => email.trim().toLowerCase();
/** A plain address only: no display name, angle brackets or line breaks. */
export const isEmailAddress = (value: string) =>
  /^[^\s\p{C}@<>()[\],;:"]+@([\p{L}\p{N}-]+\.)+[\p{L}\p{N}-]{2,}$/u.test(value);
const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/**
 * Who we've emailed and who opted out. With a path it is saved to disk after
 * every change; without one (dry run) it only lives in memory.
 *
 * The opt-out command can change the file while a run is going, so opt-out
 * checks and changes always start from what's on disk, never from an old copy.
 */
export class Ledger {
  private sent: SentRecord[] = [];
  private optedOut: string[] = [];

  constructor(private path?: string) {
    this.load();
  }

  hasOptedOut(email: string) {
    this.load();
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
    const entry = { email: normalizeEmail(email), host: hostOf(url), sentAt: new Date(now).toISOString() };
    this.load();
    this.sent.push(entry);
    this.save();
  }

  /** Undo record() after a send that definitely didn't go out. */
  forget(email: string, url: string) {
    this.load();
    this.sent = this.sent.filter((r) => r.email !== normalizeEmail(email) || r.host !== hostOf(url));
    this.save();
  }

  /** Saves all of them at once, and returns the ones that weren't there yet. */
  optOut(...emails: string[]): string[] {
    this.load();
    const added = [...new Set(emails.map(normalizeEmail))].filter((e) => !this.optedOut.includes(e));
    if (added.length > 0) {
      this.optedOut.push(...added);
      this.save();
    }
    return added;
  }

  private load() {
    if (!this.path) return;
    let raw: string;
    try {
      raw = readFileSync(this.path, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
      throw err;
    }
    // A corrupt file must throw: starting empty would re-email everyone.
    try {
      // Files from before opt-outs existed have no optedOut.
      const { sent, optedOut = [] } = JSON.parse(raw);
      if (!Array.isArray(sent) || !Array.isArray(optedOut)) throw new Error("unexpected contents");
      this.sent = sent;
      this.optedOut = optedOut;
    } catch (err) {
      throw new Error(`${this.path} is damaged, fix it before going on: ${(err as Error).message}`);
    }
  }

  private save() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    // Write a copy, then swap it in: a crash midway leaves the old file intact.
    const temp = `${this.path}.${process.pid}.tmp`;
    const json = JSON.stringify({ sent: this.sent, optedOut: this.optedOut }, null, 2);
    writeFileSync(temp, json, { mode: 0o600, flush: true });
    renameSync(temp, this.path);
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

/**
 * Really sends. Deliberately not used by index.ts yet: see "Going live" in the
 * README. Opt-outs arrive as mail to replyTo, so someone has to read that inbox.
 */
export function resendSender(resend: Pick<Resend, "emails">, from: string, replyTo: string): SendFn {
  // Without a working address nobody could opt out, so don't send at all.
  if (!isEmailAddress(replyTo)) throw new Error("replyTo must be a plain email address");
  return async (to, email) => {
    const { error } = await resend.emails.send({
      from,
      to,
      reply_to: replyTo,
      subject: email.subject,
      text: email.text,
      headers: { "List-Unsubscribe": `<mailto:${replyTo}?subject=unsubscribe>` },
    });
    if (!error) return;
    // Resend reports network failures as application_error, and the email may
    // still have gone out. Anything else is a clear refusal.
    if (error.name === "application_error") throw new Error(error.message);
    throw new RejectedError(error.message);
  };
}
