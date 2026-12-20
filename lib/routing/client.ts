import type { RouteRequest, RouteResult } from "./types";
import type {
  ComfortRouteComparisonRequest,
} from "@/lib/comfort-routing/service";
import type { ComfortRouteComparisonResult } from "@/lib/comfort-routing/types";

// An intermediary can reject the request with an empty body or an HTML page.
async function routingPayload<T>(response: Response, fallback: string): Promise<T> {
  const payload = await response.json().catch((error: unknown) => {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return null;
  });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(fallback);
  }
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" && payload.error.trim() ? payload.error : fallback);
  }
  return payload;
}

export async function requestFastestWalkingRoute(
  request: RouteRequest,
  signal?: AbortSignal,
): Promise<RouteResult> {
  const response = await fetch("/api/routes/walking", {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
    cache: "no-store",
  });

  const fallback = "Unable to calculate a walking route. Check both points and try again.";
  const payload = await routingPayload<{ route?: RouteResult }>(response, fallback);
  if (!payload.route) throw new Error(fallback);

  return payload.route;
}

export async function requestComfortRouteComparison(
  request: ComfortRouteComparisonRequest,
  signal?: AbortSignal,
): Promise<ComfortRouteComparisonResult> {
  const response = await fetch("/api/routes/comfort-comparison", {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
    cache: "no-store",
  });

  const fallback = "Unable to compare walking routes. Please try again.";
  const payload = await routingPayload<{ comparison?: ComfortRouteComparisonResult }>(response, fallback);
  if (!payload.comparison) throw new Error(fallback);

  return payload.comparison;
}
