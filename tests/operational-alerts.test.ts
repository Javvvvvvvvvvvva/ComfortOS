import assert from "node:assert/strict";
import test from "node:test";
import { evaluateAlerts } from "@/lib/observability/alerts";
import { createRequestId, sanitizeServerLogFields } from "@/lib/observability/serverLog";
import { privacyContact } from "@/lib/health/privacyContact";
import { evaluateMvpReadiness } from "@/lib/health/readiness";
import { MapboxWalkingRoutingProvider } from "@/lib/routing/providers/mapboxWalkingRoutingProvider";
import { MapboxSearchBoxProvider } from "@/lib/geocoding/providers/mapboxSearchBoxProvider";

const now = Date.parse("2026-12-18T12:00:00Z");

test("real adapters emit only bounded upstream status labels, never a response, location or credential", async t => {
  const logs: string[] = [];
  t.mock.method(console,"warn",(row:string)=>logs.push(row));
  const accessToken = ["pk","offline",crypto.randomUUID()].join(".");
  let status = 403;
  const fetcher = (async (_input, init) => {
    assert.equal(init?.cache,"no-store");
    return new Response("private-message "+accessToken,{status});
  }) as typeof fetch;
  const point = {latitude:44.9778, longitude:-93.265};
  const routing = new MapboxWalkingRoutingProvider({accessToken,fetcher});
  await assert.rejects(routing.getWalkingRoute({origin:point,destination:{...point,latitude:44.98},
    departureTime:new Date(now).toISOString()}));
  const places = new MapboxSearchBoxProvider({accessToken,fetcher});
  status = 429;
  await assert.rejects(places.search("Private Query", point, {sessionToken:crypto.randomUUID()}));
  await assert.rejects(places.reverseGeocode(point));
  status = 500;
  await assert.rejects(places.reverseGeocode(point));
  assert.deepEqual(logs.map(row=>{const e=JSON.parse(row);return [e.meter,e.status]}),
    [["directions",403],["sessions",429],["reverse",429]]);
  assert.ok(!logs.join("").includes(accessToken));
  assert.doesNotMatch(logs.join(""), /44\.9778|Private Query|private-message|api\.mapbox|access_token/);
});

test("public support and an approval flag alone cannot expose a private contact or clear launch gates", () => {
  const env = { NODE_ENV:"production" as const, NEXT_PUBLIC_SUPPORT_URL:"https://github.com/project/issues",
    LEGAL_REVIEW_APPROVED:"true", OBSERVABILITY_PROVIDER:"  ", OBSERVABILITY_ALERTS_CONFIGURED:"true" };
  const { legal, observability } = evaluateMvpReadiness(env).subsystems;
  assert.equal(privacyContact(env),null);
  assert.equal(legal.productionReady,false);
  assert.equal(legal.mode,"contact-pending");
  assert.equal(observability.productionReady,false);
  const verified = {...env,PRIVACY_INBOX_VERIFIED:"true"};
  assert.equal(privacyContact(verified),"privacy@ahhway.com");
  assert.equal(evaluateMvpReadiness(verified).subsystems.legal.mode,"reply-pending");
  assert.equal(evaluateMvpReadiness(verified).subsystems.legal.productionReady,false);
  assert.equal(evaluateMvpReadiness({...verified,PRIVACY_REPLY_VERIFIED:"true",
    LEGAL_REVIEW_APPROVED:"false"}).subsystems.legal.productionReady,false);
  assert.equal(evaluateMvpReadiness({...env,PRIVACY_REPLY_VERIFIED:"true"}).subsystems.legal.productionReady,false);
  assert.equal(evaluateMvpReadiness({...verified,LEGAL_REVIEW_APPROVED:"false"}).subsystems.legal.productionReady,false);
});

test("unknown fields and malformed labels cannot enter alert logs", () => {
  assert.deepEqual(sanitizeServerLogFields({
    query:"Library", lat:44, lng:-93, postal:"example", raw:"redact", region:"block-123", ip:"192.0.2.1",
    provider:"https://example.test/?q=private", failureCategory:"provider error: example", requestId:"not valid",
    alertCount:-1, status:"private", meter:"sessions", used:320, limit:400, latencyMs:23.45, ready:false,
    resetAt:"2027-01-01T00:00:00.000Z",
  }),{meter:"sessions",used:320,limit:400,latencyMs:23.45,ready:false,resetAt:"2027-01-01T00:00:00.000Z"});
});
const event = (name: string, minutesAgo = 0) => ({
  service: "comfortos-web", event: name, timestamp: new Date(now - minutesAgo * 60_000).toISOString(),
});

test("a readiness heartbeat never counts as a route sample, alert or recovery", () => {
  for (const ready of [true,false]) {
    const check = {...event("readiness_checked"), ready, status:ready ? 200 : 503};
    assert.deepEqual(evaluateAlerts([check],now),evaluateAlerts([],now));
    const failed = event("fastest_route_failed");
    assert.deepEqual(evaluateAlerts([failed,check],now),evaluateAlerts([failed],now));
  }
});

