import assert from "node:assert/strict";
import test from "node:test";
import { requestComfortRouteComparison, requestFastestWalkingRoute } from "@/lib/routing/client";

const request = {
  origin: { latitude: 0, longitude: 0 },
  destination: { latitude: 0, longitude: 0.01 },
  departureTime: "2026-12-19T12:00:00Z",
};

test("empty, truncated and non-JSON replies never expose a parsing error or trigger retries", async t => {
  for (const [body, status] of [["", 403], ["<html>Bad gateway</html>", 502], ["{", 200], ["null", 200]] as const) {
    const call = t.mock.method(globalThis, "fetch", async () => new Response(body, { status }));
    await assert.rejects(requestFastestWalkingRoute(request), /^Error: Unable to calculate a walking route/);
    await assert.rejects(requestComfortRouteComparison(request), /^Error: Unable to compare walking routes/);
    assert.equal(call.mock.callCount(), 2);
    call.mock.restore();
  }
});

test("preserve structured route errors and an aborted response", async t => {
  const call = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "No walking route was found between these points." }, { status: 404 }));
  await assert.rejects(requestFastestWalkingRoute(request), /No walking route was found/);
  call.mock.restore();
  const abort = new DOMException("Cancelled", "AbortError");
  t.mock.method(globalThis, "fetch", async () => ({ json: async () => { throw abort; } }));
  await assert.rejects(requestComfortRouteComparison(request), { name: "AbortError" });
});
