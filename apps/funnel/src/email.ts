import type { FindingCategory, toTeaser } from "@secscan/shared/types";

export type Teaser = ReturnType<typeof toTeaser>;

export interface Email {
  subject: string;
  text: string;
}

export interface EmailInput {
  launchName: string;
  teaser: Teaser;
  reportLink: string;
  postalAddress: string;
}

const LABELS: Record<FindingCategory, [one: string, many: string]> = {
  exposed_secret: ["exposed secret", "exposed secrets"],
  database_exposure: ["database exposure", "database exposures"],
  missing_auth: ["route without authentication", "routes without authentication"],
  missing_rate_limit: ["route without rate limiting", "routes without rate limiting"],
  other: ["other issue", "other issues"],
};

/**
 * Renders the outreach email from the free-tier teaser: counts and categories
 * only. Never add finding titles, details or locations here.
 */
export function renderEmail({ launchName, teaser, reportLink, postalAddress }: EmailInput): Email {
  // Launch names come from public listings, so keep them to a single short line.
  const name = launchName.replace(/\s+/g, " ").trim().slice(0, 80);
  const { totalFindings, categoryCounts } = teaser.summary;
  const partial = teaser.coverage?.complete === false;
  const issues = `${totalFindings} possible security ${totalFindings === 1 ? "issue" : "issues"}`;

  const lines = (Object.keys(LABELS) as FindingCategory[])
    .filter((category) => categoryCounts[category] > 0)
    .map((category) => {
      const count = categoryCounts[category];
      return `  - ${count} ${LABELS[category][count === 1 ? 0 : 1]}`;
    });

  return {
    subject: `We found ${issues} on ${name}`,
    text: [
      "Hi,",
      "",
      `We saw the launch of ${name} and ran an automated check of ${teaser.url}. It found ${issues}:`,
      "",
      ...lines,
      ...(partial ? ["", "We could only read part of the site, so there may be more."] : []),
      "",
      "See the summary for your site:",
      reportLink,
      "",
      "We left the details out of this email on purpose, in case it gets forwarded.",
      "",
      "--",
      "This is a commercial email from SecScan.",
      'Reply "unsubscribe" and we won\'t email you again.',
      postalAddress,
    ].join("\n"),
  };
}
