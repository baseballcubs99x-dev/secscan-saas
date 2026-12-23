import { NextResponse } from "next/server";
import { getScan } from "../../../lib/store";
import { badgeDataForReport } from "../../../lib/badge";

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

// Never embed finding titles/details here, even for an unlocked scan — the
// badge is a public image anyone can view, so it only ever shows the score.
function renderBadgeSvg(label: string, score: number, grade: string, color: string): string {
  const width = 200;
  const height = 40;
  const scoreText = escapeXml(`${score}/100 (${grade})`);
  const labelText = escapeXml(label);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="${labelText}: ${scoreText}">
  <rect width="${width}" height="${height}" rx="6" fill="#161922" />
  <rect width="${width}" height="${height}" rx="6" fill="none" stroke="${color}" stroke-opacity="0.5" />
  <text x="10" y="16" font-family="-apple-system, Helvetica, Arial, sans-serif" font-size="11" fill="#cfd3dc">${labelText}</text>
  <text x="10" y="31" font-family="-apple-system, Helvetica, Arial, sans-serif" font-size="14" font-weight="bold" fill="${color}">${scoreText}</text>
</svg>`;
}

function notFoundSvg(): NextResponse {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40" role="img" aria-label="Scan not found">
  <rect width="200" height="40" rx="6" fill="#161922" />
  <text x="10" y="24" font-family="-apple-system, Helvetica, Arial, sans-serif" font-size="12" fill="#8ab4f8">Scan not found</text>
</svg>`;
  return new NextResponse(svg, {
    status: 404,
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" },
  });
}

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  // The embed snippet uses /badge/{id}.svg so the <img> tag's extension
  // looks right; strip it back off before looking the scan up by id.
  const id = params.id.endsWith(".svg") ? params.id.slice(0, -4) : params.id;

  let record;
  try {
    record = await getScan(id);
  } catch {
    return notFoundSvg();
  }
  if (!record) return notFoundSvg();

  const { score, grade, color } = badgeDataForReport(record.report);
  const svg = renderBadgeSvg("Scanned by SecScan", score, grade, color);

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml",
      // Short cache: a re-scan can change the score, and this costs a DB read.
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
