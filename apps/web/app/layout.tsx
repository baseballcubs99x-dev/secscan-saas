import type { ReactNode } from "react";
import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import Link from "next/link";
import { LogoLockup } from "../components/Logo";
import { color, fontStack, marketingWidth } from "../lib/theme";

// Downloaded when the site is built and served from our own domain, so a
// visitor's browser never contacts Google and a strict security policy allows it.
const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono" });

// A nonce-based CSP (middleware.ts) needs Next to tag its own injected
// <script> tags with a per-request nonce, which only happens for
// dynamically rendered pages — a statically prerendered page is built once
// and can't know the nonce for whoever requests it later.
export const dynamic = "force-dynamic";

export const metadata = {
  title: "SecScan — find what your AI-built app is leaking",
  description: "Paste a URL, get a severity-ranked security report in 15 seconds.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body
        style={{
          margin: 0,
          background: color.bg,
          color: color.ink,
          fontFamily: fontStack,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <header style={{ borderBottom: `1px solid ${color.line}` }}>
          <div
            style={{
              maxWidth: marketingWidth,
              margin: "0 auto",
              padding: "0 24px",
              display: "flex",
              alignItems: "center",
              gap: 28,
              height: 76,
            }}
          >
            <Link href="/" style={{ textDecoration: "none", marginRight: "auto" }}>
              <LogoLockup />
            </Link>
            <nav style={{ display: "flex", gap: 26 }}>
              <Link href="/example" className="nav-link">
                Example report
              </Link>
              <Link href="/#pricing" className="nav-link">
                Pricing
              </Link>
              <Link href="/account" className="nav-link">
                Sign in
              </Link>
            </nav>
          </div>
        </header>
        <div style={{ flex: 1 }}>{children}</div>
        <footer style={{ borderTop: `1px solid ${color.line}`, padding: "36px 24px" }}>
          <div
            style={{
              maxWidth: marketingWidth,
              margin: "0 auto",
              display: "flex",
              flexWrap: "wrap",
              gap: "16px 40px",
              justifyContent: "space-between",
            }}
          >
            <p style={{ maxWidth: "34em", fontSize: 15, color: color.soft, margin: 0 }}>
              The free scan only reads what any visitor's browser can see. We never store the
              secrets we find.
            </p>
            <nav style={{ display: "flex", flexWrap: "wrap", gap: "4px 22px" }}>
              <a href="mailto:hello@secscan.dev" className="nav-link" style={{ fontSize: 15 }}>
                Contact
              </a>
              <Link href="/privacy" className="nav-link" style={{ fontSize: 15 }}>
                Privacy
              </Link>
              <Link href="/terms" className="nav-link" style={{ fontSize: 15 }}>
                Terms
              </Link>
            </nav>
          </div>
        </footer>
        <style>{`
          * { box-sizing: border-box; }
          h1, h2, h3, p { margin: 0; }
          button, input { font-family: inherit; }
          a { color: #0A0A0A; }
          .nav-link { color: #0A0A0A; text-decoration: none; font-size: 16px; font-weight: 500; }
          .nav-link:hover { text-decoration: underline; }
          a:focus-visible, button:focus-visible, input:focus-visible {
            outline: 2px solid #0A0A0A;
            outline-offset: 2px;
          }
          .btn-primary {
            transition: background 0.15s ease, transform 0.05s ease;
          }
          .btn-primary:hover:not(:disabled) {
            background: #262626;
          }
          .btn-primary:active:not(:disabled) {
            transform: translateY(1px);
          }
          .btn-primary:disabled {
            opacity: 0.6;
            cursor: default;
          }
          .scan-card, .finding-card {
            transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
          }
          .scan-card:hover, .scan-card:focus-visible {
            border-color: #0A0A0A !important;
            box-shadow: 0 16px 32px -20px rgba(10,10,10,0.3);
            transform: translateY(-2px);
          }
          @media (max-width: 640px) {
            header nav a:not(:last-child) { display: none; }
          }
        `}</style>
      </body>
    </html>
  );
}
