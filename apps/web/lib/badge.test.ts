import assert from "node:assert/strict";
import { test } from "node:test";
import type { ScanReport, Finding } from "@secscan/shared/types";
import { scoreReport, gradeForScore, colorForScore, badgeDataForReport } from "./badge";

function makeReport(findings: Finding[]): ScanReport {
  return {
    url: "https://example.com",
    scannedAt: new Date().toISOString(),
    findings,
    summary: {
      totalFindings: findings.length,
      categoryCounts: {
        exposed_secret: 0,
        database_exposure: 0,
        missing_auth: 0,
        missing_rate_limit: 0,
        other: 0,
      },
      highestSeverity: findings[0]?.severity ?? null,
    },
  };
}

function finding(severity: Finding["severity"]): Finding {
  return {
    id: `f:${severity}`,
    category: "other",
    severity,
    title: "test finding",
    detail: "test detail",
    fixPrompt: "test fix prompt",
  };
}

test("scoreReport returns 100 for a clean scan", () => {
  assert.equal(scoreReport(makeReport([])), 100);
});

test("scoreReport subtracts fixed penalties per severity", () => {
  assert.equal(scoreReport(makeReport([finding("low")])), 97);
  assert.equal(scoreReport(makeReport([finding("medium")])), 93);
  assert.equal(scoreReport(makeReport([finding("high")])), 85);
  assert.equal(scoreReport(makeReport([finding("critical")])), 70);
});

test("scoreReport floors at 0 rather than going negative", () => {
  const report = makeReport([finding("critical"), finding("critical"), finding("critical"), finding("critical")]);
  assert.equal(scoreReport(report), 0);
});

test("gradeForScore maps score ranges to letter grades", () => {
  assert.equal(gradeForScore(100), "A");
  assert.equal(gradeForScore(90), "A");
  assert.equal(gradeForScore(89), "B");
  assert.equal(gradeForScore(75), "B");
  assert.equal(gradeForScore(74), "C");
  assert.equal(gradeForScore(60), "C");
  assert.equal(gradeForScore(59), "D");
  assert.equal(gradeForScore(40), "D");
  assert.equal(gradeForScore(39), "F");
  assert.equal(gradeForScore(0), "F");
});

test("colorForScore buckets into green/yellow/red", () => {
  assert.equal(colorForScore(90), "#2ecc71");
  assert.equal(colorForScore(50), "#f5c518");
  assert.equal(colorForScore(10), "#ff4d4f");
});

test("badgeDataForReport combines score, grade and color", () => {
  const data = badgeDataForReport(makeReport([finding("high")]));
  assert.equal(data.score, 85);
  assert.equal(data.grade, "B");
  assert.equal(data.color, "#2ecc71");
});
