"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "../../lib/supabaseBrowser";
import type { AdminMetrics } from "../../lib/admin";

export default function AdminPage() {
  const supabase = getSupabaseBrowser();
  const [session, setSession] = useState<Session | null>(null);
  const [checkedSession, setCheckedSession] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCheckedSession(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  if (!supabase) {
    return (
      <Page>
        <p>Supabase isn't configured yet — set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.</p>
      </Page>
    );
  }

  if (!checkedSession) {
    return (
      <Page>
        <p style={{ opacity: 0.6 }}>Loading…</p>
      </Page>
    );
  }

  if (!session) {
    return (
      <Page>
        <p>
          Sign in to see this. <Link href="/account">Sign in</Link>
        </p>
      </Page>
    );
  }

  return (
    <Page>
      <Metrics session={session} />
    </Page>
  );
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ maxWidth: 720, margin: "60px auto", fontFamily: "sans-serif" }}>
      <p style={{ marginBottom: 24 }}>
        <Link href="/" style={{ color: "#8ab4f8" }}>
          ← back
        </Link>
      </p>
      <h1>Admin</h1>
      {children}
    </main>
  );
}

function Metrics({ session }: { session: Session }) {
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<number | null>(null);

  useEffect(() => {
    fetch("/api/admin/metrics", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then(async (res) => {
        setStatus(res.status);
        const data = await res.json();
        if (data.error) setError(data.error);
        else setMetrics(data);
      })
      .catch(() => setError("Failed to load metrics"));
  }, [session]);

  if (status === 403) {
    return <p style={{ color: "#ff4d4f" }}>Signed in as {session.user.email}, but that's not the admin account.</p>;
  }

  if (error) {
    return <p style={{ color: "#ff4d4f" }}>{error}</p>;
  }

  if (!metrics) {
    return <p style={{ opacity: 0.6 }}>Loading…</p>;
  }

  return (
    <div>
      <section style={sectionStyle}>
        <h2 style={h2Style}>Scans</h2>
        <StatRow label="Total" value={metrics.scans.total} />
        <StatRow label="Last 24h" value={metrics.scans.last24h} />
        <StatRow label="Last 7d" value={metrics.scans.last7d} />
      </section>

      <section style={sectionStyle}>
        <h2 style={h2Style}>Signups</h2>
        <StatRow label="Total" value={metrics.signups.total} />
        <StatRow label="Last 24h" value={metrics.signups.last24h} />
        <StatRow label="Last 7d" value={metrics.signups.last7d} />
      </section>

      <section style={sectionStyle}>
        <h2 style={h2Style}>Revenue (estimate)</h2>
        <p style={{ opacity: 0.6, fontSize: 13, marginTop: -8, marginBottom: 12 }}>
          Unlocked reports × $29 plus active subscriptions × $19/mo — not real Stripe numbers.
        </p>
        <StatRow label="Unlocked reports" value={metrics.revenue.unlockedReportsCount} />
        <StatRow label="Active subscriptions" value={metrics.revenue.activeSubscriptionsCount} />
        <StatRow label="Estimated revenue" value={`$${metrics.revenue.estimateUsd.toLocaleString()}`} />
      </section>

      <section style={sectionStyle}>
        <h2 style={h2Style}>Recent errors</h2>
        {!metrics.errorLogAvailable && (
          <p style={{ opacity: 0.6, fontSize: 13 }}>
            error_log isn't migrated on this database yet (see PR #34).
          </p>
        )}
        {metrics.errorLogAvailable && metrics.recentErrors.length === 0 && (
          <p style={{ opacity: 0.6, fontSize: 13 }}>No errors logged.</p>
        )}
        {metrics.recentErrors.map((err) => (
          <div
            key={err.id}
            style={{
              padding: 12,
              border: "1px solid #2a2d35",
              borderRadius: 8,
              marginBottom: 8,
              fontSize: 14,
            }}
          >
            <div style={{ opacity: 0.6, fontSize: 12 }}>
              {new Date(err.createdAt).toLocaleString()} · {err.source}
            </div>
            <div style={{ marginTop: 4, wordBreak: "break-word" }}>{err.message}</div>
          </div>
        ))}
      </section>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: number | string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
      <span style={{ opacity: 0.7 }}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

const sectionStyle = { marginBottom: 32 };
const h2Style = { fontSize: 18, marginBottom: 8 };
