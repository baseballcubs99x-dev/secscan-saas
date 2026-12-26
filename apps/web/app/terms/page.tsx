import { contentWidth, color } from "../../lib/theme";

export const metadata = { title: "Terms — SecScan" };

export default function TermsPage() {
  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
      <h1 style={{ fontSize: 36, letterSpacing: "-0.02em" }}>Terms</h1>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        Only scan a site you own or have permission to test. SecScan&apos;s free check reads
        public pages the same way a visitor&apos;s browser would; it doesn&apos;t log in, probe
        your database, or attempt to exploit anything it finds.
      </p>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        A full report is a one-time $29 payment for the scan it unlocks, not a subscription. To
        open it, you must sign in and prove you control the site. The
        report is informational: it tells you what we found and suggests a fix, but we can&apos;t
        guarantee it finds every problem or that fixing what it lists makes your site secure.
      </p>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        Questions: <a href="mailto:hello@secscan.dev">hello@secscan.dev</a>.
      </p>
    </main>
  );
}
