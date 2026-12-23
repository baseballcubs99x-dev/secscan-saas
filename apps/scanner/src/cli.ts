#!/usr/bin/env tsx
import { runCommand } from "./command";
import { runScan } from "./index";

runCommand(process.argv.slice(2), {
  scan: runScan,
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
}).then((code) => {
  // Not process.exit(): that can cut off a long report on a pipe.
  process.exitCode = code;
});
