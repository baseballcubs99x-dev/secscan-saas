"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function Home() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const res = await fetch("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    setLoading(false);

    if (data.id) {
      router.push(`/scan/${data.id}`);
    } else {
      setError(data.error ?? "Something went wrong");
    }
  }

  return (
    <main style={{ maxWidth: 640, margin: "80px auto", fontFamily: "sans-serif" }}>
      <h1>Is your AI-built app leaking secrets?</h1>
      <p style={{ opacity: 0.8 }}>Paste your URL. We'll scan it in 15 seconds.</p>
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
            cursor: "pointer",
          }}
        >
          {loading ? "Scanning..." : "Scan my site"}
        </button>
      </form>
      {error && <p style={{ color: "#ff4d4f" }}>{error}</p>}
    </main>
  );
}
