import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Miniflare, convertV4MiniflareOptions, Log, LogLevel } from "miniflare";
import { evaluateAlerts } from "../lib/observability/alerts.ts";

// Load the actual Worker, not just source modules. All outbound calls end here.
const root = resolve("dist/server");
const config = JSON.parse(readFileSync(resolve(root, "wrangler.json"), "utf8"));
const files = readdirSync(root, { recursive: true }).filter(f => f.endsWith(".js") && f !== config.main);
const tile = "pk.test." + crypto.randomUUID();
const server = "pk.test." + crypto.randomUUID();
const probe = crypto.randomUUID();
let mapRequests = 0;
let buildingStatus = 200;
let buildingReads = 0;
let unexpectedRedirects = 0;
const probes = [];
const runtime = new Miniflare(convertV4MiniflareOptions({
  handleStructuredLogs: ({ message }) => {
    if (!message.includes("readiness_checked") && !message.includes("live_health_complete")) return;
    probes.push(JSON.parse(message));
  },
  modulesRoot: root, host: "127.0.0.1", port: 0, cf: false, log: new Log(LogLevel.ERROR),
  modules: [config.main, ...files].map(f => ({ type: "ESModule", path: resolve(root, f) })),
  compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags,
  d1Databases: ["DB"], d1Persist: false,
  bindings: {
    MAPBOX_ACCESS_TOKEN: server, HEALTHCHECK_TOKEN: probe,
    MAPBOX_BROWSER_TILE_TOKEN: tile, MAPBOX_BROWSER_TILES_VERIFIED: "true",
    NEXT_PUBLIC_BASEMAP_PROVIDER: "mapbox-managed", ROUTING_PROVIDER: "mapbox-managed",
    GEOCODING_PROVIDER: "mapbox-managed", DISTRIBUTED_RATE_LIMIT_PROVIDER: "cloudflare-d1",
    RATE_LIMIT_HASH_SALT: crypto.randomUUID(), NEXT_PUBLIC_SUPPORT_URL: "https://example.test/contact",
    WEATHER_USER_AGENT: "Ahhway test (https://example.test)", BUILDING_PROVIDER: "http-overture",
    BUILDING_QUERY_SERVICE_TOKEN: crypto.randomUUID(), BUILDING_QUERY_SERVICE_URL: "https://buildings.invalid",
    COVERED_FEATURE_PROVIDER: "mapped-osm",
    PRIVACY_INBOX_VERIFIED: "true", PRIVACY_REPLY_VERIFIED: "true",
  },
  outboundService: async request => {
    const host = new URL(request.url).hostname;
    if (host === "other.invalid") unexpectedRedirects++;
    if (host === "api.mapbox.com") mapRequests++;
    if (host === "buildings.invalid") {
      const url = new URL(request.url);
      if (url.pathname === "/buildings") {
        buildingReads++;
        if (buildingStatus === 302) return Response.redirect("https://other.invalid/", 302);
        return Response.json({buildings:[{
          id: "internal-only", source: "test", confidence: 1, heightSource: "provider", heightMeters: 20,
          footprint: {type:"Polygon",coordinates:[[[-93.26,45],[-93.261,45],[-93.26,45.001],[-93.26,45]]]},
        }]}, {status:buildingStatus});
      }
      return Response.json({}, { status: buildingStatus });
    }
    return Response.json({}, { status: host === "api.weather.gov" ? 200 : 403 });
  },
}));
const get = (path, init) => runtime.dispatchFetch("https://example.test" + path, init);
async function matchingEvent(response) {
  const id = response.headers.get("x-request-id");
  assert.match(id, /^[0-9a-f-]{36}$/);
  for (let i = 0; i < 50 && !probes.some(e => e.requestId === id); i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const matches = probes.filter(e => e.requestId === id);
  assert.equal(matches.length, 1);
  return matches[0];
}
try {
  const db = await runtime.getD1Database("DB");
  for (const file of readdirSync("dist/.openai/drizzle").filter(n => n.endsWith(".sql")).sort()) {
    const sql = readFileSync(resolve("dist/.openai/drizzle", file), "utf8");
    for (const statement of sql.split("--> statement-breakpoint")) {
      if (statement.trim()) await db.prepare(statement.trim()).run();
    }
  }
  async function recordFor(id) {
    for (let i = 0; i < 50; i++) {
      const row = await db.prepare("SELECT * FROM service_events WHERE trace=?").bind(id).first();
      if (row) return row;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail("No matching service event");
  }
  const legacy = "https://ahhway.javacoding2022.chatgpt.site";
  const navigation = { headers: { "sec-fetch-dest": "document" }, redirect: "manual" };
  const entry = await runtime.dispatchFetch(legacy + "/?next=untrusted", navigation);
  assert.equal(entry.status, 302);
  assert.equal(entry.headers.get("location"), "https://ahhway.com/");
  assert.equal(entry.headers.get("referrer-policy"), "no-referrer");
  assert.ok(!(await entry.text()).includes(tile));
  const olderBrowser = await runtime.dispatchFetch(legacy + "/", {
    headers: { accept: "text/html,application/xhtml+xml" }, redirect: "manual",
  });
  assert.equal(olderBrowser.headers.get("location"), "https://ahhway.com/");
  const embedded = await runtime.dispatchFetch(legacy + "/?q=private", {
    headers: { "sec-fetch-dest": "iframe" }, redirect: "manual",
  });
  assert.equal(embedded.headers.get("location"), "https://ahhway.com/");
  assert.equal((await runtime.dispatchFetch(legacy + "/", {
    headers: { accept: "text/plain" }, redirect: "manual",
  })).status, 200);
  const destination = await runtime.dispatchFetch(entry.headers.get("location"), navigation);
  assert.equal(destination.status, 200);
  assert.equal(destination.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok((await destination.text()).includes(tile));
  assert.equal((await runtime.dispatchFetch(legacy + "/privacy", navigation)).status, 200);
  assert.equal((await runtime.dispatchFetch(legacy + "/api/health", navigation)).status, 503);
  const home = await (await get("/")).text();
  assert.ok(!home.includes("Try a Seattle demo") && home.includes(tile));
  assert.ok(!home.includes(server) && !home.includes(probe));
  const policy = await (await get("/privacy")).text();
  assert.ok(policy.includes("within 30 days") && policy.includes("personal Gmail") && policy.includes("mapbox.com/legal/dpa"));
  const support = await (await get("/support")).text();
  const healthPrivacy = await (await get("/health-privacy")).text();
  assert.ok(home.includes('href="/health-privacy"') && home.includes("Use location once"));
  assert.ok(healthPrivacy.includes("withdraw consent") && healthPrivacy.includes("within 30 days"));
  for (const page of [policy, support, healthPrivacy]) {
    assert.ok(page.includes("mailto:privacy@ahhway.com"));
    assert.doesNotMatch(page, /@gmail\.com/i);
  }
  assert.equal((await get("/api/map/tiles/1/1/1")).status, 410);
  const forged = crypto.randomUUID();
  const status = await get("/api/health", { headers: { "X-Request-Id": forged } });
  assert.equal(status.status, 503);
  assert.match(status.headers.get("cache-control"), /no-store/);
  const check = await matchingEvent(status);
  assert.notEqual(check.requestId, forged);
  assert.equal(check.event, "readiness_checked");
  assert.equal(check.ready, false);
  assert.equal(check.status, status.status);
  const heartbeat = await recordFor(check.requestId);
  assert.equal(heartbeat.outcome, "release_hold");
  assert.equal(heartbeat.status, 503);
  assert.equal(heartbeat.operation, "readiness");
  assert.ok(heartbeat.latency_ms >= 0);
  assert.deepEqual(Object.keys(check).sort(),
    ["environment", "event", "level", "ready", "release", "requestId", "service", "status", "timestamp"]);
  const { subsystems } = await status.json();
  assert.equal(subsystems.legal.mode, "review-pending");
  assert.deepEqual(Object.keys(subsystems).filter(key => !subsystems[key].productionReady), ["legal", "observability"]);
  assert.equal(subsystems.coveredFeatures.mode, "disabled");
  const configOnly = await (await get("/api/routes/routing-health")).json();
  assert.equal(configOnly.checksAreLive, false);
  assert.equal(configOnly.healthy, null);
  assert.equal((await get("/api/health/live")).status, 401);
  // Drive the real health handler and evaluate its logs; no external requests or alerts.
  for (const [code, warnings] of [[200, []], [503, []], [503, ["buildingsReady_failed"]], [200, []]]) {
    buildingStatus = code;
    const res = await get("/api/health/live", { headers: { authorization: "Bearer " + probe } });
    const live = await res.json();
    const event = await matchingEvent(res);
    assert.equal(event.event, "live_health_complete");
    assert.equal(event.buildingsReady, code === 200);
    const row = await recordFor(event.requestId);
    assert.equal(row.buildings_ok, Number(code === 200));
    assert.equal(live.status, code === 200 ? "unverified" : "not-ready");
    assert.equal(live.checks.routing.ok, null);
    assert.equal(live.checks.basemap.ok, null);
    const alert = evaluateAlerts(probes);
    assert.deepEqual(alert.warnings, warnings);
    assert.ok(alert.routes.every(r => r.successRatio === null));
  }
  assert.ok(!JSON.stringify(probes).includes(probe));
  const bad = await get("/api/weather?private=redact", {
    method: "POST", headers: { "content-type": "application/json", "x-request-id": forged },
    body: '{"coordinate":"private query"}',
  });
  assert.equal(bad.status, 400);
  const badRow = await recordFor(bad.headers.get("x-request-id"));
  assert.equal(badRow.operation, "weather");
  assert.equal(badRow.status, 400);
  assert.notEqual(badRow.trace, forged);
  assert.doesNotMatch(JSON.stringify(badRow), /private|query|redact|access_token|pk\.test/);
  const failedWeather = await get("/api/weather", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({coordinate:{longitude:-122.33,latitude:47.61}}),
  });
  assert.equal(failedWeather.status, 503);
  const failedRow = await recordFor(failedWeather.headers.get("x-request-id"));
  assert.equal(failedRow.outcome, "weather_provider");
  assert.doesNotMatch(JSON.stringify(failedRow), /47\.61|122\.33/);
  const view = longitude => get("/api/map/buildings", {
    method: "POST", headers: {"content-type":"application/json"},
    body: JSON.stringify({latitude:45,longitude}),
  });
  const first = await view(-93.26);
  assert.equal(first.status,200,
    `building view status=${first.status}, reads=${buildingReads}, limit=${first.headers.get("ratelimit-limit")}`);
  assert.match(first.headers.get("cache-control"), /no-store/);
  assert.equal(first.headers.get("ratelimit-limit"), "12");
  const model = await first.json();
  assert.equal(model.blocks[0].height,20);
  assert.ok(!JSON.stringify(model).includes("internal-only"));
  assert.equal((await view(-93.26)).status,200);
  assert.equal(buildingReads,1);
  buildingStatus = 503;
  assert.equal((await view(-93.27)).status,503);
  buildingStatus = 200;
  assert.equal((await view(-93.27)).status,200);
  assert.equal(buildingReads,3);
  buildingStatus = 302;
  assert.equal((await view(-93.28)).status,503);
  assert.equal(buildingReads,4);
  assert.equal(unexpectedRedirects,0);
  assert.equal(mapRequests, 0);
  console.log("Worker, policy, contact, release holds, correlated logs, outage and recovery, zero Mapbox probes: passed");
} finally {
  await runtime.dispose();
}
