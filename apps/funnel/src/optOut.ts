import { isEmailAddress, Ledger, LEDGER_PATH } from "./send";

/** Saves the opt-outs and returns what to print. Throws, saving nothing, if any address is bad. */
export function recordOptOuts(emails: string[], path = LEDGER_PATH): string {
  if (emails.length === 0) {
    throw new Error("Usage: npm run opt-out --workspace=apps/funnel -- someone@example.com [more...]");
  }
  const bad = emails.filter((email) => !isEmailAddress(email));
  if (bad.length > 0) {
    throw new Error(`Nothing was saved. Not a valid email address: ${bad.map((b) => JSON.stringify(b)).join(", ")}`);
  }

  const unique = [...new Set(emails.map((email) => email.toLowerCase()))];
  const added = new Ledger(path).optOut(...unique);
  return unique.map((email) => `${added.includes(email) ? "Opted out" : "Already opted out"}: ${email}`).join("\n");
}

if (require.main === module) {
  try {
    console.log(recordOptOuts(process.argv.slice(2)));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}
