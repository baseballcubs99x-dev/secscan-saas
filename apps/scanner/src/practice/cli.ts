import { practise } from "./practice";
import { startSite } from "./site";

/** `npm run practice` scans both versions; add `-- --serve` to open them in a browser instead. */
async function main() {
  if (process.argv.includes("--serve")) {
    const leaky = await startSite("leaky", 4000);
    const fixed = await startSite("fixed", 4001);
    console.log(`Leaky version: http://localhost:${leaky.port}`);
    console.log(`Fixed version: http://localhost:${fixed.port}`);
    console.log("Press Ctrl+C to stop.");
    return;
  }

  for (const version of ["leaky", "fixed"] as const) {
    const result = await practise(version);
    console.log(`\n${version === "leaky" ? "LEAKY" : "FIXED"} VERSION`);
    console.log(`Full scan without proof of ownership: ${result.refusedWithoutProof ? "refused, as it should be" : "ALLOWED, which is wrong"}`);
    console.log(
      `Full scan with proof: ${result.report.findings.length} problems, ${result.requests.length} requests, ${result.seconds.toFixed(1)} s\n`,
    );
    for (const { severity, title, location } of result.report.findings) {
      console.log(`  ${severity.padEnd(9)} ${title}  (${location})`);
    }
    if (result.missed.length) console.log(`\n  MISSED: ${result.missed.join(", ")}`);
    if (result.falseAlarms.length) console.log(`\n  FALSE ALARMS: ${result.falseAlarms.join(", ")}`);
    const good = result.refusedWithoutProof && !result.missed.length && !result.falseAlarms.length;
    if (good) console.log(version === "leaky" ? "\n  Every planted hole was found." : "  No false alarms.");
    else process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
