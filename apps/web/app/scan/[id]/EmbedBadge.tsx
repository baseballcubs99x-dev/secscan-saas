"use client";

import { useState } from "react";

export default function EmbedBadge({ scanId }: { scanId: string }) {
  const [copied, setCopied] = useState(false);

  function snippet() {
    const origin = window.location.origin;
    return `<a href="${origin}/scan/${scanId}"><img src="${origin}/badge/${scanId}.svg" alt="Scanned by SecScan"></a>`;
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be denied; the <pre> below still shows the text to copy by hand.
    }
  }

  return (
    <div style={{ marginTop: 24, padding: 16, border: "1px solid #2a2d35", borderRadius: 8 }}>
      <p style={{ margin: 0, opacity: 0.8 }}>
        Add a badge to your site that links back to this scan:
      </p>
      <img
        src={`/badge/${scanId}.svg`}
        alt="Scanned by SecScan"
        width={200}
        height={40}
        style={{ marginTop: 12, display: "block" }}
      />
      <pre
        style={{
          background: "#161922",
          padding: 12,
          borderRadius: 6,
          whiteSpace: "pre-wrap",
          wordBreak: "break-all",
          marginTop: 12,
          fontSize: 13,
        }}
      >
        {`<a href="/scan/${scanId}"><img src="/badge/${scanId}.svg" alt="Scanned by SecScan"></a>`}
      </pre>
      <button
        onClick={copy}
        style={{
          marginTop: 8,
          padding: "8px 16px",
          background: "#4c7cf2",
          color: "white",
          border: "none",
          borderRadius: 6,
          cursor: "pointer",
        }}
      >
        {copied ? "Copied!" : "Copy embed code"}
      </button>
    </div>
  );
}
