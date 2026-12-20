import { observeServiceEvent, serverTrace } from "./requestJournal";

export type ServerLogLevel = "info" | "warn" | "error";
export type ServerLogValue = string | number | boolean | null | undefined;

// An upstream rejection can be hidden by a fallback. Never log the URL or response.
export function recordMapboxRejection(
  meter: "directions" | "sessions" | "reverse",
  status: number,
) {
  if (status === 401 || status === 403 || status === 429) {
    logServerEvent("warn", "mapbox_upstream_rejected", { meter, status });
  }
}

// Only operational labels and aggregate measurements belong in application logs.
const FLAGS = new Set(["ready", "found", "alertsAvailable", "currentAvailable", "observationFresh",
  "routingReady", "weatherReady", "buildingsReady", "basemapReady", "coveredFeaturesReady",
  "coverReady", "buildingQuerySucceeded", "limitedData"]);
const COUNTS = new Set(["status", "resultCount", "alertCount", "forecastPointCount", "candidateCount",
  "managedRoutingRequests", "used", "limit"]);
const LABELS = new Set(["provider", "providerMode", "context", "failureCategory", "meter"]);
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createRequestId(request: Request) {
  const trace = serverTrace();
  if (trace) return trace;
  const supplied = request.headers.get("x-request-id")?.trim();
  return supplied && REQUEST_ID_PATTERN.test(supplied) ? supplied : crypto.randomUUID();
}

export function sanitizeServerLogFields(
  fields: Record<string, ServerLogValue>,
): Record<string, Exclude<ServerLogValue, undefined>> {
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      if (FLAGS.has(key)) return typeof value === "boolean" || value === null;
      if (COUNTS.has(key)) return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
      if (key === "latencyMs") return typeof value === "number" && Number.isFinite(value) && value >= 0;
      if (typeof value !== "string") return false;
      if (key === "requestId") return REQUEST_ID_PATTERN.test(value) || /^request-\d+$/.test(value);
      if (key === "resetAt") return /^\d{4}-\d\d-01T00:00:00\.000Z$/.test(value);
      return LABELS.has(key) && /^[a-z][a-z0-9_-]{0,47}$/i.test(value);
    }),
  ) as Record<string, Exclude<ServerLogValue, undefined>>;
}

export function logServerEvent(
  level: ServerLogLevel,
  event: string,
  fields: Record<string, ServerLogValue>,
) {
  const safe = sanitizeServerLogFields(fields);
  observeServiceEvent(event, safe);
  const payload = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    event,
    service: "comfortos-web",
    environment: process.env.COMFORTOS_ENVIRONMENT ?? process.env.NODE_ENV ?? "unknown",
    release: process.env.APP_VERSION ?? "development",
    ...safe,
  });

  if (level === "error") console.error(payload);
  else if (level === "warn") console.warn(payload);
  else console.info(payload);
}
