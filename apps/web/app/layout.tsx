import type { ReactNode } from "react";

export const metadata = {
  title: "SecScan — find what your AI-built app is leaking",
  description: "Paste a URL, get a severity-ranked security report in 15 seconds.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0b0d12", color: "#e8eaed" }}>
        {children}
      </body>
    </html>
  );
}
