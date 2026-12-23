"use client";

/** Shown when a page fails to load, for example when the database can't be reached. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "64px 24px" }}>
      <h1>Something went wrong</h1>
      <p style={{ opacity: 0.8 }}>
        This is a problem on our side. Please try again in a minute.
      </p>
      <button onClick={reset} style={{ padding: "12px 24px", fontSize: 16, cursor: "pointer" }}>
        Try again
      </button>
    </main>
  );
}
