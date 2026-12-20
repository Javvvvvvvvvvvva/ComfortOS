import { AsyncLocalStorage } from "node:async_hooks";

const operations = new Map([
  ["GET /api/health", "readiness"],
  ["GET /api/health/live", "live_health"],
  ["POST /api/weather", "weather"],
  ["POST /api/routes/walking", "fastest_route"],
  ["POST /api/routes/comfort-comparison", "comfort_route"],
  ["POST /api/geocoding/search", "search"],
  ["POST /api/geocoding/retrieve", "retrieve"],
  ["POST /api/geocoding/reverse", "reverse"],
]);
const failures = new Set(["routing_provider", "environment_or_provider", "weather_provider",
  "geocoding_provider", "invalid_request", "route_not_found", "unexpected"]);

// Only bounded values may cross the persistence boundary. No request/response bodies.
type Details = {
  trace: string;
  auth: number;
  throttled: number;
  failure?: string;
  candidates?: number;
  requests?: number;
  limited?: boolean;
  buildings?: boolean;
  fresh?: boolean;
  alerts?: boolean;
};
const current = new AsyncLocalStorage<Details>();

export function serverTrace() {
  return current.getStore()?.trace;
}

export function observeServiceEvent(event: string, values: Record<string, unknown>) {
  const details = current.getStore();
  if (!details) return;
  if (event === "mapbox_upstream_rejected") {
    if (values.status === 401 || values.status === 403) details.auth++;
    if (values.status === 429) details.throttled++;
    return;
  }
  const reason = values.failureCategory;
  if (typeof reason === "string" && failures.has(reason)) details.failure = reason;
  const count = (n: unknown) => typeof n === "number" &&
    Number.isSafeInteger(n) && n >= 0 && n <= 1000 ? n : undefined;
  details.candidates = count(values.candidateCount);
  details.requests = count(values.managedRoutingRequests);
  if (typeof values.limitedData === "boolean") details.limited = values.limitedData;
  const buildings = values.buildingQuerySucceeded ?? values.buildingsReady;
  if (typeof buildings === "boolean") details.buildings = buildings;
  if (typeof values.observationFresh === "boolean") details.fresh = values.observationFresh;
  if (typeof values.alertsAvailable === "boolean") details.alerts = values.alertsAvailable;
}

type Database = {
  prepare(sql: string): { bind(...args: (number | string | null)[]): { run(): Promise<unknown> } };
};

// Select the next slot inside one atomic statement, including concurrent writes.
const write = `
  INSERT INTO service_events
    (slot, occurred_ms, trace, operation, status, latency_ms, outcome,
     candidate_count, routing_requests, limited_data, buildings_ok, observation_fresh,
     alerts_available, provider_auth_errors, provider_rate_limits)
  VALUES (
    CASE WHEN (SELECT count(*) FROM service_events) < 128 THEN
      (SELECT coalesce(max(slot), 0) + 1 FROM service_events)
    ELSE (SELECT slot FROM service_events ORDER BY occurred_ms, slot LIMIT 1) END,
    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(slot) DO UPDATE SET
    occurred_ms=excluded.occurred_ms, trace=excluded.trace, operation=excluded.operation,
    status=excluded.status, latency_ms=excluded.latency_ms, outcome=excluded.outcome,
    candidate_count=excluded.candidate_count, routing_requests=excluded.routing_requests,
    limited_data=excluded.limited_data, buildings_ok=excluded.buildings_ok,
    observation_fresh=excluded.observation_fresh, alerts_available=excluded.alerts_available,
    provider_auth_errors=excluded.provider_auth_errors, provider_rate_limits=excluded.provider_rate_limits
  WHERE excluded.occurred_ms >= service_events.occurred_ms`;

function flag(value?: boolean) {
  return value === undefined ? null : Number(value);
}

async function persist(db: Database, operation: string, details: Details, status: number,
  start: number, outcome: string) {
  try {
    await db.prepare(write).bind(
      Date.now(), details.trace, operation, status, Math.max(0, Math.round(performance.now() - start)),
      outcome, details.candidates ?? null, details.requests ?? null, flag(details.limited),
      flag(details.buildings), flag(details.fresh), flag(details.alerts), details.auth, details.throttled,
    ).run();
  } catch {
    console.warn(JSON.stringify({ service: "comfortos-web", event: "journal_write_failed",
      timestamp: new Date().toISOString(), operation }));
  }
}

export async function withRequestJournal(request: Request, db: Database | undefined,
  defer: (task: Promise<void>) => void, run: () => Promise<Response>) {
  const operation = operations.get(request.method + " " + new URL(request.url).pathname);
  if (!operation || !db) return run();
  const details: Details = { trace: crypto.randomUUID(), auth: 0, throttled: 0 };
  return current.run(details, async () => {
    const start = performance.now();
    let status = 500;
    let outcome = "handler_exception";
    try {
      const response = await run();
      status = response.status;
      outcome = details.failure ?? (
        status === 429 ? "rate_limited" :
        status === 503 && response.headers.has("retry-after") ? "edge_unavailable" :
        status >= 400 && status < 500 ? "request_rejected" :
        status === 503 && operation === "readiness" ? "release_hold" :
        status === 503 && operation === "live_health" ? "probe_not_ready" :
        response.ok ? "ok" : "http_error"
      );
      response.headers.set("X-Request-Id", details.trace);
      return response;
    } finally {
      defer(persist(db, operation, details, status, start, outcome));
    }
  });
}
