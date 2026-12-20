import assert from "node:assert/strict";
import test from "node:test";
import { serviceSummary } from "@/lib/observability/serviceSummary";

test("private views isolate user traffic, missing values, old requests and incomplete journals", () => {
  const now = Date.now();
  const sample = { occurred_ms: now - 1000, latency_ms: 300, operation: "comfort_route",
    status: 200, outcome: "ok", trace: "never expose identifiers" };
  const summary = serviceSummary([sample, {...sample, status: 400}, {...sample, status: 429},
    {...sample, operation: "readiness", status: 503}, {...sample, operation: "weather", status: 503},
    {...sample, occurred_ms: now + 1}, {...sample, occurred_ms: now - 3_600_001}], now);
  assert.equal(summary.views[0].successRatio, null);
  assert.equal(summary.views[1].requests, 1);
  assert.equal(summary.views[1].p95Ms, 300);
  assert.equal(summary.views[1].limitedRate, null);
  assert.equal(summary.views[2].failed, 1);
  assert.deepEqual(summary.warnings, ["weather_failure_rate"]);
  assert.doesNotMatch(JSON.stringify(summary), /identifiers|trace|occurred_ms/);
  assert.equal(serviceSummary(Array(128).fill(sample), now).warnings, null);
  assert.throws(() => serviceSummary([{...sample, latency_ms: -1}], now));
});
