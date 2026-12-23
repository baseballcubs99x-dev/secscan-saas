"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabaseBrowser } from "../lib/supabaseBrowser";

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
        body: JSON.stringify({ url }),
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
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "64px 24px 48px" }}>
      <p style={{ textAlign: "right", marginTop: -32 }}>
        <Link href="/account" style={{ color: "#8ab4f8" }}>
          Account
        </Link>
      </p>
      <h1>Is your AI-built app leaking secrets?</h1>
      <p style={{ opacity: 0.8 }}>
        Paste your URL. We'll check your site's public code for exposed API keys and other
        secrets in about 15 seconds. Free, no signup.
      </p>
      <form onSubmit={handleSubmit}>
        <input
          type="url"
          required
          placeholder="https://your-app.com"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={{
            width: "100%",
            padding: 12,
            fontSize: 16,
            borderRadius: 8,
            border: "1px solid #2a2d35",
            background: "#161922",
            color: "#e8eaed",
            boxSizing: "border-box",
          }}
        />
        <button
          type="submit"
          disabled={loading}
          style={{
            marginTop: 12,
            padding: "12px 24px",
            fontSize: 16,
            background: "#4c7cf2",
            color: "white",
            border: "none",
            borderRadius: 8,
            cursor: loading ? "default" : "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          {loading && (
            <span
              aria-hidden
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                border: "2px solid rgba(255,255,255,0.4)",
                borderTopColor: "#fff",
                animation: "secscan-spin 0.7s linear infinite",
              }}
            />
          )}
          {loading ? "Scanning your site…" : "Scan my site"}
        </button>
      </form>
      {error && (
        <p role="alert" style={{ color: "#ff4d4f" }}>
          {error}
        </p>
      )}

      <div
        style={{
          marginTop: 56,
          paddingTop: 32,
          borderTop: "1px solid #1c1f28",
        }}
      >
        <h2 style={{ fontSize: 15, textTransform: "uppercase", letterSpacing: "0.04em", opacity: 0.6 }}>
          What we check
        </h2>
        <ul style={{ opacity: 0.85, lineHeight: 1.8, paddingLeft: 20 }}>
          <li>API keys and secrets exposed in client-side code</li>
        </ul>
        {/* Only the active scan checks these. Move them up once customers can run one here. */}
        <p style={{ opacity: 0.6, fontSize: 14, marginBottom: 0 }}>
          Coming soon, for sites you prove you own:
        </p>
        <ul style={{ opacity: 0.6, fontSize: 14, lineHeight: 1.8, paddingLeft: 20, marginTop: 4 }}>
          <li>Database tables anyone can read</li>
          <li>API routes that return data without a login</li>
          <li>Login routes with no limit on attempts</li>
        </ul>
        <p style={{ opacity: 0.6, fontSize: 14 }}>
          The free scan only reads your site's public pages, the same way a visitor's browser
          would. If it finds something, the full report with exact fixes is $29.
        </p>
      </div>

      <style>{`
        @keyframes secscan-spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </main>
  );
}
