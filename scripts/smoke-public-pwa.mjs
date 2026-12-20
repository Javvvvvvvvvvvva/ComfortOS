import { catalogObservation } from "./catalog-observation.mjs";

const baseUrl = (process.env.AHHWAY_PUBLIC_URL ?? "https://ahhway.com")
  .replace(/\/$/, "");

const checks = [];

await checkText("home", "/", "Ahhway");
await checkJson("manifest", "/manifest.webmanifest", (payload) => {
  assert(payload.short_name === "Ahhway", "manifest short name is not Ahhway");
  assert(payload.display === "standalone", "manifest is not standalone");
  assert(Array.isArray(payload.icons) && payload.icons.length >= 2, "manifest icons are missing");
});
await checkText("service-worker", "/sw.js", 'url.pathname.startsWith("/api/")');
await checkJson("regions", "/api/regions", (payload) => {
  assert(catalogObservation(200,payload) === "ok", "regional codes or coverage are incomplete");
});

const releaseHolds = await checkRoutingConfiguration();

console.log(JSON.stringify({ checkedAt: new Date().toISOString(), baseUrl, checks,
  releaseHolds, configurationReady: releaseHolds.length === 0, availabilityPassed: true, passed: releaseHolds.length === 0 }, null, 2));

if (releaseHolds.length) process.exitCode = 1;

// /routing-health in older deployments triggers a provider request. Never call it here.
async function checkRoutingConfiguration() {
  const response = await request("routing-config-only", "/api/health", {}, [200,503]);
  const payload = await response.json();
  const routing = payload.subsystems?.routing;
  assert(payload.checksAreLive === false && routing?.mode === "mapbox-managed" &&
    routing.productionReady === true, "managed routing is not configured");
  for (const key of ["routing", "weather", "geocoding", "basemap", "buildings", "rateLimiting", "legal", "observability"]) {
    const item = payload.subsystems[key];
    assert(item?.required === true && typeof item.productionReady === "boolean", "incomplete readiness data");
  }
  const failed = Object.entries(payload.subsystems).filter(([,s])=>s.required && !s.productionReady).map(([name])=>name);
  assert(failed.every(name=>["legal","observability"].includes(name)), "required service not configured");
  assert(response.status === (failed.length ? 503 : 200), "inconsistent readiness response");
  assert(payload.status === (failed.length ? "not-ready" : "ready"), "inconsistent readiness state");
  return failed;
}

async function checkJson(name, path, validate, init) {
  const response = await request(name, path, init);
  const payload = await response.json();
  validate(payload);
}

async function checkText(name, path, expected) {
  const response = await request(name, path);
  const body = await response.text();
  assert(body.includes(expected), `${name} response is missing expected content`);
}

async function request(name, path, init = {}, allowed = [200]) {
  const startedAt = performance.now();
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    redirect: "error",
    headers: { accept: path === "/" ? "text/plain" : "application/json, text/plain", ...init.headers },
    signal: AbortSignal.timeout(15_000),
  });
  const latencyMs = Math.round(performance.now() - startedAt);
  assert(allowed.includes(response.status), `${name} returned HTTP ${response.status}`);
  checks.push({ name, status: response.status, latencyMs });
  return response;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
