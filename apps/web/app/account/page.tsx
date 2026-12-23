"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { getSupabaseBrowser } from "../../lib/supabaseBrowser";

interface ScanSummary {
  id: string;
  url: string;
  unlocked: boolean;
  createdAt: string;
  totalFindings: number;
  highestSeverity: string | null;
}

const severityColor: Record<string, string> = {
  critical: "#ff4d4f",
  high: "#ff8c42",
  medium: "#ffc542",
  low: "#8ab4f8",
};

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
        <input
          type="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={inputStyle}
        />
        <input
          type="password"
          required
          minLength={6}
          placeholder="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ ...inputStyle, marginTop: 8 }}
        />
        <button type="submit" disabled={loading} style={buttonStyle}>
          {loading ? "Working…" : mode === "sign-in" ? "Sign in" : "Sign up"}
        </button>
      </form>
      <button
        onClick={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}
        style={{ marginTop: 12, background: "none", border: "none", color: "#8ab4f8", cursor: "pointer" }}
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

  return (
    <div>
      <p style={{ opacity: 0.8 }}>
        Signed in as {session.user.email}.{" "}
        <button
          onClick={() => supabase.auth.signOut()}
          style={{ background: "none", border: "none", color: "#8ab4f8", cursor: "pointer" }}
        >
          Sign out
        </button>
      </p>

      <h2>Scan history</h2>
      {error && <p style={{ color: "#ff4d4f" }}>{error}</p>}
      {scans === null && !error && <p style={{ opacity: 0.6 }}>Loading…</p>}
      {scans?.length === 0 && (
        <p style={{ opacity: 0.6 }}>
          No scans yet — <Link href="/">scan a site</Link> while signed in to save it here.
        </p>
      )}
      {scans?.map((scan) => (
        <Link
          key={scan.id}
          href={`/scan/${scan.id}`}
          style={{
            display: "block",
            padding: 16,
            border: "1px solid #2a2d35",
            borderRadius: 8,
            marginBottom: 12,
            color: "inherit",
            textDecoration: "none",
          }}
        >
          <div style={{ wordBreak: "break-all" }}>{scan.url}</div>
          <div style={{ opacity: 0.7, fontSize: 14, marginTop: 4 }}>
            {new Date(scan.createdAt).toLocaleString()} · {scan.totalFindings} issue
            {scan.totalFindings === 1 ? "" : "s"}
            {scan.highestSeverity && (
              <>
                {" "}
                ·{" "}
                <span style={{ color: severityColor[scan.highestSeverity] }}>
                  {scan.highestSeverity}
                </span>
              </>
            )}
            {!scan.unlocked && " · locked"}
          </div>
        </Link>
      ))}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: 12,
  fontSize: 16,
  borderRadius: 8,
  border: "1px solid #2a2d35",
  background: "#161922",
  color: "#e8eaed",
  boxSizing: "border-box",
};

const buttonStyle: React.CSSProperties = {
  marginTop: 12,
  padding: "12px 24px",
  fontSize: 16,
  background: "#4c7cf2",
  color: "white",
  border: "none",
  borderRadius: 8,
  cursor: "pointer",
};
