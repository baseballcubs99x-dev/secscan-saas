import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { siteUrl } from "../lib/site";

const title = "SecScan — find what your AI-built app is leaking";
const description =
  "Paste a URL, get a severity-ranked security report in 15 seconds.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title,
  description,
  openGraph: {
    title,
    description,
    url: siteUrl,
    siteName: "SecScan",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
  },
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
          SecScan only reads what any visitor's browser can see — we never log in, touch your
          database, or store your site's secrets.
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
