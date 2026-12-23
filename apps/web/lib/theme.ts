/** Shared color/style constants so severity colors and form styles aren't redefined per page. */
import type { CSSProperties } from "react";

export const severityColor: Record<string, string> = {
  critical: "#ff4d4f",
  high: "#ff8c42",
  medium: "#ffc542",
  low: "#8ab4f8",
};

export const inputStyle: CSSProperties = {
  width: "100%",
  padding: 12,
  fontSize: 16,
  borderRadius: 8,
  border: "1px solid #2a2d35",
  background: "#161922",
  color: "#e8eaed",
  boxSizing: "border-box",
};

export const labelStyle: CSSProperties = {
  display: "block",
  fontSize: 13,
  opacity: 0.7,
  marginBottom: 6,
};

export const buttonStyle: CSSProperties = {
  marginTop: 12,
  padding: "12px 24px",
  fontSize: 16,
  background: "#4c7cf2",
  color: "white",
  border: "none",
  borderRadius: 8,
  cursor: "pointer",
};

export const linkButtonStyle: CSSProperties = {
  marginTop: 12,
  background: "none",
  border: "none",
  color: "#8ab4f8",
  cursor: "pointer",
  padding: 0,
  font: "inherit",
};
