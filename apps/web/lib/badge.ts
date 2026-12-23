import type { ScanReport, Severity } from "@secscan/shared/types";

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface BadgeData {
  score: number;
  grade: Grade;
  color: string;
}

// Deliberately simple and defensible: start at 100, subtract a fixed amount
// per finding by severity, floor at 0. Not meant to be a precise risk model.
const SEVERITY_PENALTY: Record<Severity, number> = {
  critical: 30,
  high: 15,
  medium: 7,
  low: 3,
};

export function scoreReport(report: ScanReport): number {
  const penalty = report.findings.reduce(
    (sum, finding) => sum + SEVERITY_PENALTY[finding.severity],
    0
  );
  return Math.max(0, 100 - penalty);
}

export function gradeForScore(score: number): Grade {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 60) return "C";
  if (score >= 40) return "D";
  return "F";
}

// Inlined rather than imported from lib/theme.ts, which other in-flight PRs
// are reworking — whoever reconciles that file can fold this back in.
export function colorForScore(score: number): string {
  if (score >= 75) return "#2ecc71";
  if (score >= 40) return "#f5c518";
  return "#ff4d4f";
}

export function badgeDataForReport(report: ScanReport): BadgeData {
  const score = scoreReport(report);
  return { score, grade: gradeForScore(score), color: colorForScore(score) };
}