test("alert windows keep upstream, app throttling and unrelated products separate", () => {
  const reject = (status:number, meter:string, age=0) => ({
    ...event("mapbox_upstream_rejected",age),status,meter,
  });
  const first = [reject(401,"directions"), reject(403,"sessions"),reject(403,"directions",6),
    reject(429,"sessions"), reject(429,"unknown"), {...event("weather_failed"),failureCategory:"cancelled"}];
  assert.deepEqual(evaluateAlerts(first,now).warnings,[]);
  const second = evaluateAlerts([...first,reject(403,"directions"),reject(429,"sessions")],now);
  assert.deepEqual(second.warnings,["mapbox_auth_directions","mapbox_throttled_sessions"]);
  assert.ok(second.routes.every(r=>r.successRatio===null && r.p95Ms===null));
});

test("service panels preserve missing samples and separate success rates from completed latency", () => {
  const report = evaluateAlerts([event("comfort_route_failed"),...([400,600,800].map(latencyMs=>({
    ...event("comfort_route_complete"),latencyMs
  }))), {...event("comfort_route_complete", 11),latencyMs:10500}],now);
  assert.equal(report.comfortP95Ms,10500);
  assert.deepEqual(report.routes.find(r=>r.service==="comfort_route"),{
    service:"comfort_route",minutes:10,requests:4,failed:1,successRatio:0.75,p50Ms:600,p95Ms:800,maxMs:800,
  });
  assert.equal(report.routes.find(r=>r.service==="weather")?.requests,0);
});

test("provider failure, comfort timeout risk and p95 produce separate local alerts", () => {
  const sample = [event("fastest_route_failed"), { ...event("comfort_route_complete"), latencyMs: 12_500 }];
  assert.deepEqual(evaluateAlerts(sample, now).warnings,
    ["fastest_route_failure_rate", "comfort_timeout_risk", "comfort_latency_p95"]);
  const valid = Array.from({ length: 19 }, () => event("fastest_route_complete"));
  assert.deepEqual(evaluateAlerts([...valid, sample[0], event("fastest_route_failed", 6),
    { ...event("fastest_route_failed"), failureCategory: "invalid_request" }], now).warnings, []);
});

test("two failed health probes alert, a newer success clears them, skipped cover is not failure", () => {
  const errors = [1, 2].map(t => ({ ...event("live_health_complete", t), buildingsReady: false }));
  assert.deepEqual(evaluateAlerts(errors, now).warnings, ["buildingsReady_failed"]);
  assert.deepEqual(evaluateAlerts([...errors, { ...event("live_health_complete"), buildingsReady: null }], now).warnings,
    ["buildingsReady_failed"]);
  assert.deepEqual(evaluateAlerts([...errors, { ...event("live_health_complete"), buildingsReady: true }], now).warnings, []);
  assert.deepEqual(evaluateAlerts([{ ...event("weather_complete"), alertsAvailable: false }], now).warnings,
    ["weather_alerts_unavailable"]);
});

test("caller-supplied free text cannot become a log correlation identifier", () => {
  const id = "private-example-place";
  assert.notEqual(createRequestId(new Request("https://example.test", { headers: { "x-request-id": id } })), id);
});

test("unused staged configuration cannot activate RC3 feeds or make a missing browser key ready", () => {
  const env = { NODE_ENV:"production" as const, NEXT_PUBLIC_BASEMAP_PROVIDER:"mapbox-managed",
    MAPBOX_ACCESS_TOKEN:"pk.fixture.server", COVERED_FEATURE_PROVIDER:"mapped-osm",
    WEATHER_OBSERVATION_FALLBACK:"metar", WZDX_CDOT_KEY:"unused" };
  const result = evaluateMvpReadiness(env);
  assert.equal(result.subsystems.coveredFeatures.mode, "disabled");
  assert.equal(result.subsystems.weather.mode, "nws");
  assert.equal(result.subsystems.basemap.productionReady, false);
  assert.equal(evaluateMvpReadiness({...env, REQUIRE_RAIN_COVER:"true"}).subsystems.coveredFeatures.productionReady,false);
  assert.doesNotMatch(JSON.stringify(result), /unused|fixture|metar|mapped-osm/);
});

test("unverified checks and unknown labels provide no positive evidence", () => {
  const sample = evaluateAlerts([event("untrusted"), event("weather_complete", 16)], now);
  assert.equal(sample.samples, 0);
  const checks = evaluateAlerts([{...event("live_health_complete"), basemapReady:null}], now);
  assert.deepEqual(checks.warnings, []);
  assert.ok(checks.routes.every(r => r.successRatio === null));
});

test("insecure or local service URLs and unapproved launch gates do not pass readiness", () => {
  for (const url of ["http://example.test", "https://localhost", "https://[::1]", "https://127.0.0.2"]) {
    const ready = evaluateMvpReadiness({ NODE_ENV: "production", BUILDING_PROVIDER: "building-query-service",
      BUILDING_QUERY_SERVICE_URL: url, BUILDING_QUERY_SERVICE_TOKEN: "fixture" });
    assert.equal(ready.subsystems.buildings.productionReady, false);
    assert.equal(ready.subsystems.legal.productionReady, false);
    assert.equal(ready.subsystems.observability.productionReady, false);
  }
});
