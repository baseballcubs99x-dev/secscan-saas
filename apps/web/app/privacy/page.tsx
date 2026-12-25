import { contentWidth, color } from "../../lib/theme";

export const metadata = { title: "Privacy — SecScan" };

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
      <h1 style={{ fontSize: 36, letterSpacing: "-0.02em" }}>Privacy</h1>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        A free scan reads only what any visitor&apos;s browser can see on the page you give us —
        the HTML and the scripts it loads. We don&apos;t log in, touch your database, or store any
        secret we find; we store the scan result (the URL, when it ran, and what it found) so you
        can come back to it.
      </p>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        If you create an account, we store your email through our authentication provider
        (Supabase) and use it only to sign you in and show you your own scans. If you buy a full
        report, payment is handled by Stripe — we never see or store your card details.
      </p>
      <p style={{ color: color.soft, fontSize: 18, lineHeight: 1.6, marginTop: 16 }}>
        Questions: <a href="mailto:hello@secscan.dev">hello@secscan.dev</a>.
      </p>
    </main>
  );
}
