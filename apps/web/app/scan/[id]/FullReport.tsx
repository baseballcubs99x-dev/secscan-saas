"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { signInLink } from "../../../lib/returnTo";
import { getSupabaseBrowser } from "../../../lib/supabaseBrowser";
import { CopyAllFixesButton, FindingCard } from "../../../components/report";
import { buttonStyle, color, monoStack, radius, severityColor } from "../../../lib/theme";
import type { Finding, Severity } from "@secscan/shared/types";

interface OwnershipInstructions {
  host: string;
  tag: { html: string; prompt: string };
  file: { url: string; content: string };
  dns: { type: "TXT"; name: string; value: string };
}

type Access =
  | { state: "loading" }
  | { state: "signed-out" }
  | { state: "unverified"; host: string; instructions: OwnershipInstructions | null }
  | { state: "verified"; findings: Finding[] }
  | { state: "error"; message: string };

const boxStyle = { padding: 16, border: `1px solid ${color.line}`, borderRadius: radius.sm, marginBottom: 12 } as const;
const placeholderStyle = { filter: "blur(6px)", userSelect: "none", color: color.soft } as const;
/** Text to copy: a light panel, so it's readable on the white page. */
const codeStyle = {
  margin: "6px 0",
  padding: 12,
  background: color.panel,
  border: `1px solid ${color.line}`,
  borderRadius: radius.sm,
  color: color.ink,
  fontFamily: monoStack,
  fontSize: 14,
  lineHeight: 1.6,
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
} as const;

/**
 * Paid-but-not-yet-verified gate for the full report. A payment only proves
 * someone paid $29 — this proves, separately, that they control the scanned
 * site, the same way apps/scanner/src/ownership.ts already proves it for an
 * active scan. See apps/web/lib/reportAccess.ts.
 *
 * Mirrors the locked view's own leak prevention (app/scan/[id]/page.tsx,
 * from #22): this component is only ever given `severities`, never a
 * finding's id or title — those stay server-side until access is granted,
 * so a paid-but-unverified caller can't learn anything about a finding
 * from this page's data either, same as someone who hasn't paid at all.
 */
export default function FullReport({ scanId, url, severities }: { scanId: string; url: string; severities: Severity[] }) {
  const [access, setAccess] = useState<Access>({ state: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = getSupabaseBrowser();
      const session = supabase ? (await supabase.auth.getSession()).data.session : null;
      if (cancelled) return;
      if (!session) {
        setAccess({ state: "signed-out" });
        return;
      }
      await check(session.access_token);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanId]);

  async function check(accessToken: string) {
    const set = setAccess;
    set({ state: "loading" });
    let res: Response;
    let data: unknown;
    try {
      res = await fetch(`/api/scan/${scanId}/report`, {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      data = await res.json();
    } catch {
      set({ state: "error", message: "Couldn't reach the server. Check your connection and try again." });
      return;
    }
    const body = data as Record<string, unknown>;

    if (res.status === 200) {
      set({ state: "verified", findings: (body.report as { findings: Finding[] }).findings });
      return;
    }
    if (res.status === 401) {
      set({ state: "signed-out" });
      return;
    }
    if (res.status === 403) {
      let instructions: OwnershipInstructions | null = null;
      try {
        const instrRes = await fetch("/api/scan/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({ url }),
        });
        if (instrRes.ok) instructions = await instrRes.json();
      } catch {
        // Shown without the how-to below; the error line still says why.
      }
      set({ state: "unverified", host: (body.host as string) ?? url, instructions });
      return;
    }
    set({ state: "error", message: (body.error as string) ?? "Couldn't load your report. Try again in a minute." });
  }

  async function recheck() {
    const supabase = getSupabaseBrowser();
    const session = supabase ? (await supabase.auth.getSession()).data.session : null;
    if (!session) {
      setAccess({ state: "signed-out" });
      return;
    }
    await check(session.access_token);
  }

  if (access.state === "verified") {
    return (
      <div style={{ marginTop: 24 }}>
        {access.findings.length > 1 && (
          <div style={{ marginBottom: 16 }}>
            <CopyAllFixesButton findings={access.findings} />
          </div>
        )}
        {access.findings.map((finding, index) => (
          <FindingCard key={finding.id} finding={finding} index={index} unlocked />
        ))}
      </div>
    );
  }

  // Not verified yet (loading, signed-out, unverified or error): every row
  // looks exactly like the locked view's placeholder — no title, no id, no
  // detail. What differs is the explanation box underneath.
  return (
    <div style={{ marginTop: 24 }}>
      {severities.map((severity, index) => (
        <div key={index} style={boxStyle}>
          <strong style={{ color: severityColor[severity] }}>[{severity.toUpperCase()}]</strong>{" "}
          <span style={placeholderStyle}>
            {access.state === "loading"
              ? "Checking your access to this finding…"
              : "Verify you own this site to see this finding's title and the exact fix."}
          </span>
        </div>
      ))}

      {access.state === "signed-out" && (
        <Gate title="Sign in to view your report">
          <p style={{ color: color.soft, margin: "8px 0" }}>
            Your payment went through — now sign in or create an account, so we can confirm you
            control {url}. (Paying didn't need one; seeing the report does, so we know who to ask
            to prove ownership.)
          </p>
          <Link href={signInLink(scanId)} style={{ ...buttonStyle, display: "inline-block", textDecoration: "none" }}>
            Sign in or create an account
          </Link>
        </Gate>
      )}

      {access.state === "unverified" && (
        <Gate title="Prove you own this site to see your report">
          <p style={{ color: color.soft, margin: "8px 0" }}>
            Your payment went through, but we still can't show the full report for {access.host} —
            it would reveal that site's exposed keys and secrets, so only its owner can unlock it.
            Add one of these (your dev or AI tool can do the first one for you), then check again.
            You'll only need to do this once.
          </p>
          {access.instructions && (
            <div style={{ marginTop: 12 }}>
              <p style={{ opacity: 0.7, fontSize: 14, marginBottom: 4 }}>Easiest — paste into your AI tool:</p>
              <pre style={codeStyle}>
                {access.instructions.tag.prompt}
              </pre>
              <details style={{ marginTop: 8 }}>
                <summary style={{ cursor: "pointer", opacity: 0.7, fontSize: 14 }}>Or a file or DNS record instead</summary>
                <p style={{ fontSize: 13, opacity: 0.8, marginTop: 8 }}>
                  File at <code>{access.instructions.file.url}</code> containing:
                </p>
                <pre style={codeStyle}>{access.instructions.file.content}</pre>
                <p style={{ fontSize: 13, opacity: 0.8 }}>
                  Or a DNS TXT record on <code>{access.instructions.dns.name}</code> with value:
                </p>
                <pre style={codeStyle}>{access.instructions.dns.value}</pre>
              </details>
            </div>
          )}
          <button onClick={recheck} className="btn-primary" style={buttonStyle}>
            I've added it — check again
          </button>
        </Gate>
      )}

      {access.state === "error" && (
        <Gate title="Couldn't load your report">
          <p style={{ color: color.soft, margin: "8px 0" }}>{access.message}</p>
          <button onClick={recheck} className="btn-primary" style={buttonStyle}>
            Try again
          </button>
        </Gate>
      )}
    </div>
  );
}

function Gate({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ padding: 20, border: `1px solid ${color.line}`, borderRadius: radius.lg, marginTop: 8 }}>
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      {children}
    </div>
  );
}
