"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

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
      className="btn-primary"
      style={{
        padding: "14px 28px",
        fontSize: 16,
        background: "#4c7cf2",
        color: "white",
        border: "none",
        borderRadius: 8,
        cursor: "pointer",
      }}
    >
      {loading ? "Unlocking..." : "Unlock full report — $29"}
    </button>
  );
}
