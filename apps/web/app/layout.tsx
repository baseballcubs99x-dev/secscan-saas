import type { ReactNode } from "react";
import Link from "next/link";

// A nonce-based CSP (middleware.ts) needs Next to tag its own injected
// <script> tags with a per-request nonce, which only happens for
// dynamically rendered pages — a statically prerendered page is built once
// and can't know the nonce for whoever requests it later.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "SecScan — find what your AI-built app is leaking",
  description: "Paste a URL, get a severity-ranked security report in 15 seconds.",
};

const fontStack =
  'ui-sans-serif, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          background: "#0b0d12",
          color: "#e8eaed",
          fontFamily: fontStack,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header
          style={{
            padding: "20px 24px",
            borderBottom: "1px solid #1c1f28",
          }}
        >
          <Link
            href="/"
            style={{
              color: "#e8eaed",
              textDecoration: "none",
              fontWeight: 700,
              fontSize: 18,
              letterSpacing: "-0.01em",
            }}
          >
            🔒 SecScan
          </Link>
        </header>
        <div style={{ flex: 1 }}>{children}</div>
        <footer
          style={{
            padding: "24px",
            borderTop: "1px solid #1c1f28",
            textAlign: "center",
            fontSize: 13,
            opacity: 0.6,
          }}
        >
          The free scan only reads what any visitor's browser can see. We never store the secrets
          we find.
        </footer>
        <style>{`
          a, .btn-link {
            transition: color 0.15s ease, opacity 0.15s ease;
          }
          a:hover, .btn-link:hover {
            opacity: 0.8;
          }
          a:focus-visible, button:focus-visible, input:focus-visible {
            outline: 2px solid #4c7cf2;
            outline-offset: 2px;
          }
          .btn-primary {
            transition: background 0.15s ease, transform 0.05s ease;
          }
          .btn-primary:hover:not(:disabled) {
            background: #628bf5;
          }
          .btn-primary:active:not(:disabled) {
            transform: translateY(1px);
          }
          .btn-primary:disabled {
            opacity: 0.7;
            cursor: default;
          }
          .scan-card {
            transition: border-color 0.15s ease, background 0.15s ease;
          }
          .scan-card:hover, .scan-card:focus-visible {
            border-color: #4c7cf2 !important;
            background: #11141c;
          }
        `}</style>
      </body>
    </html>
  );
}
