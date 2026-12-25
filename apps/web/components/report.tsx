"use client";

import { useState } from "react";
import type { Finding, Severity } from "@secscan/shared/types";
import { color, severityColor, monoStack, radius } from "../lib/theme";
import { BracketFrame } from "./Logo";

const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

const dotStyle = {
  width: 7,
  height: 7,
  borderRadius: "50%",
  background: color.edge,
} as const;

function cap(s: string) {
  return s[0].toUpperCase() + s.slice(1);
}

export function SeverityTag({ severity }: { severity: Severity }) {
  return (
    <span
      style={{
        display: "inline-block",
        fontSize: 14,
        fontWeight: 600,
        padding: "3px 10px",
        borderRadius: radius.sm,
        color: "#FFFFFF",
        background: severityColor[severity],
      }}
    >
      {cap(severity)}
    </span>
  );
}

/** The counts row: "2 critical · 0 high · 1 medium · 0 low". */
export function SeverityCountRow({ counts }: { counts: Record<string, number> }) {
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "8px 32px",
        padding: "20px 0",
        margin: "28px 0",
        borderTop: `1px solid ${color.line}`,
        borderBottom: `1px solid ${color.line}`,
      }}
    >
      {SEVERITIES.map((s) => (
        <span key={s}>
          <b
            style={{
              fontSize: 28,
              letterSpacing: "-0.02em",
              fontVariantNumeric: "tabular-nums",
              marginRight: 7,
              color: counts[s] ? severityColor[s] : color.ink,
            }}
          >
            {counts[s] ?? 0}
          </b>
          {s}
        </span>
      ))}
    </div>
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      onClick={copy}
      type="button"
      style={{
        background: "none",
        color: color.ink,
        border: `1px solid ${color.ink}`,
        borderRadius: radius.sm,
        padding: "8px 16px",
        fontSize: 15,
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/** One finding, as the card each report page uses — unlocked (full detail) or locked (severity + category only). */
export function FindingCard({
  finding,
  index,
  unlocked,
  highlightTitle,
}: {
  finding: Finding;
  index: number;
  unlocked: boolean;
  /** Frames the title with the logo's bracket mark — only used on /example, to echo the homepage preview. */
  highlightTitle?: boolean;
}) {
  if (!unlocked) {
    return (
      <div
        key={index}
        className="finding-card"
        style={{
          display: "flex",
          gap: 16,
          alignItems: "center",
          padding: "20px 26px",
          marginBottom: 12,
          border: `1px solid ${color.line}`,
          borderRadius: radius.lg,
        }}
      >
        <SeverityTag severity={finding.severity} />
        <div style={{ flex: 1 }}>
          <b>{cap(finding.category.replace(/_/g, " "))}</b>
          <br />
          <span style={{ fontSize: 15, color: color.soft }}>
            Location and fix are in the full report.
          </span>
        </div>
      </div>
    );
  }

  return (
    <article
      key={finding.id}
      className="finding-card"
      style={{
        padding: 26,
        marginBottom: 16,
        border: `1px solid ${color.line}`,
        borderRadius: radius.lg,
      }}
    >
      <SeverityTag severity={finding.severity} />
      <h3 style={{ margin: "14px 0 8px", fontSize: 21, letterSpacing: "-0.01em" }}>
        {highlightTitle ? <BracketFrame>{finding.title}</BracketFrame> : finding.title}
      </h3>
      <p style={{ color: color.soft, fontSize: 16, lineHeight: 1.5 }}>{finding.detail}</p>
      {finding.location && (
        <div
          style={{
            marginTop: 14,
            padding: "12px 14px",
            background: color.panel,
            borderRadius: radius.sm,
            fontSize: 15,
          }}
        >
          <span style={{ color: color.soft }}>Found in</span>{" "}
          <code style={{ fontFamily: monoStack, fontSize: 14.5, overflowWrap: "anywhere" }}>
            {finding.location}
          </code>
        </div>
      )}
      <div
        style={{
          marginTop: 20,
          border: `1px solid ${color.line}`,
          borderRadius: radius.sm,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "8px 8px 8px 16px",
            borderBottom: `1px solid ${color.line}`,
            fontWeight: 600,
            fontSize: 15,
            background: color.panel,
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ display: "flex", gap: 4 }} aria-hidden>
              <span style={dotStyle} />
              <span style={dotStyle} />
              <span style={dotStyle} />
            </span>
            Paste this into your AI tool
          </span>
          <CopyButton text={finding.fixPrompt} />
        </div>
        <pre
          style={{
            margin: 0,
            padding: 16,
            fontFamily: monoStack,
            fontSize: 14.5,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
            lineHeight: 1.65,
          }}
        >
          {finding.fixPrompt}
        </pre>
      </div>
    </article>
  );
}

/** Copies every finding's fix prompt, one after another, as the paid report's "Copy all fixes" action. */
export function CopyAllFixesButton({ findings }: { findings: Finding[] }) {
  const text = findings
    .map((f, i) => `${i + 1}. ${f.title}\n${f.fixPrompt}`)
    .join("\n\n");
  return <CopyButton text={text} label="Copy all fixes" />;
}
