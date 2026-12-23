export default function Home() {
  return (
    <main style={{ maxWidth: 640, margin: "80px auto", fontFamily: "sans-serif" }}>
      <h1>Is your AI-built app leaking secrets?</h1>
      <p>Paste your URL. We'll scan it in 15 seconds.</p>
      {/* TODO(Jake): URL input + submit -> POST /api/scan -> redirect to /scan/[id] */}
      <form>
        <input
          type="url"
          placeholder="https://your-app.com"
          style={{ width: "100%", padding: 12, fontSize: 16 }}
        />
        <button type="submit" style={{ marginTop: 12, padding: "12px 24px" }}>
          Scan my site
        </button>
      </form>
    </main>
  );
}
