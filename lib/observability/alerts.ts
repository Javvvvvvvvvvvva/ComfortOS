export const COMFORT_ANALYSIS_TIMEOUT_MS = 12_000;

type Event = {
  timestamp: string;
  service: string;
  event: string;
  latencyMs?: number;
  failureCategory?: string;
  status?: number;
  meter?: string;
  buildingsReady?: boolean | null;
  basemapReady?: boolean | null;
  coveredFeaturesReady?: boolean;
  alertsAvailable?: boolean;
  observationFresh?: boolean;
};

// An offline evaluation of the documented windows, never a claim of external delivery.
export function evaluateAlerts(events: Event[], now = Date.now()) {
  const recent = events.filter(e => e?.service === "comfortos-web" &&
    /^(?:(?:fastest_route|comfort_route|weather|live_health)_(?:complete|failed)|mapbox_upstream_rejected|distributed_rate_limit_failed)$/.test(e.event) &&
    Date.parse(e.timestamp) <= now && Date.parse(e.timestamp) >= now - 15 * 60_000 &&
    e.failureCategory !== "cancelled" && e.failureCategory !== "aborted" &&
    e.failureCategory !== "invalid_request" && e.failureCategory !== "route_not_found");
  const select = (prefix: string, minutes: number) => recent.filter(e =>
    Date.parse(e.timestamp) >= now - minutes * 60_000 &&
    (e.event === prefix + "_complete" || e.event === prefix + "_failed"));
  const warnings: string[] = [];
  const routes = [];
  for (const [name, minutes, threshold] of [
    ["fastest_route", 5, 0.05], ["comfort_route", 10, 0.05], ["weather", 10, 0.10],
  ] as const) {
    const sample = select(name, minutes);
    const failed = sample.filter(e => e.event.endsWith("_failed")).length;
    if (failed > sample.length * threshold)
      warnings.push(name + "_failure_rate");
    const latency = sample.flatMap(e => e.event.endsWith("_complete") && Number.isFinite(e.latencyMs) &&
      e.latencyMs! >= 0 ? [e.latencyMs!] : []).sort((a,b) => a-b);
    const percentile = (p: number) => latency[Math.ceil(latency.length * p) - 1] ?? null;
    routes.push({ service: name, minutes, requests: sample.length, failed,
      successRatio: sample.length ? (sample.length - failed) / sample.length : null,
      p50Ms: percentile(0.5), p95Ms: percentile(0.95), maxMs: percentile(1) });
  }
  const comfort = select("comfort_route", 10);
  if (comfort.filter(e => (e.latencyMs ?? 0) >= COMFORT_ANALYSIS_TIMEOUT_MS).length > comfort.length * 0.02)
    warnings.push("comfort_timeout_risk");
  const durations = select("comfort_route", 15)
    .flatMap(e => e.event.endsWith("_complete") && Number.isFinite(e.latencyMs) ? [e.latencyMs!] : [])
    .sort((a, b) => a - b);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1] ?? null;
  if (p95 !== null && p95 > 10_000) warnings.push("comfort_latency_p95");
  const probes = select("live_health", 15).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  for (const key of ["buildingsReady", "basemapReady"] as const) {
    const measured = probes.filter(e => typeof e[key] === "boolean");
    if (measured.length >= 2 && measured.slice(0, 2).every(e => e[key] === false)) warnings.push(key + "_failed");
  }
  if (probes[0]?.coveredFeaturesReady === false) warnings.push("required_cover_failed");
  const weather = select("weather", 10).filter(e => e.event === "weather_complete")
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  if (weather[0]?.alertsAvailable === false) warnings.push("weather_alerts_unavailable");
  if (weather.length >= 2 && weather.slice(0, 2).every(e => e.observationFresh === false))
    warnings.push("weather_observations_delayed");
  if (recent.filter(e => e.event === "distributed_rate_limit_failed").length >= 2) warnings.push("edge_throttling_failed");
  // A single error, another meter, or an app-side 429 must not trigger an upstream burst.
  for (const meter of ["directions", "sessions", "reverse"]) {
    const rejected = recent.filter(e => e.event === "mapbox_upstream_rejected" &&
      e.meter === meter && Date.parse(e.timestamp) >= now - 5 * 60_000);
    if (rejected.filter(e => e.status === 401 || e.status === 403).length >= 2)
      warnings.push("mapbox_auth_" + meter);
    if (rejected.filter(e => e.status === 429).length >= 2)
      warnings.push("mapbox_throttled_" + meter);
  }
  return { samples: recent.length, routes, comfortP95Ms: p95, warnings };
}
