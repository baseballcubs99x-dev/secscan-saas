import { runScan } from "@secscan/scanner";
import { toTeaser } from "@secscan/shared/types";

/**
 * TODO(Noah): glue the pieces together.
 *  1. pull today's launches from sources/*
 *  2. runScan(url) each (respect scanner's own per-domain rate limit)
 *  3. toTeaser(report) -> render email -> send via Resend, rate-limited
 *  4. dedupe so the same founder doesn't get emailed twice
 */
async function main() {
  console.log("TODO: wire up sources -> runScan -> email -> send");
}

main();

// keep imports referenced so this compiles before the TODOs are filled in
void runScan;
void toTeaser;
