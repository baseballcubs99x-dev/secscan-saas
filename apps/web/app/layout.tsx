import type { ReactNode } from "react";
import Link from "next/link";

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
          SecScan only reads what any visitor's browser can see — we never log in, touch your
          database, or store your site's secrets.
        </footer>
      </body>
    </html>
  );
}
