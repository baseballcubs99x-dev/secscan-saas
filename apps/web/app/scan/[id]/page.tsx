import { notFound } from "next/navigation";
import Link from "next/link";
import { getScan } from "../../../lib/store";
import { toTeaser } from "@secscan/shared/types";
import UnlockButton from "./UnlockButton";
import FullReport from "./FullReport";
import { severityColor } from "../../../lib/theme";

const SCAN_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ScanResultsPage({ params }: { params: { id: string } }) {
  // A malformed id isn't a scan link. Any other failure must not look like one:
  // a customer would think the report they paid for is gone.
  if (!SCAN_ID.test(params.id)) return notFound();
  const record = await getScan(params.id);
  if (!record) return notFound();

  const { report, unlocked } = record;
  const teaser = toTeaser(report);

  return (
    <main style={{ maxWidth: 720, margin: "60px auto", fontFamily: "sans-serif" }}>
      <p style={{ opacity: 0.6, marginBottom: 4 }}>Scan results for</p>
      <h1 style={{ marginTop: 0, wordBreak: "break-all" }}>{report.url}</h1>

      <div
        style={{
          padding: 20,
          border: "1px solid #2a2d35",
          borderRadius: 12,
          marginTop: 24,
        }}
      >
        <h2 style={{ marginTop: 0 }}>
          {teaser.summary.totalFindings} issue
          {teaser.summary.totalFindings === 1 ? "" : "s"} found
        </h2>
        <p style={{ opacity: 0.8 }}>
          Highest severity:{" "}
          <strong style={{ color: severityColor[teaser.summary.highestSeverity ?? ""] }}>
            {teaser.summary.highestSeverity ?? "none"}
          </strong>
        </p>
        <ul>
          {Object.entries(teaser.summary.categoryCounts)
            .filter(([, count]) => count > 0)
            .map(([category, count]) => (
              <li key={category}>
                {category.replace(/_/g, " ")}: {count}
              </li>
            ))}
        </ul>
        {teaser.summary.totalFindings === 0 && (
          <p style={{ opacity: 0.8 }}>
            We looked for secret keys in the site's public code. This scan doesn't test the
            database, API routes or logins.
          </p>
        )}
      </div>

      {teaser.coverage?.complete === false && (
        <p
          style={{
            padding: 16,
            border: "1px solid #ffc542",
            borderRadius: 8,
            marginTop: 16,
          }}
        >
          <strong style={{ color: "#ffc542" }}>Partial scan.</strong> We couldn't check everything on
          this site, so there may be problems this report doesn't show.
        </p>
      )}

      {unlocked ? (
        // Paid, but detail/fixPrompt (and even title/id) aren't in this
        // page's HTML: they're fetched client-side only once ownership is
        // proven too (see lib/reportAccess.ts) — payment alone must never
        // reveal a site's exposed keys and secrets, or even what kind of
        // finding exists, to whoever happened to pay for the scan. Until
        // then FullReport renders the exact same kind of placeholder as
        // the locked view below.
        <FullReport scanId={params.id} url={report.url} severities={report.findings.map((f) => f.severity)} />
      ) : (
        <div style={{ marginTop: 24 }}>
          {report.findings.map((finding, index) => (
            <div
              key={index}
              style={{
                padding: 16,
                border: "1px solid #2a2d35",
                borderRadius: 8,
                marginBottom: 12,
              }}
            >
              <strong style={{ color: severityColor[finding.severity] }}>
                [{finding.severity.toUpperCase()}]
              </strong>{" "}
              {/* The real title, detail and fixPrompt never reach this page's
                  HTML when locked — a blurred version of the real text is
                  still readable via view-source or by disabling CSS, which a
                  security product can't afford. This placeholder carries no
                  information about what was actually found. */}
              <span style={{ filter: "blur(6px)", userSelect: "none" }}>
                Unlock the full report to see this finding's title and the exact fix.
              </span>
            </div>
          ))}
        </div>
      )}

      {!unlocked && report.findings.length > 0 && (
        <>
          <p style={{ opacity: 0.6, fontSize: 14, marginTop: 12 }}>
            After paying, you'll need to prove you own this site (a quick tag, file or DNS
            record — most people just paste a ready-made prompt into their AI tool) before the
            full report unlocks. That's so a stranger can't pay to read another site's exposed
            keys and secrets.
          </p>
          <UnlockButton scanId={params.id} />
        </>
      )}

      <p style={{ marginTop: 32 }}>
        <Link href="/" style={{ color: "#8ab4f8" }}>
          ← Scan another site
        </Link>
      </p>
    </main>
  );
}
