import { createInterface } from "node:readline";
import { evaluateAlerts } from "../lib/observability/alerts.ts";

const events = [];
let invalid = 0;
for await (const line of createInterface({ input: process.stdin })) {
  try {
    const e = JSON.parse(line);
    if (!e || typeof e.event !== "string" || !Number.isFinite(Date.parse(e.timestamp))) {
      invalid++;
      continue;
    }
    events.push(e);
  } catch {
    invalid++;
  }
}
const report = evaluateAlerts(events);
console.log(JSON.stringify({ ...report, invalid }));
if (report.warnings.length) process.exitCode = 1;
else if (invalid || report.routes.some(row => !row.requests)) process.exitCode = 2;
