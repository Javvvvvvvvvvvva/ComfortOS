import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { serverTrace, withRequestJournal } from "@/lib/observability/requestJournal";
import { createRequestId, logServerEvent, recordMapboxRejection } from "@/lib/observability/serverLog";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("drizzle/0001_curved_oracle.sql", "utf8"));
  return {
    prepare(sql: string) {
      return { bind: (...args: (string | number | null)[]) => ({
        run: async () => db.prepare(sql).run(...args),
      }) };
    },
    rows: () => db.prepare("SELECT * FROM service_events").all(),
    close: () => db.close(),
  };
}

test("concurrent request journals keep upstream errors, timing and sensitive data isolated", async t => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "info", () => {});
  const db = database();
  t.after(db.close);
  const jobs: Promise<void>[] = [];
  const forged = crypto.randomUUID();
  const responses = await Promise.all(["weather", "routes/comfort-comparison"].map((path, index) => {
    const req = new Request("https://example.test/api/" + path + "?redact", {
      method: "POST", headers: { "X-Request-Id": forged }, body: "private-place",
    });
    return withRequestJournal(req, db, task => jobs.push(task), async () => {
      const requestId = createRequestId(req);
      await Promise.resolve();
      assert.equal(requestId, serverTrace());
      if (index) {
        recordMapboxRejection("directions", 403);
        recordMapboxRejection("directions", 429);
        logServerEvent("info", "comfort_route_complete", { requestId, candidateCount: 3,
          managedRoutingRequests: 6, buildingQuerySucceeded: false, limitedData: true });
      } else {
        logServerEvent("info", "weather_complete", { requestId, alertsAvailable: false,
          observationFresh: true, query: "private-place", failureCategory: "redact" });
      }
      return Response.json({query: "private-place"});
    });
  }));
  await Promise.all(jobs);
  const rows = db.rows();
  assert.equal(rows.length, 2);
  assert.equal(serverTrace(), undefined);
  const [weather, comparison] = responses.map(r => rows.find(row => row.trace === r.headers.get("x-request-id"))!);
  assert.equal(weather.operation, "weather");
  assert.equal(weather.observation_fresh, 1);
  assert.equal(weather.alerts_available, 0);
  assert.equal(weather.provider_auth_errors, 0);
  assert.equal(comparison.provider_auth_errors, 1);
  assert.equal(comparison.provider_rate_limits, 1);
  assert.equal(comparison.routing_requests, 6);
  assert.equal(comparison.buildings_ok, 0);
  assert.equal(comparison.candidate_count, 3);
  assert.equal(comparison.limited_data, 1);
  assert.equal(comparison.alerts_available, null);
  assert.ok(!JSON.stringify(rows).includes(forged));
  assert.doesNotMatch(JSON.stringify(rows), /private-place|redact|example\.test/);
});

test("only monitored requests enter the 128-slot journal and older events roll off", async t => {
  const db = database();
  t.after(db.close);
  const jobs: Promise<void>[] = [];
  const send = (path: string) => withRequestJournal(new Request("https://example.test" + path), db,
    task => jobs.push(task), async () => new Response(null, {status: 200}));
  await send("/");
  await send("/api/weather");
  assert.equal(jobs.length, 0);
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-19T15:00Z") });
  for (let i = 0; i < 160; i++) {
    await send("/api/health");
    t.mock.timers.tick(10);
  }
  await Promise.all(jobs);
  const rows = db.rows();
  assert.equal(rows.length, 128);
  assert.equal(Math.min(...rows.map(r => Number(r.occurred_ms))), Date.now() - 1280);
});

test("journal storage errors cannot change a response or leak exception content", async t => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (message: string) => warnings.push(message));
  const jobs: Promise<void>[] = [];
  const response = await withRequestJournal(new Request("https://example.test/api/health"),
    {prepare() { throw new Error("private-message"); }}, task => jobs.push(task),
    async () => Response.json({ok: true}));
  await Promise.all(jobs);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true});
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /journal_write_failed/);
  assert.doesNotMatch(warnings[0], /private-message/);
});
