"use client";

import { useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseBrowser } from "../lib/supabaseBrowser";
import { Accordion } from "../components/Accordion";
import { marketingWidth, monoStack, fontStack, severityColor } from "../lib/theme";

/**
 * Homepage-only palette, per the design brief in
 * https://github.com/baseballcubs99x-dev/secscan-saas/pull/56 — deliberately
 * not folded into lib/theme.ts, which /scan, /account and /example still use.
 */
const brand = {
  ink: "#14191F",
  bg: "#FFFFFF",
  surface: "#F5F7F9",
  soft: "#485361",
  link: "#1749BC",
  warn: "#A32424",
  line: "#DADFE5",
};

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function validateUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return "Enter a website URL to check.";
  try {
    const parsed = new URL(normalizeUrl(trimmed));
    if (!parsed.hostname.includes(".")) {
      return "Enter a valid URL, like https://example.com.";
    }
  } catch {
    return "Enter a valid URL, like https://example.com.";
  }
  return null;
}

export default function Home() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const urlInputRef = useRef<HTMLInputElement>(null);

  function focusForm() {
    urlInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    urlInputRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validationError = validateUrl(url);
    if (validationError) {
      setError(validationError);
      return;
    }
    setLoading(true);
    setError(null);
    setStatus("Checking your site…");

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
        setStatus("Done. Opening your result.");
        router.push(`/scan/${data.id}`);
      } else {
        setStatus("");
        setError(data.error ?? "Something went wrong");
      }
    } catch {
      setStatus("");
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ fontFamily: fontStack, color: brand.ink }}>
      <div
        style={{
          maxWidth: marketingWidth,
          margin: "0 auto",
          padding: "40px 24px 0",
          display: "grid",
          gridTemplateColumns: "53fr 47fr",
          gap: 56,
          alignItems: "start",
        }}
        className="hero"
      >
        <div>
          <h1
            style={{
              fontSize: "clamp(32px,4.6vw,56px)",
              lineHeight: 1.04,
              letterSpacing: "-0.035em",
              fontWeight: 700,
              margin: 0,
            }}
          >
            Your app&apos;s code is public. Your API keys shouldn&apos;t be.
          </h1>
          <p
            style={{
              fontSize: 18,
              lineHeight: 1.5,
              color: brand.soft,
              margin: "20px 0 0",
              maxWidth: "36em",
            }}
          >
            Check the public pages and scripts your visitors receive. See how many potential
            issues we find and how serious they are.
          </p>

          <form onSubmit={handleSubmit} style={{ marginTop: 28 }} noValidate>
            <label
              htmlFor="scan-url"
              style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 6 }}
            >
              Your website URL
            </label>
            <div
              style={{
                display: "flex",
                gap: 8,
                border: `1px solid ${error ? brand.warn : "#A7B0BB"}`,
                borderRadius: 8,
                padding: 6,
              }}
              className="scan-form"
            >
              <input
                ref={urlInputRef}
                id="scan-url"
                type="text"
                required
                placeholder="https://example.com"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "scan-url-error" : undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  minHeight: 52,
                  padding: "0 14px",
                  fontSize: 16,
                  fontFamily: fontStack,
                  border: "none",
                  background: "transparent",
                  color: brand.ink,
                }}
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
                  background: brand.ink,
                  color: "#fff",
                  border: "none",
                  borderRadius: 6,
                  cursor: loading ? "default" : "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {loading ? "Checking…" : "Check my site"}
              </button>
            </div>
            {error && (
              <p id="scan-url-error" role="alert" style={{ color: brand.warn, marginTop: 10, fontSize: 14 }}>
                {error}
              </p>
            )}
            <p aria-live="polite" className="visually-hidden">
              {status}
            </p>
          </form>

          <p style={{ marginTop: 16, fontSize: 14, lineHeight: 1.45, color: brand.soft }}>
            Free without an account. If we find an issue, you can buy the full report for $29 if you
            can prove the site is yours.
          </p>
          <p style={{ marginTop: 6, fontSize: 14, lineHeight: 1.45, color: brand.soft }}>
            Only check sites you own or have permission to test.
          </p>
        </div>

        <div>
          <p
            style={{
              fontFamily: monoStack,
              fontSize: 13,
              color: brand.soft,
              margin: 0,
              letterSpacing: "0.01em",
            }}
          >
            example.com — example report
          </p>
          <p style={{ fontSize: 22, fontWeight: 700, margin: "10px 0 0" }}>1 potential issue</p>

          <div
            style={{
              marginTop: 22,
              paddingLeft: 16,
              borderLeft: `3px solid ${severityColor.high}`,
            }}
          >
            <p
              style={{
                fontSize: 13,
                fontWeight: 650,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                color: severityColor.high,
                margin: 0,
              }}
            >
              High severity
            </p>
            <p style={{ fontSize: 18, fontWeight: 600, margin: "6px 0 0" }}>
              Possible secret key in a public script
            </p>
            <p style={{ marginTop: 10, fontFamily: monoStack, fontSize: 14, color: brand.soft }}>
              demo.js
            </p>
            <p style={{ marginTop: 12, fontSize: 15, color: brand.soft }}>
              Visitors may be able to use a credential intended for your server.
            </p>
            <p style={{ marginTop: 10, fontSize: 15, color: brand.soft }}>
              <strong style={{ color: brand.ink }}>Full report adds</strong> — a suggested fix and
              a prompt for your coding assistant.
            </p>
          </div>
          <Link
            href="/example"
            style={{ display: "inline-block", marginTop: 20, fontSize: 15, color: brand.link }}
          >
            View example report
          </Link>
        </div>
      </div>

      <div style={{ background: brand.surface, padding: "80px 0", marginTop: 72 }}>
        <div style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "0 24px" }}>
          <h2
            style={{
              fontSize: "clamp(26px,3.2vw,36px)",
              lineHeight: 1.12,
              letterSpacing: "-0.025em",
              fontWeight: 700,
              margin: 0,
            }}
          >
            What changes after a fix?
          </h2>
          <p style={{ marginTop: 14, fontSize: 17, lineHeight: 1.5, color: brand.soft, maxWidth: "46em" }}>
            In the example above, a secret API key is visible to anyone who opens the page in a
            browser. After a fix, that same key lives only on your server — a visitor&apos;s
            browser never sees it.
          </p>
          <div style={{ marginTop: 40, maxWidth: "40em" }}>
            <DiffBlock label="chat.js" lines={DIFF_LINES} />
          </div>
        </div>
      </div>

      <div
        id="pricing"
        style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "88px 24px" }}
      >
        <h2
          style={{
            fontSize: "clamp(26px,3.2vw,36px)",
            lineHeight: 1.12,
            letterSpacing: "-0.025em",
            fontWeight: 700,
            margin: 0,
          }}
        >
          Free check. Optional $29 report.
        </h2>
        <div style={{ marginTop: 32, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <caption style={{ captionSide: "top", textAlign: "left", fontSize: 15, color: brand.soft, marginBottom: 12 }}>
              What the free check and the full report each include
            </caption>
            <thead>
              <tr>
                <th scope="col" style={thStyle}>
                  Included
                </th>
                <th scope="col" style={thStyle}>
                  Free check
                </th>
                <th scope="col" style={thStyle}>
                  Full report
                </th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Issue count and severity", "Yes", "Yes"],
                ["Explanation and location", "—", "Yes"],
                ["Suggested fix and AI prompt", "—", "Yes"],
                ["Who can see it", "Anyone with the link", "Only the site's proven owner"],
                ["Price", "Free", "$29 once"],
              ].map(([row, free, full]) => (
                <tr key={row}>
                  <th scope="row" style={thRowStyle}>
                    {row}
                  </th>
                  <td style={tdStyle}>{free}</td>
                  <td style={tdStyle}>{full}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p style={{ marginTop: 20, fontSize: 15, color: brand.soft }}>
          To open the full report, you sign in and prove the site is yours by adding a tag, file or
          DNS record. We give you the text to paste into your AI tool. You apply the fixes yourself.
        </p>
        <div style={{ marginTop: 20, display: "flex", gap: 24, alignItems: "center", flexWrap: "wrap" }}>
          <Link href="/example" style={{ fontSize: 15, color: brand.link }}>
            See the example report
          </Link>
          <button
            type="button"
            onClick={focusForm}
            style={{
              background: "none",
              border: `1px solid ${brand.ink}`,
              borderRadius: 6,
              padding: "10px 18px",
              fontSize: 15,
              fontWeight: 600,
              color: brand.ink,
              cursor: "pointer",
              fontFamily: fontStack,
            }}
          >
            Check my site
          </button>
        </div>
      </div>

      <div style={{ maxWidth: marketingWidth, margin: "0 auto", padding: "0 24px 96px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 48 }} className="faq-grid">
          <h2
            style={{
              fontSize: "clamp(24px,2.6vw,30px)",
              fontWeight: 700,
              letterSpacing: "-0.02em",
              margin: 0,
            }}
          >
            Common questions
          </h2>
          <div>
            <Accordion items={FAQ} />
          </div>
        </div>
      </div>

      <style>{`
        .visually-hidden {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        @media (max-width: 860px) {
          .hero { grid-template-columns: minmax(0,1fr) !important; gap: 36px !important; }
        }
        @media (max-width: 700px) {
          .faq-grid { grid-template-columns: minmax(0,1fr) !important; gap: 20px !important; }
        }
        @media (max-width: 640px) {
          .scan-form { flex-direction: column; }
        }
      `}</style>
    </main>
  );
}

const thStyle: CSSProperties = {
  textAlign: "left",
  padding: "10px 16px",
  borderBottom: "2px solid #DADFE5",
  fontSize: 14,
  fontWeight: 650,
};

const thRowStyle: CSSProperties = {
  textAlign: "left",
  padding: "10px 16px",
  borderBottom: "1px solid #DADFE5",
  fontWeight: 500,
  fontSize: 15,
};

const tdStyle: CSSProperties = {
  padding: "10px 16px",
  borderBottom: "1px solid #DADFE5",
  fontSize: 15,
};

type DiffLine = { type: "del" | "add" | "note"; code: string };

const DIFF_LINES: DiffLine[] = [
  { type: "del", code: 'const key = "sk-••••••••••••"; callOpenAI(key, message)' },
  { type: "add", code: 'fetch("/api/chat", { body: message })' },
  { type: "note", code: "// the key now lives on the server, in api/chat.ts — never sent to the browser" },
];

const diffLineStyle: Record<DiffLine["type"], CSSProperties> = {
  del: { background: "#FDECEC", color: "#7A271A" },
  add: { background: "#E7F6EC", color: "#14532D" },
  note: { color: "#485361" },
};

const diffMarker: Record<DiffLine["type"], string> = { del: "−", add: "+", note: " " };

function DiffBlock({ label, lines }: { label: string; lines: DiffLine[] }) {
  return (
    <div style={{ border: "1px solid #DADFE5", borderRadius: 8, overflow: "hidden" }}>
      <div
        style={{
          padding: "8px 14px",
          borderBottom: "1px solid #DADFE5",
          fontFamily: monoStack,
          fontSize: 13,
          color: "#485361",
        }}
      >
        {label}
      </div>
      <div style={{ fontFamily: monoStack, fontSize: 14, lineHeight: 1.8, padding: "6px 0" }}>
        {lines.map((line, i) => (
          <div key={i} style={{ ...diffLineStyle[line.type], padding: "1px 16px" }}>
            <span style={{ opacity: 0.55, marginRight: 14 }}>{diffMarker[line.type]}</span>
            {line.code}
          </div>
        ))}
      </div>
    </div>
  );
}

const FAQ = [
  {
    q: "What does the scan check?",
    a: "Today it reads the public pages and scripts your visitors' browsers download, looking for exposed API keys and other secrets. It doesn't check your database rules, your API routes, or your login — those are on the roadmap.",
  },
  {
    q: "What do you store?",
    a: "We never log in to your site or try your passwords. We never store the key itself, only that it's exposed and where. We save the result of every scan, so its link keeps working. If you're signed in when you scan, it's in your account too.",
  },
  {
    q: "What does an empty result mean?",
    a: "You'll see \"No exposed keys found\", plus exactly what we checked and when. We never tell you a site is \"secure\" — only what we did and didn't find, so you know the limits of the check.",
  },
  {
    q: "What does the $29 report include?",
    a: "What each problem is, where it is in your code, and a prompt you can paste into your AI coding tool to fix it. It's a one-time payment, not a subscription. You need to prove the site is yours to open it, so nobody can pay to read another site's exposed keys. You apply the changes yourself.",
  },
  {
    q: "An AI tool like Lovable already scans my app — why use this?",
    a: "Those tools check your code as you write it. SecScan checks what actually shipped — the files a real visitor's browser downloads — which can differ from what you meant to publish.",
  },
];
