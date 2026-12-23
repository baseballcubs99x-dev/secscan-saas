import { existsSync } from "node:fs";
import { join } from "node:path";
import { runFunnel } from "./pipeline";
import { Ledger, printEmail } from "./send";
import { sampleLaunches, sampleScan } from "./sources/sample";

/**
 * Dry run: sample launches and the mock report, with emails printed instead of
 * sent. It makes no network requests. See "Going live" in the README for what
 * to swap in.
 */
async function main() {
  const envFile = join(__dirname, "../../../.env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const maxPerHour = Number(process.env.FUNNEL_MAX_EMAILS_PER_HOUR || 10);
  if (!Number.isInteger(maxPerHour) || maxPerHour < 1) {
    throw new Error("FUNNEL_MAX_EMAILS_PER_HOUR must be a whole number of at least 1");
  }

  const results = await runFunnel({
    launches: sampleLaunches,
    scan: sampleScan,
    // Placeholder until apps/web can save a scan and give us its id.
    reportLink: async () => "http://localhost:3000/scan/SAMPLE-ID",
    send: printEmail,
    ledger: new Ledger(),
    maxPerHour,
    postalAddress: process.env.FUNNEL_POSTAL_ADDRESS || "[FUNNEL_POSTAL_ADDRESS not set]",
  });

  console.log("Summary (dry run, nothing was sent)");
  for (const { launch, outcome, error } of results) {
    const label = outcome === "emailed" ? "would email" : outcome;
    console.log(`  ${launch.name}: ${label}${error ? ` (${error})` : ""}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
