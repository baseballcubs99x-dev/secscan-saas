import { notFound } from "next/navigation";
import Link from "next/link";
import { getScan } from "../../../lib/store";
import { toTeaser } from "@secscan/shared/types";
import UnlockButton from "./UnlockButton";
import SaveAccountPrompt from "./SaveAccountPrompt";
import { FindingCard, SeverityCountRow, CopyAllFixesButton } from "../../../components/report";
import { color, contentWidth, radius } from "../../../lib/theme";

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

      {unlocked && report.findings.length > 1 && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
          <CopyAllFixesButton findings={report.findings} />
        </div>
      )}

      <div>
        {report.findings.map((finding, index) => (
          <FindingCard
            key={unlocked ? finding.id : index}
            finding={finding}
            index={index}
            unlocked={unlocked}
          />
        ))}
      </div>

      {!unlocked && report.findings.length > 0 && (
        <div
          style={{
            background: color.ink,
            color: "#fff",
            borderRadius: radius.lg,
            padding: 34,
            marginTop: 28,
          }}
        >
          <h2 style={{ fontSize: "clamp(28px,3.4vw,32px)", letterSpacing: "-0.02em" }}>
            See what they are and how to fix them
          </h2>
          <p style={{ color: "#CFCFCF", margin: "12px 0 22px", fontSize: 17 }}>
            The exact problem, where it is, and a fix prompt for each one. $29, one time.
          </p>
          <UnlockButton scanId={params.id} />
        </div>
      )}

      {!unlocked && <SaveAccountPrompt />}

      <p style={{ marginTop: 32, fontSize: 17 }}>
        <Link href="/">← Scan another site</Link>
      </p>
    </main>
  );
}
