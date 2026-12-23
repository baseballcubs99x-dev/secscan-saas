#!/usr/bin/env node
import { runScan } from "./index";

const url = process.argv[2];
if (!url) {
  console.error("Usage: secscan <url>");
  process.exit(1);
}

runScan(url).then((report) => {
  console.log(JSON.stringify(report, null, 2));
});
