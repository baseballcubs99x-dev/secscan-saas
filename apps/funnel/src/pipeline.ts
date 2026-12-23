import { toTeaser, type ScanReport } from "@secscan/shared/types";
import { renderEmail } from "./email";
import { RejectedError, type Ledger, type SendFn } from "./send";
import type { Launch } from "./sources/productHunt";

export type Outcome =
  | "emailed"
  | "no contact"
  | "opted out"
  | "already contacted"
  | "no findings"
  | "no findings, partial scan"
  | "hourly cap reached"
  | "failed";

export interface Result {
  launch: Launch;
  outcome: Outcome;
  error?: string;
}

export interface FunnelOptions {
  launches: Launch[];
  /** Looks up an address for launches that don't come with one. */
  findContact?: (url: string) => Promise<string | undefined>;
  scan: (url: string) => Promise<ScanReport>;
  reportLink: (report: ScanReport) => Promise<string>;
  send: SendFn;
  ledger: Ledger;
  maxPerHour: number;
  postalAddress: string;
}

export async function runFunnel(options: FunnelOptions): Promise<Result[]> {
  const results: Result[] = [];
  // One at a time, so the dedupe and hourly cap always see earlier sends.
  for (const launch of options.launches) {
    try {
      results.push({ launch, outcome: await processLaunch(launch, options) });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      results.push({ launch, outcome: "failed", error });
    }
  }
  return results;
}

async function processLaunch(launch: Launch, options: FunnelOptions): Promise<Outcome> {
  const { ledger } = options;

  // Cheap checks first: never visit or scan a site we aren't going to email about.
  if (ledger.hasContactedSite(launch.url)) return "already contacted";
  if (ledger.sentInLastHour() >= options.maxPerHour) return "hourly cap reached";
  const to = launch.contactEmail ?? (await options.findContact?.(launch.url));
  if (!to) return "no contact";
  if (ledger.hasOptedOut(to)) return "opted out";
  // Someone who asked us to check two apps gets both results.
  if (!launch.requested && ledger.hasContacted(to)) return "already contacted";

  const report = await options.scan(launch.url);
  if (report.summary.totalFindings === 0 && !launch.requested) {
    return report.coverage?.complete === false ? "no findings, partial scan" : "no findings";
  }

  const email = renderEmail({
    launchName: launch.name,
    requested: launch.requested,
    teaser: toTeaser(report),
    reportLink: await options.reportLink(report),
    postalAddress: options.postalAddress,
  });

  // The scan takes a while, and they may have opted out in the meantime.
  if (ledger.hasOptedOut(to)) return "opted out";

  // Record before sending: if we crash midway, we'd rather miss one founder
  // than email them twice.
  ledger.record(to, launch.url);
  try {
    await options.send(to, email);
  } catch (err) {
    if (err instanceof RejectedError) ledger.forget(to, launch.url);
    throw err;
  }
  return "emailed";
}
