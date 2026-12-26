"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { returnPath } from "../../lib/returnTo";
import { getSupabaseBrowser } from "../../lib/supabaseBrowser";
import {
  severityColor,
  inputStyle,
  labelStyle,
  buttonStyle,
  linkButtonStyle,
  color,
  contentWidth,
  radius,
} from "../../lib/theme";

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
  const [next, setNext] = useState<string | null>(null);
  const router = useRouter();

  useEffect(() => {
    if (!supabase) return;
    setNext(returnPath(window.location.search));
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setCheckedSession(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  // Someone who came here to open a report they paid for goes back to it as
  // soon as they're signed in, including from the link in the confirmation email.
  useEffect(() => {
    if (session && next) router.replace(next);
  }, [session, next, router]);

  if (!supabase) {
    return (
      <Page>
        <p style={{ color: color.soft, fontSize: 17 }}>Accounts aren&apos;t available right now.</p>
      </Page>
    );
  }

  if (!checkedSession) {
    return (
      <Page>
        <p style={{ color: color.soft }}>Loading…</p>
      </Page>
    );
  }

  if (session && next) {
    return (
      <Page>
        <p>
          Opening your report… <Link href={next}>Open it now</Link>
        </p>
      </Page>
    );
  }

  return <Page>{session ? <ScanHistory session={session} /> : <AuthForm next={next} />}</Page>;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ maxWidth: contentWidth, margin: "0 auto", padding: "56px 24px 96px" }}>
      <p style={{ marginBottom: 24, fontSize: 16 }}>
        <Link href="/">← back</Link>
      </p>
      <h1 style={{ fontSize: 36, letterSpacing: "-0.02em" }}>Account</h1>
      <div style={{ marginTop: 24 }}>{children}</div>
    </main>
  );
}

function AuthForm({ next }: { next: string | null }) {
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
        ? await supabase.auth.signUp({
            email,
            password,
            // Without this, the confirmation email opens the home page.
            options: next ? { emailRedirectTo: `${window.location.origin}/account${window.location.search}` } : undefined,
          })
        : await supabase.auth.signInWithPassword({ email, password });

    setLoading(false);
    if (error) {
      setStatus(error.message);
    } else if (mode === "sign-up") {
      setStatus(
        next
          ? "Check your email to confirm your account. Its link brings you back to your report."
          : "Check your email to confirm your account, then sign in."
      );
    }
  }

  return (
    <div>
      <p style={{ color: color.soft, fontSize: 17 }}>
        {next
          ? "Sign in or create an account to open your report. We'll take you straight back to it."
          : mode === "sign-in"
            ? "Sign in to see your scan history."
            : "Create an account to save your scans."}
      </p>
      <form onSubmit={handleSubmit} style={{ marginTop: 16 }}>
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
        <label htmlFor="account-password" style={{ ...labelStyle, marginTop: 16 }}>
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
      {status && <p style={{ marginTop: 12, color: color.soft }}>{status}</p>}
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
      <p style={{ color: color.soft, fontSize: 17 }}>
        Signed in as {session.user.email}.{" "}
        <button
          onClick={() => supabase.auth.signOut()}
          className="btn-link"
          style={{ ...linkButtonStyle, marginTop: 0, display: "inline" }}
        >
          Sign out
        </button>
      </p>

      <h2 style={{ fontSize: 22, marginTop: 32 }}>Scan history</h2>
      {error && <p style={{ color: severityColor.critical }}>{error}</p>}
      {scans === null && !error && <p style={{ color: color.soft }}>Loading…</p>}
      {scans?.length === 0 && (
        <p style={{ color: color.soft }}>
          No scans yet — <Link href="/">scan a site</Link> while signed in to save it here.
          Bought a report before signing in? Open its link again and prove you own the site, and
          it will show up here too.
        </p>
      )}
      <div style={{ marginTop: 16 }}>
        {scans?.map((scan) => (
          <Link
            key={scan.id}
            href={`/scan/${scan.id}`}
            className="scan-card"
            style={{
              display: "block",
              padding: 16,
              border: `1px solid ${color.line}`,
              borderRadius: radius.lg,
              marginBottom: 12,
              color: "inherit",
              textDecoration: "none",
            }}
          >
            <div style={{ wordBreak: "break-all" }}>{scan.url}</div>
            <div style={{ color: color.soft, fontSize: 14, marginTop: 4 }}>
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

      <DangerZone session={session} />
    </div>
  );
}

function DangerZone({ session }: { session: Session }) {
  const supabase = getSupabaseBrowser()!;
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleteStatus, setDeleteStatus] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function handleExport() {
    setExportStatus("Preparing…");
    const res = await fetch("/api/account/export", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      setExportStatus(data.error ?? "Export failed");
      return;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "secscan-account-data.json";
    a.click();
    URL.revokeObjectURL(url);
    setExportStatus(null);
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteStatus(null);
    const res = await fetch("/api/account/delete", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const data = await res.json();
    setDeleting(false);
    if (!res.ok) {
      setDeleteStatus(data.error ?? "Delete failed");
      return;
    }
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  return (
    <div
      style={{
        marginTop: 48,
        paddingTop: 24,
        borderTop: `1px solid ${color.line}`,
      }}
    >
      <h2 style={{ fontSize: 22, marginTop: 0 }}>Data &amp; account</h2>
      <p>
        <button onClick={handleExport} className="btn-link" style={{ ...linkButtonStyle, marginTop: 0 }}>
          Download my data as JSON
        </button>
      </p>
      {exportStatus && <p style={{ color: color.soft }}>{exportStatus}</p>}

      <h3 style={{ color: severityColor.critical, marginTop: 32 }}>Danger zone</h3>
      {!confirming ? (
        <button
          onClick={() => setConfirming(true)}
          style={{ ...buttonStyle, background: severityColor.critical, marginTop: 8 }}
        >
          Delete my account
        </button>
      ) : (
        <div
          style={{
            border: `1px solid ${severityColor.critical}`,
            borderRadius: radius.lg,
            padding: 16,
            marginTop: 8,
          }}
        >
          <p style={{ color: severityColor.critical }}>
            This permanently deletes your account, your scan history, and cancels any
            subscription on file. This cannot be undone.
          </p>
          <label htmlFor="delete-confirm" style={labelStyle}>
            Type DELETE to confirm
          </label>
          <input
            id="delete-confirm"
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            style={inputStyle}
            placeholder="DELETE"
          />
          <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
            <button
              onClick={handleDelete}
              disabled={confirmText !== "DELETE" || deleting}
              style={{
                ...buttonStyle,
                marginTop: 0,
                background: severityColor.critical,
                opacity: confirmText === "DELETE" && !deleting ? 1 : 0.5,
              }}
            >
              {deleting ? "Deleting…" : "Permanently delete my account"}
            </button>
            <button
              onClick={() => {
                setConfirming(false);
                setConfirmText("");
                setDeleteStatus(null);
              }}
              className="btn-link"
              style={{ ...linkButtonStyle, marginTop: 0 }}
            >
              Cancel
            </button>
          </div>
          {deleteStatus && <p style={{ color: severityColor.critical, marginTop: 12 }}>{deleteStatus}</p>}
        </div>
      )}
    </div>
  );
}
