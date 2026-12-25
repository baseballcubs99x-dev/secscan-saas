import { notFound } from "next/navigation";
import Link from "next/link";
import { getScan } from "../../../lib/store";
import { toTeaser } from "@secscan/shared/types";
import UnlockButton from "./UnlockButton";
import SaveAccountPrompt from "./SaveAccountPrompt";
import FullReport from "./FullReport";
import { SeverityCountRow } from "../../../components/report";
import { color, contentWidth, radius, severityColor } from "../../../lib/theme";

const SCAN_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function ScanResultsPage({ params }: { params: { id: string } }) {
  // A malformed id isn't a scan link. Any other failure must not look like one:
  // a customer would think the report they paid for is gone.
  if (!SCAN_ID.test(params.id)) return notFound();
  const record = await getScan(params.id);
  if (!record) return notFound();

  const { report, unlocked } = record;
  const teaser = toTeaser(report);
  const counts: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of report.findings) counts[f.severity] = (counts[f.severity] ?? 0) + 1;

  if (teaser.summary.totalFindings === 0) {
    return (
      <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
        <p style={{ color: color.soft, fontSize: 16, wordBreak: "break-all" }}>{report.url}</p>
        <h1 style={{ fontSize: "clamp(36px,5vw,52px)", margin: "8px 0 14px", letterSpacing: "-0.02em" }}>
          No exposed keys found
        </h1>
        <p style={{ color: color.soft, fontSize: 18 }}>
          We read{" "}
          {teaser.coverage ? (
            <>
              {teaser.coverage.pagesChecked} page{teaser.coverage.pagesChecked === 1 ? "" : "s"} and{" "}
              {teaser.coverage.scriptsChecked} script
              {teaser.coverage.scriptsChecked === 1 ? "" : "s"}
            </>
          ) : (
            "your site's public pages"
          )}{" "}
          on {new Date(report.scannedAt).toLocaleDateString(undefined, { dateStyle: "long" })}.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 16,
            marginTop: 28,
          }}
          className="coverage-grid"
        >
          <div style={{ padding: 26, border: `1px solid ${color.line}`, borderRadius: radius.lg }}>
            <h3 style={{ fontSize: 19, fontWeight: 600 }}>What we checked</h3>
            <ul style={{ paddingLeft: 20, marginTop: 10, lineHeight: 1.8 }}>
              <li>Your public pages</li>
              <li>The scripts your visitors download</li>
            </ul>
          </div>
          <div style={{ padding: 26, border: `1px solid ${color.line}`, borderRadius: radius.lg }}>
            <h3 style={{ fontSize: 19, fontWeight: 600 }}>What we didn&apos;t check</h3>
            <ul style={{ paddingLeft: 20, marginTop: 10, lineHeight: 1.8 }}>
              <li>Your database rules</li>
              <li>Your API routes</li>
              <li>Your login</li>
            </ul>
          </div>
        </div>

        {teaser.coverage?.complete === false && (
          <p
            style={{
              padding: 16,
              border: `1px solid ${color.line}`,
              borderRadius: radius.sm,
              marginTop: 24,
              color: color.soft,
            }}
          >
            <strong style={{ color: color.ink }}>Partial scan.</strong> We couldn&apos;t check
            everything on this site, so there may be problems this report doesn&apos;t show.
          </p>
        )}

        <p style={{ marginTop: 28, fontSize: 17 }}>New code can add new leaks, so check again after big changes.</p>

        <SaveAccountPrompt />

        <p style={{ marginTop: 32, fontSize: 17 }}>
          <Link href="/">← Check another site</Link>
        </p>

        <style>{`
          @media (max-width: 640px) { .coverage-grid { grid-template-columns: minmax(0,1fr) !important; } }
        `}</style>
      </main>
    );
  }

  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
      <p style={{ color: color.soft, fontSize: 16, wordBreak: "break-all" }}>{report.url}</p>
      <h1 style={{ fontSize: "clamp(36px,5vw,52px)", margin: "8px 0 14px", letterSpacing: "-0.02em" }}>
        {teaser.summary.totalFindings} problem{teaser.summary.totalFindings === 1 ? "" : "s"} found
      </h1>
      <p style={{ color: color.soft, fontSize: 18 }}>
        {counts.critical > 0
          ? `${counts.critical} ${counts.critical === 1 ? "is" : "are"} critical, so fix ${
              counts.critical === 1 ? "that" : "those"
            } today.`
          : "Start at the top."}
      </p>

      <SeverityCountRow counts={counts} />

      {teaser.coverage?.complete === false && (
        <p
          style={{
            padding: 16,
            border: `1px solid ${color.line}`,
            borderRadius: radius.sm,
            marginBottom: 16,
            color: color.soft,
          }}
        >
          <strong style={{ color: color.ink }}>Partial scan.</strong> We couldn&apos;t check
          everything on this site, so there may be problems this report doesn&apos;t show.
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
                border: `1px solid ${color.line}`,
                borderRadius: radius.sm,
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
              <span style={{ filter: "blur(6px)", userSelect: "none", color: color.soft }}>
                Unlock the full report to see this finding's title and the exact fix.
              </span>
            </div>
          ))}
        </div>
      )}

      {!unlocked && report.findings.length > 0 && (
        <>
          <p style={{ color: color.soft, fontSize: 14, marginTop: 12 }}>
            After paying, you'll need to prove you own this site (a quick tag, file or DNS
            record — most people just paste a ready-made prompt into their AI tool) before the
            full report unlocks. That's so a stranger can't pay to read another site's exposed
            keys and secrets.
          </p>
          <UnlockButton scanId={params.id} />
        </>
      )}

      {!unlocked && <SaveAccountPrompt />}

      <p style={{ marginTop: 32, fontSize: 17 }}>
        <Link href="/">← Scan another site</Link>
      </p>
    </main>
  );
}
