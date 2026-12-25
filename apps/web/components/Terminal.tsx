import type { ReactNode } from "react";
import { color, monoStack, radius } from "../lib/theme";

/**
 * A code block framed as a terminal window — the one place the design
 * leans into "this is a real developer's tool" rather than a generic
 * rounded SaaS card. Chrome is monochrome (no red/yellow/green dots),
 * so it stays inside the black-and-white system.
 */
export function TerminalWindow({
  label,
  children,
  dark = false,
}: {
  label: string;
  children: ReactNode;
  dark?: boolean;
}) {
  const border = dark ? "rgba(255,255,255,0.16)" : color.line;
  return (
    <div
      style={{
        border: `1px solid ${border}`,
        borderRadius: radius.sm,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "9px 12px",
          borderBottom: `1px solid ${border}`,
          background: dark ? "rgba(255,255,255,0.04)" : color.panel,
        }}
      >
        <span style={dotStyle(dark)} />
        <span style={dotStyle(dark)} />
        <span style={dotStyle(dark)} />
        <span
          style={{
            marginLeft: 6,
            fontFamily: monoStack,
            fontSize: 13,
            color: dark ? "#CFCFCF" : color.soft,
          }}
        >
          {label}
        </span>
      </div>
      {children}
    </div>
  );
}

function dotStyle(dark: boolean): React.CSSProperties {
  return {
    width: 8,
    height: 8,
    borderRadius: "50%",
    background: dark ? "rgba(255,255,255,0.3)" : color.edge,
  };
}
