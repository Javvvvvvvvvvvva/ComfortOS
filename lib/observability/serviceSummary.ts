import { evaluateAlerts } from "./alerts";

const services = ["fastest_route", "comfort_route", "weather"] as const;
type Sample = {
  operation: string;
  occurred_ms: number;
  status: number;
  latency_ms: number;
  outcome: string;
  observation_fresh?: number | null;
  alerts_available?: number | null;
  buildings_ok?: number | null;
  limited_data?: number | null;
  candidate_count?: number | null;
  routing_requests?: number | null;
  provider_auth_errors?: number;
  provider_rate_limits?: number;
};

// Input is one complete, de-duplicated journal read. Never export individual rows.
export function serviceSummary(rows: Sample[], now = Date.now()) {
  if (!Array.isArray(rows) || rows.length > 128 || rows.some(r =>
    !Number.isSafeInteger(r.occurred_ms) || !Number.isFinite(r.latency_ms) || r.latency_ms < 0 ||
    !Number.isInteger(r.status) || r.status < 100 || r.status > 599)) throw new Error("Invalid journal");
  const floor = now - 3_600_000;
  const partial = rows.length === 128 && rows.every(r => r.occurred_ms > floor);
  const hour = rows.filter(r => r.occurred_ms >= floor && r.occurred_ms <= now &&
    services.some(s => s === r.operation) && ![400, 404, 429].includes(r.status) &&
    !["invalid_request", "cancelled", "aborted", "route_not_found"].includes(r.outcome));
  const measured = (v?: number | null) => v === 1 ? true : v === 0 ? false : undefined;
  const result = evaluateAlerts(hour.map(r => ({
    service: "comfortos-web",
    timestamp: new Date(r.occurred_ms).toISOString(),
    event: r.operation + (r.status >= 200 && r.status < 300 ? "_complete" : "_failed"),
    latencyMs: r.latency_ms,
    observationFresh: measured(r.observation_fresh),
    alertsAvailable: measured(r.alerts_available),
  })), now);
  const views = services.map(service => {
    const requests = hour.filter(r => r.operation === service);
    const ok = requests.filter(r => r.status >= 200 && r.status < 300);
    const times = ok.map(r => r.latency_ms).sort((a, b) => a - b);
    const quantile = (q: number) => times[Math.ceil(q * times.length) - 1] ?? null;
    const values = (key: keyof Sample) => ok.map(r => r[key])
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const total = (key: keyof Sample) => values(key).length ? values(key).reduce((a, b) => a + b) : null;
    const ratio = (key: keyof Sample) => values(key).length ? total(key)! / values(key).length : null;
    return {
      service, requests: requests.length, failed: requests.length - ok.length,
      successRatio: requests.length ? ok.length / requests.length : null,
      p50Ms: quantile(0.5), p95Ms: quantile(0.95), maxMs: quantile(1),
      ...(service === "comfort_route" && { candidates: total("candidate_count"),
        managedRequests: total("routing_requests"), limitedRate: ratio("limited_data"),
        buildingsRate: ratio("buildings_ok") }),
      ...(service === "weather" && { freshRate: ratio("observation_fresh"),
        alertsRate: ratio("alerts_available") }),
    };
  });
  return { partial, views, windows: result.routes, warnings: partial ? null : result.warnings };
}
