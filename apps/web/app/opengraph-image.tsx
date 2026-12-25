import { ImageResponse } from "next/og";

export const runtime = "edge";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          padding: "80px",
          background: "#0b0d12",
          color: "#e8eaed",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 32 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              background: "#4c7cf2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 32,
            }}
          >
            🔒
          </div>
          <div style={{ fontSize: 36, fontWeight: 700 }}>SecScan</div>
        </div>
        <div style={{ fontSize: 56, fontWeight: 700, maxWidth: 950, lineHeight: 1.15 }}>
          Is your AI-built app leaking secrets?
        </div>
        <div style={{ fontSize: 28, opacity: 0.75, marginTop: 24, maxWidth: 850 }}>
          Paste your URL — free scan for exposed API keys, open admin routes and backend
          misconfigurations in about 15 seconds.
        </div>
      </div>
    ),
    { ...size }
  );
}
