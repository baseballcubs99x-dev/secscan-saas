/**
 * Shared design tokens and style constants, so color/spacing/type choices
 * are made once here instead of redefined (and drifting) per page.
 * See the design discussion on https://github.com/baseballcubs99x-dev/secscan-saas/issues/52.
 */
import type { CSSProperties } from "react";

export const color = {
  bg: "#FFFFFF",
  panel: "#F5F5F5",
  ink: "#0A0A0A",
  soft: "#525252",
  line: "#E3E3E3",
  edge: "#A3A3A3",
  hover: "#262626",
  onDark: "#FFFFFF",
};

export const severityColor: Record<string, string> = {
  critical: "#B42318",
  high: "#B54708",
  medium: "#854D0E",
  low: "#475467",
};

export const fontStack =
  'var(--font-sans), ui-sans-serif, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
export const monoStack =
  'var(--font-mono), ui-monospace, "SF Mono", Menlo, Consolas, monospace';

/** Marketing/hero pages (home) get the wider measure; reading pages share one narrower width. */
export const marketingWidth = 1160;
export const contentWidth = 760;

export const space = {
  xs: 8,
  sm: 16,
  md: 24,
  lg: 32,
  xl: 48,
  xxl: 64,
  section: 96,
};

export const radius = {
  sm: 8,
  lg: 12,
};

export const inputStyle: CSSProperties = {
  width: "100%",
  padding: "0 16px",
  minHeight: 52,
  fontSize: 16,
  fontFamily: fontStack,
  borderRadius: radius.sm,
  border: `1px solid ${color.edge}`,
  background: color.bg,
  color: color.ink,
  boxSizing: "border-box",
};

export const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 14,
  fontWeight: 600,
  color: color.ink,
  marginBottom: 6,
};

export const buttonStyle: CSSProperties = {
  marginTop: space.xs,
  padding: "0 24px",
  minHeight: 52,
  fontSize: 16,
  fontWeight: 600,
  background: color.ink,
  color: color.onDark,
  border: "none",
  borderRadius: radius.sm,
  cursor: "pointer",
  fontFamily: fontStack,
};

export const lineButtonStyle: CSSProperties = {
  ...buttonStyle,
  marginTop: 0,
  background: "none",
  color: color.ink,
  border: `1px solid ${color.ink}`,
};

export const linkButtonStyle: CSSProperties = {
  marginTop: space.xs,
  background: "none",
  border: "none",
  color: color.ink,
  textDecoration: "underline",
  textUnderlineOffset: 3,
  cursor: "pointer",
  padding: 0,
  font: "inherit",
};

export const cardStyle: CSSProperties = {
  background: color.bg,
  border: `1px solid ${color.line}`,
  borderRadius: radius.lg,
};

export const panelCardStyle: CSSProperties = {
  background: color.panel,
  border: "none",
  borderRadius: radius.lg,
};
