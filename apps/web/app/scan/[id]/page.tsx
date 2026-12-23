import { notFound } from "next/navigation";
import Link from "next/link";
import { getScan } from "../../../lib/store";
import { toTeaser } from "@secscan/shared/types";
import UnlockButton from "./UnlockButton";
import { severityColor } from "../../../lib/theme";

export default async function ScanResultsPage({ params }: { params: { id: string } }) {
  // A malformed id (not a valid scan link) should look like "not found," not
  // crash to a raw error page — a stack trace is the last thing a visitor
  // should see on a security product.
  let record;
  try {
    record = await getScan(params.id);
  } catch {
    return notFound();
  }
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
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
          }}
        >
          <span aria-hidden>⚠️</span>
          <span>
            <strong style={{ color: "#ffc542" }}>Partial scan.</strong> We couldn't check everything
            on this site, so there may be problems this report doesn't show.
          </span>
        </p>
      )}

      <div style={{ marginTop: 24 }}>
        {report.findings.map((finding) => (
          <div
            key={finding.id}
            style={{
              padding: 16,
              border: "1px solid #2a2d35",
              borderRadius: 8,
              marginBottom: 12,
              filter: unlocked ? "none" : "blur(6px)",
              userSelect: unlocked ? "auto" : "none",
              pointerEvents: unlocked ? "auto" : "none",
            }}
          >
            <strong style={{ color: severityColor[finding.severity] }}>
              [{finding.severity.toUpperCase()}]
            </strong>{" "}
            {finding.title}
            {unlocked && (
              <>
                <p style={{ opacity: 0.8, marginTop: 8 }}>{finding.detail}</p>
                <pre
                  style={{
                    background: "#161922",
                    padding: 12,
                    borderRadius: 6,
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {finding.fixPrompt}
                </pre>
              </>
            )}
          </div>
        ))}
      </div>

      {!unlocked && report.findings.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <p style={{ opacity: 0.8, marginBottom: 12 }}>
            $29, one time, unlocks every finding above in full — exactly what's exposed, where, and
            a ready-to-use fix prompt for each one you can hand to your coding tool or engineer.
          </p>
          <UnlockButton scanId={params.id} />
        </div>
      )}

      <p style={{ marginTop: 32 }}>
        <Link href="/" style={{ color: "#8ab4f8" }}>
          ← Scan another site
        </Link>
      </p>
    </main>
  );
}
