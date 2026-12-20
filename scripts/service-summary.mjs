import { createInterface } from "node:readline";
import { serviceSummary } from "../lib/observability/serviceSummary.ts";

try {
  const events = [];
  for await (const line of createInterface({ input: process.stdin })) {
    if (events.length === 128) throw new Error("Journal capacity exceeded");
    events.push(JSON.parse(line));
  }
  const result = serviceSummary(events);
  console.log(JSON.stringify(result));
  if (!result.warnings || result.windows.some(r => !r.requests)) process.exitCode = 2;
  if (result.warnings?.length) process.exitCode = 1;
} catch {
  console.error("Unable to read a complete service summary.");
  process.exitCode = 2;
}
