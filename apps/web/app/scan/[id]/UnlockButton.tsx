"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { radius } from "../../../lib/theme";

export default function UnlockButton({ scanId }: { scanId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState(false);

  async function unlock() {
    setLoading(true);
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: scanId, source: searchParams.get("src") }),
    });
    const data = await res.json();
    if (data.url) {
      // Real Stripe Checkout: leave the app entirely for Stripe's page.
      window.location.assign(data.url);
      return;
    }
    setLoading(false);
    if (data.redirectUrl) {
      router.push(data.redirectUrl);
      router.refresh();
    } else if (data.error) {
      alert(data.error);
    }
  }

  return (
    <button
      onClick={unlock}
      disabled={loading}
      className="btn-invert"
      style={{
        padding: "0 28px",
        minHeight: 52,
        fontSize: 16,
        fontWeight: 600,
        background: "#FFFFFF",
        color: "#0A0A0A",
        border: "none",
        borderRadius: radius.sm,
        cursor: loading ? "default" : "pointer",
      }}
    >
      {loading ? "Unlocking…" : "Unlock full report — $29"}
    </button>
  );
}
