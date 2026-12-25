"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseBrowser } from "../lib/supabaseBrowser";
import { Accordion } from "../components/Accordion";
import { TerminalWindow } from "../components/Terminal";
import { color, marketingWidth, inputStyle, radius, monoStack } from "../lib/theme";

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export default function Home() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    // Signing in is never required to scan — this just lets a signed-in
    // founder find this scan again later on /account.
    try {
      const supabase = getSupabaseBrowser();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;

      const res = await fetch("/api/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ url: normalizeUrl(url) }),
      });
      const data = await res.json();

      if (data.id) {
        router.push(`/scan/${data.id}`);
      } else {
        setError(data.error ?? "Something went wrong");
      }
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <div
        style={{
          maxWidth: marketingWidth,
          margin: "0 auto",
          padding: "24px 24px 0",
          display: "grid",
          gridTemplateColumns: "minmax(0,1.08fr) minmax(0,1fr)",
          gap: 64,
          alignItems: "center",
        }}
        className="hero"
      >
        <div className="hero-reveal">
          <h1
            style={{
              fontSize: "clamp(38px,5.6vw,60px)",
              lineHeight: 1.05,
              letterSpacing: "-0.035em",
              fontWeight: 650,
            }}
          >
            Is your AI-built app leaking secrets?
          </h1>
          <p
            style={{
              fontSize: 20,
              color: color.soft,
              margin: "22px 0 30px",
              maxWidth: "33em",
              lineHeight: 1.5,
            }}
          >
            Paste your URL. We check your site&apos;s public code for exposed API keys and other
            secrets in about 15 seconds.
          </p>
          <form
            onSubmit={handleSubmit}
            style={{
              display: "flex",
              gap: 6,
              background: color.bg,
              border: `1px solid ${color.edge}`,
              borderRadius: radius.lg,
              padding: 6,
            }}
            className="scan-form"
          >
            <input
              type="text"
              required
              placeholder="your-app.com"
              aria-label="Your website link"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              style={{ ...inputStyle, border: "none" }}
            />
            <button
              type="submit"
              disabled={loading}
              className="btn-primary"
              style={{
                minHeight: 52,
                padding: "0 24px",
                fontSize: 16,
                fontWeight: 600,
                background: color.ink,
                color: color.bg,
                border: "none",
                borderRadius: radius.sm,
                cursor: loading ? "default" : "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 10,
                whiteSpace: "nowrap",
              }}
            >
              {loading ? (
                <span style={{ fontFamily: monoStack, fontSize: 15 }}>
                  scanning<span className="secscan-cursor" aria-hidden>▍</span>
                </span>
              ) : (
                "Check my site"
              )}
            </button>
          </form>
          <p style={{ marginTop: 14, fontSize: 15, color: color.soft }}>
            Free, no signup. Full report $29, one time, only if we find something.{" "}
            <Link href="/example">See an example report</Link>
          </p>
          {error && (
            <p role="alert" style={{ color: "#B42318", marginTop: 12 }}>
              {error}
            </p>
          )}

          <ul
            style={{
              marginTop: 32,
              listStyle: "none",
              padding: 0,
              color: color.soft,
              fontSize: 15,
              display: "grid",
              gap: 10,
            }}
          >
            {[
              "We never log in to your site or try your passwords.",
              "We never store the key itself — only that it's exposed.",
              "We never show you, or anyone else, the full key.",
            ].map((line) => (
              <li key={line} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  style={{ flex: "none", marginTop: 3 }}
                >
                  <path
                    d="M3 8.5l3 3 7-7"
                    stroke={color.ink}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {line}
              </li>
            ))}
          </ul>
        </div>

        <div
          className="hero-reveal hero-reveal-delay"
          style={{ position: "relative", padding: 14 }}
        >
          {/* A scan reticle, not decoration: it frames the one place on the
              page that shows what a scan actually finds. */}
          {(["tl", "tr", "bl", "br"] as const).map((corner) => (
            <span key={corner} aria-hidden className={`reticle reticle-${corner}`} />
          ))}
          <Link
            href="/example"
            style={{
              textDecoration: "none",
              color: "inherit",
              border: `1px solid ${color.line}`,
              borderRadius: radius.lg,
              boxShadow: "0 24px 60px -24px rgba(28,25,23,0.22)",
              display: "block",
            }}
            className="scan-card"
          >
          <div style={{ padding: "22px 24px", borderBottom: `1px solid ${color.line}` }}>
            <p style={{ fontSize: 15, color: color.soft }}>Example report, not a real site</p>
            <h3 style={{ fontSize: 24, marginTop: 2 }}>3 problems found</h3>
          </div>
          <div style={{ padding: "22px 24px" }}>
            <span
              style={{
                display: "inline-block",
                fontSize: 14,
                fontWeight: 600,
                padding: "3px 10px",
                borderRadius: radius.sm,
                color: "#fff",
                background: "#B42318",
              }}
            >
              Critical
            </span>
            <h3 style={{ margin: "12px 0 6px" }}>Your database&apos;s master key is public</h3>
            <p style={{ color: color.soft, fontSize: 15 }}>
              Anyone who opens your site can copy it, then read, change or delete all your data.
            </p>
            <p style={{ marginTop: 16, fontSize: 15 }}>
              <b>Fix:</b> replace the key, then move it to your server. The report includes a
              prompt to paste into your AI tool.
            </p>
          </div>
          </Link>
        </div>
      </div>

      <div style={{ background: color.ink, color: "#fff", padding: "88px 0", marginTop: 72 }}>
        <div style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "0 24px" }}>
          <h2
            style={{
              fontSize: "clamp(28px,3.4vw,40px)",
              lineHeight: 1.12,
              letterSpacing: "-0.025em",
              fontWeight: 650,
            }}
          >
            One exposed key can hand over your whole app
          </h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 56,
              marginTop: 44,
            }}
            className="before-after"
          >
            <div>
              <h3 style={{ fontSize: 19, fontWeight: 600 }}>Before — example</h3>
              <p style={{ color: "#CFCFCF", fontSize: 18, marginTop: 10 }}>
                The key sits in code every visitor downloads. Anyone can copy it and use your
                account.
              </p>
              <div style={{ marginTop: 18 }}>
                <TerminalWindow label="chat.js" dark>
                  <pre
                    style={{
                      margin: 0,
                      background: "#1A1A1A",
                      padding: 18,
                      lineHeight: 1.6,
                      fontSize: 14.5,
                      fontFamily: monoStack,
                      whiteSpace: "pre-wrap",
                    }}
                  >{`// in the visitor's browser
const key = "sk-•••••••••••••"
callOpenAI(key, message)`}</pre>
                </TerminalWindow>
              </div>
            </div>
            <div>
              <h3 style={{ fontSize: 19, fontWeight: 600 }}>After — example</h3>
              <p style={{ color: "#CFCFCF", fontSize: 18, marginTop: 10 }}>
                The key lives on your server, and the old one no longer works.
              </p>
              <div style={{ marginTop: 18 }}>
                <TerminalWindow label="api/chat.ts" dark>
                  <pre
                    style={{
                      margin: 0,
                      background: "#1A1A1A",
                      padding: 18,
                      lineHeight: 1.6,
                      fontSize: 14.5,
                      fontFamily: monoStack,
                      whiteSpace: "pre-wrap",
                    }}
                  >{`// in the visitor's browser
fetch("/api/chat", { body: message })
// the key never leaves your server`}</pre>
                </TerminalWindow>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        id="pricing"
        style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "96px 24px" }}
      >
        <h2
          style={{
            fontSize: "clamp(28px,3.4vw,40px)",
            lineHeight: 1.12,
            letterSpacing: "-0.025em",
            fontWeight: 650,
          }}
        >
          Check for free. Pay only for the fixes.
        </h2>
        <div
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginTop: 40 }}
          className="price-grid"
        >
          <div
            style={{
              padding: 32,
              border: `1px solid ${color.line}`,
              borderRadius: radius.lg,
            }}
          >
            <h3 style={{ fontSize: 19, fontWeight: 600 }}>Free check</h3>
            <strong
              style={{
                display: "block",
                fontSize: 48,
                letterSpacing: "-0.03em",
                lineHeight: 1,
                margin: "14px 0 18px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              $0
            </strong>
            <ul style={{ paddingLeft: 20, lineHeight: 1.9 }}>
              <li>Looks for exposed keys in your public code</li>
              <li>How many problems, and how serious</li>
              <li>Results saved to your account, if you sign in</li>
            </ul>
          </div>
          <div
            style={{
              padding: 32,
              border: `1px solid ${color.line}`,
              borderTop: `3px solid ${color.ink}`,
              borderRadius: radius.lg,
            }}
          >
            <h3 style={{ fontSize: 19, fontWeight: 600 }}>Full report</h3>
            <strong
              style={{
                display: "block",
                fontSize: 48,
                letterSpacing: "-0.03em",
                lineHeight: 1,
                margin: "14px 0 18px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              $29
            </strong>
            <ul style={{ paddingLeft: 20, lineHeight: 1.9 }}>
              <li>What each problem is and where it is</li>
              <li>A fix prompt to paste into your AI tool</li>
              <li>One payment, not a subscription</li>
            </ul>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "0 24px 96px" }}>
        <h2
          style={{
            fontSize: "clamp(28px,3.4vw,40px)",
            lineHeight: 1.12,
            letterSpacing: "-0.025em",
            fontWeight: 650,
          }}
        >
          Questions
        </h2>
        <div style={{ marginTop: 32, maxWidth: 720 }}>
          <Accordion items={FAQ} />
        </div>
      </div>

      <style>{`
        @keyframes secscan-blink { 50% { opacity: 0; } }
        .secscan-cursor { animation: secscan-blink 1s step-end infinite; }
        @keyframes secscan-reveal {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .hero-reveal {
          animation: secscan-reveal 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        .hero-reveal-delay { animation-delay: 0.1s; }
        @media (prefers-reduced-motion: reduce) {
          .hero-reveal { animation: none; }
        }
        .reticle {
          position: absolute;
          width: 18px;
          height: 18px;
          border: 2px solid #0A0A0A;
          opacity: 0.35;
        }
        .reticle-tl { top: 0; left: 0; border-right: none; border-bottom: none; }
        .reticle-tr { top: 0; right: 0; border-left: none; border-bottom: none; }
        .reticle-bl { bottom: 0; left: 0; border-right: none; border-top: none; }
        .reticle-br { bottom: 0; right: 0; border-left: none; border-top: none; }
        @media (max-width: 860px) {
          .hero { grid-template-columns: minmax(0,1fr) !important; gap: 40px !important; }
          .before-after { gap: 32px !important; }
        }
        @media (max-width: 640px) {
          .price-grid { grid-template-columns: minmax(0,1fr) !important; }
          .before-after { grid-template-columns: minmax(0,1fr) !important; }
          .scan-form { flex-direction: column; }
        }
      `}</style>
    </main>
  );
}

const FAQ = [
  {
    q: "Is it safe for my site?",
    a: "Yes. The free check only reads what any visitor's browser could already see — your public pages and the scripts they load. It never logs in, and it never tries to break anything.",
  },
  {
    q: "What does the free check miss?",
    a: "Today it only looks for exposed API keys and secrets in your site's public code. It doesn't check your database rules, your API routes, or your login — those are on the roadmap.",
  },
  {
    q: "What if you find nothing?",
    a: "You'll see \"No exposed keys found\", plus exactly what we checked and when, so you know what the result does and doesn't cover. We never tell you a site is \"secure\" — only what we did and didn't find.",
  },
  {
    q: "An AI tool like Lovable already scans my app — why use this?",
    a: "Those tools check your code as you write it. SecScan checks what actually shipped — the files a real visitor's browser downloads — which can differ from what you meant to publish.",
  },
];
