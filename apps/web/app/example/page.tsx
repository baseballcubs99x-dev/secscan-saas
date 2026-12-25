import Link from "next/link";
import type { Finding } from "@secscan/shared/types";
import { FindingCard, SeverityCountRow } from "../../components/report";
import { color, contentWidth } from "../../lib/theme";

export const metadata = {
  title: "Example report — SecScan",
  description: "A real SecScan report, in full, for a made-up site.",
};

// Not a real scan — made up so visitors can see the full report before paying for one.
const EXAMPLE_FINDINGS: Finding[] = [
  {
    id: "example:exposed_secret:1",
    category: "exposed_secret",
    severity: "critical",
    title: "Your database's master key is public",
    detail:
      "Anyone who opens your site can copy this key, then read, change or delete all your data.",
    location: "/assets/index.js",
    fixPrompt:
      "Our Supabase service_role key is in browser code.\n1. Tell me how to replace the key in Supabase, so the old one stops working.\n2. Move every query that uses it into server code that checks who the user is.\n3. In the browser, use only the publishable key, with Row Level Security on.\n4. Rebuild, then check that neither key is in the browser files.",
  },
  {
    id: "example:exposed_secret:2",
    category: "exposed_secret",
    severity: "critical",
    title: "Anyone can run up your OpenAI bill",
    detail: "This key is in code every visitor downloads. Anyone can use it, and you pay for it.",
    location: "/assets/chat.js",
    fixPrompt:
      "Our OpenAI key is in browser code.\n1. Tell me how to replace the key in the OpenAI dashboard.\n2. Move the OpenAI call into a server route.\n3. Have the browser call that route instead.\n4. Rebuild, then check that neither key is in the browser files.",
  },
  {
    id: "example:exposed_secret:3",
    category: "exposed_secret",
    severity: "medium",
    title: "This might be a secret",
    detail: "It could be a private key or a harmless public ID, so check it before you change anything.",
    location: "/assets/vendor.js",
    fixPrompt:
      "A random-looking value is in our browser code.\n1. Find it and tell me what it's for.\n2. If it's meant to be public, leave it alone.\n3. If it's secret, tell me which service it's from so I can replace it, then move it to the server.",
  },
];

export default function ExamplePage() {
  const counts = { critical: 2, high: 0, medium: 1, low: 0 };

  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
      <p style={{ color: color.soft, fontSize: 16 }}>Example report — not a real site</p>
      <h1 style={{ fontSize: "clamp(36px,5vw,52px)", margin: "8px 0 14px", letterSpacing: "-0.02em" }}>
        3 problems found
      </h1>
      <p style={{ color: color.soft, fontSize: 18 }}>
        This is what a full SecScan report looks like — every finding unlocked, nothing blurred.
      </p>

      <SeverityCountRow counts={counts} />

      {EXAMPLE_FINDINGS.map((finding, i) => (
        <FindingCard
          key={finding.id}
          finding={finding}
          index={i}
          unlocked
          highlightTitle={i === 0}
        />
      ))}

      <p style={{ marginTop: 32, fontSize: 17 }}>
        <Link href="/">← Scan your own site</Link>
      </p>
    </main>
  );
}
