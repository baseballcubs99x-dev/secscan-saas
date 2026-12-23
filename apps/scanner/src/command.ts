import { parseArgs } from "node:util";
import type { ScanReport } from "@secscan/shared/types";
import type { ScanMode } from "./context";
import { cleanText } from "./scoring";

export const HELP = `Usage: secscan [--active] <url>

Scans a website and prints a JSON report.

  <url>       A site address, such as example.com or https://example.com
  --active    Also probe the database, API routes and login routes.
              Only for sites you own or have permission to test.
  -h, --help  Show this help

Without --active, the scan only reads the page and its own scripts.

Exit codes: 0 scan finished (with or without findings), 1 scan failed,
2 wrong usage.
`;

const ACTIVE_NOTICE =
  "Active mode: only for sites you own or have permission to test.\n";

export interface CommandDeps {
  scan: (url: string, options: { mode: ScanMode }) => Promise<ScanReport>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

/** Runs the command and returns its exit code. Only the report or help goes to stdout. */
export async function runCommand(args: string[], deps: CommandDeps): Promise<number> {
  let url: string;
  let mode: ScanMode;
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        active: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
    if (values.help) {
      deps.stdout(HELP);
      return 0;
    }
    if (positionals.length !== 1) throw new Error("Give one site address.");
    url = parseTarget(positionals[0]);
    mode = values.active ? "active" : "passive";
  } catch (error) {
    deps.stderr(`secscan: ${messageOf(error)}\nRun secscan --help for usage.\n`);
    return 2;
  }

  if (mode === "active") deps.stderr(ACTIVE_NOTICE);
  try {
    const report = await deps.scan(url, { mode });
    deps.stdout(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  } catch (error) {
    deps.stderr(`secscan: scan failed: ${messageOf(error)}\n`);
    return 1;
  }
}

/** Accepts a full http(s) URL or a bare domain, which gets https. */
function parseTarget(input: string): string {
  const text = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  // Messages don't repeat the input: it may hold a password.
  if (!URL.canParse(withScheme)) throw new Error("That is not a valid site address.");
  const url = new URL(withScheme);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http and https addresses can be scanned.");
  }
  if (url.username || url.password) {
    throw new Error("Remove the username and password from the address.");
  }
  return url.href;
}

/** Error text can include words from the scanned site, so keep it to one clean line. */
function messageOf(error: unknown): string {
  return cleanText(error instanceof Error ? error.message : String(error), 300) || "unknown error";
}
