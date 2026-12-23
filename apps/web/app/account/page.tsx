"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "../../lib/supabaseBrowser";
import { severityColor, inputStyle, labelStyle, buttonStyle, linkButtonStyle } from "../../lib/theme";

interface ScanSummary {
  id: string;
  url: string;
  unlocked: boolean;
  createdAt: string;
  totalFindings: number;
  highestSeverity: string | null;
}

export default function AccountPage() {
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

  return <Page>{session ? <ScanHistory session={session} /> : <AuthForm />}</Page>;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ maxWidth: 640, margin: "60px auto", fontFamily: "sans-serif" }}>
      <p style={{ marginBottom: 24 }}>
        <Link href="/" style={{ color: "#8ab4f8" }}>
          ← back
        </Link>
      </p>
      <h1>Account</h1>
      {children}
    </main>
  );
}

function AuthForm() {
  const supabase = getSupabaseBrowser()!;
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setStatus(null);

    const { error } =
      mode === "sign-up"
        ? await supabase.auth.signUp({ email, password })
        : await supabase.auth.signInWithPassword({ email, password });

    setLoading(false);
    if (error) {
      setStatus(error.message);
    } else if (mode === "sign-up") {
      setStatus("Check your email to confirm your account, then sign in.");
    }
  }

  return (
    <div>
      <p style={{ opacity: 0.8 }}>
        {mode === "sign-in" ? "Sign in to see your scan history." : "Create an account to save your scans."}
      </p>
      <form onSubmit={handleSubmit}>
        <label htmlFor="account-email" style={labelStyle}>
          Email
        </label>
        <input
          id="account-email"
          type="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />
        <label htmlFor="account-password" style={{ ...labelStyle, marginTop: 12 }}>
          Password
        </label>
        <input
          id="account-password"
          type="password"
          required
          minLength={6}
          placeholder="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={inputStyle}
        />
        <button type="submit" disabled={loading} style={buttonStyle} className="btn-primary">
          {loading ? "Working…" : mode === "sign-in" ? "Sign in" : "Sign up"}
        </button>
      </form>
      <button
        onClick={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}
        className="btn-link"
        style={linkButtonStyle}
      >
        {mode === "sign-in" ? "Need an account? Sign up" : "Already have an account? Sign in"}
      </button>
      {status && <p style={{ marginTop: 12 }}>{status}</p>}
    </div>
  );
}

function ScanHistory({ session }: { session: Session }) {
  const supabase = getSupabaseBrowser()!;
  const [scans, setScans] = useState<ScanSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subscriptionActive, setSubscriptionActive] = useState(false);

  useEffect(() => {
    fetch("/api/account/scans", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else setScans(data.scans);
      });
  }, [session]);

  function reloadScans() {
    fetch("/api/account/scans", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (!data.error) setScans(data.scans);
      });
  }

  return (
    <div>
      <p style={{ opacity: 0.8 }}>
        Signed in as {session.user.email}.{" "}
        <button
          onClick={() => supabase.auth.signOut()}
          className="btn-link"
          style={{ ...linkButtonStyle, marginTop: 0, display: "inline" }}
        >
          Sign out
        </button>
      </p>

      <Subscription session={session} onStatus={setSubscriptionActive} />

      <h2>Scan history</h2>
      {error && <p style={{ color: "#ff4d4f" }}>{error}</p>}
      {scans === null && !error && <p style={{ opacity: 0.6 }}>Loading…</p>}
      {scans?.length === 0 && (
        <p style={{ opacity: 0.6 }}>
          No scans yet — <Link href="/">scan a site</Link> while signed in to save it here.
        </p>
      )}
      {scans?.map((scan) => (
        <ScanCard
          key={scan.id}
          scan={scan}
          session={session}
          canRescan={subscriptionActive}
          onRescanned={reloadScans}
        />
      ))}
    </div>
  );
}

