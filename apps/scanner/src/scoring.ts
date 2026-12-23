import type { Finding } from "@secscan/shared/types";
import type { RawFinding } from "./context";

/** TODO: severity, title, stable id and fix prompt per kind; most severe first. */
export function scoreFindings(_raw: RawFinding[]): Finding[] {
  return [];
}
