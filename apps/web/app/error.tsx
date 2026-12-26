"use client";

import { buttonStyle, color, contentWidth } from "../lib/theme";

/** Shown when a page fails to load, for example when the database can't be reached. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "64px 24px" }}>
      <h1 style={{ fontSize: 32, letterSpacing: "-0.02em" }}>Something went wrong</h1>
      <p style={{ color: color.soft, fontSize: 17, marginTop: 8 }}>
        This is a problem on our side. Please try again in a minute.
      </p>
      <button onClick={reset} style={buttonStyle} className="btn-primary">
        Try again
      </button>
    </main>
  );
}