function Subscription({
  session,
  onStatus,
}: {
  session: Session;
  onStatus: (active: boolean) => void;
}) {
  const [status, setStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/account/subscription", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.error) setError(data.error);
        else {
          setStatus(data.status);
          onStatus(data.active);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function subscribe() {
    setLoading(true);
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({ plan: "monthly" }),
    });
    const data = await res.json();
    setLoading(false);
    if (data.url) window.location.assign(data.url);
    else if (data.devMode) {
      setStatus("active");
      onStatus(true);
    } else if (data.error) setError(data.error);
  }

  async function manageBilling() {
    setLoading(true);
    const res = await fetch("/api/billing-portal", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = await res.json();
    setLoading(false);
    if (data.url) window.location.assign(data.url);
    else if (data.error) setError(data.error);
  }

  const active = status === "active" || status === "trialing";

  return (
    <div
      style={{
        padding: 16,
        border: "1px solid #2a2d35",
        borderRadius: 8,
        marginBottom: 24,
      }}
    >
      <h2 style={{ marginTop: 0, fontSize: 16 }}>Re-scan subscription</h2>
      {status === null && !error && <p style={{ opacity: 0.6, margin: 0 }}>Loading…</p>}
      {error && <p style={{ color: "#ff4d4f", margin: 0 }}>{error}</p>}
      {status !== null && active && (
        <>
          <p style={{ opacity: 0.8 }}>Active — you can re-scan any of your sites to pick up changes.</p>
          <button onClick={manageBilling} disabled={loading} className="btn-link" style={linkButtonStyle}>
            {loading ? "Opening…" : "Manage billing / cancel"}
          </button>
        </>
      )}
      {status !== null && !active && (
        <>
          <p style={{ opacity: 0.8 }}>
            Subscribe for $19/mo to re-scan your sites on demand and catch what changed.
          </p>
          <button onClick={subscribe} disabled={loading} style={buttonStyle} className="btn-primary">
            {loading ? "Starting…" : "Subscribe for $19/mo re-scans"}
          </button>
        </>
      )}
    </div>
  );
}

function ScanCard({
  scan,
  session,
  canRescan,
  onRescanned,
}: {
  scan: ScanSummary;
  session: Session;
  canRescan: boolean;
  onRescanned: () => void;
}) {
  const [rescanning, setRescanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function rescan(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setRescanning(true);
    setError(null);
    const res = await fetch(`/api/scan/${scan.id}/rescan`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = await res.json();
    setRescanning(false);
    if (data.error) setError(data.error);
    else onRescanned();
  }

  return (
    <div
      className="scan-card"
      style={{
        padding: 16,
        border: "1px solid #2a2d35",
        borderRadius: 8,
        marginBottom: 12,
      }}
    >
      <Link
        href={`/scan/${scan.id}`}
        style={{ display: "block", color: "inherit", textDecoration: "none" }}
      >
        <div style={{ wordBreak: "break-all" }}>{scan.url}</div>
        <div style={{ opacity: 0.7, fontSize: 14, marginTop: 4 }}>
          {new Date(scan.createdAt).toLocaleString()} · {scan.totalFindings} issue
          {scan.totalFindings === 1 ? "" : "s"}
          {scan.highestSeverity && (
            <>
              {" "}
              ·{" "}
              <span style={{ color: severityColor[scan.highestSeverity] }}>{scan.highestSeverity}</span>
            </>
          )}
          {!scan.unlocked && " · locked"}
        </div>
      </Link>
      {canRescan && (
        <button
          onClick={rescan}
          disabled={rescanning}
          className="btn-link"
          style={{ ...linkButtonStyle, marginTop: 8 }}
        >
          {rescanning ? "Re-scanning…" : "Re-scan now"}
        </button>
      )}
      {error && <p style={{ color: "#ff4d4f", fontSize: 14, marginTop: 4 }}>{error}</p>}
    </div>
  );
}
