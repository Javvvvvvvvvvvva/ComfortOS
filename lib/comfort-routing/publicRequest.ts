import type { ComfortRouteComparisonRequest } from "@/lib/comfort-routing/service";

function capped(value: number | undefined, ceiling: number, minimum = 1) {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.min(ceiling, Math.max(minimum, value))
    : ceiling;
}

export function enforceServerWeatherForPublicRequest(
  request: ComfortRouteComparisonRequest,
): ComfortRouteComparisonRequest {
  const options = request.generationPolicy;
  return {
    origin: request.origin,
    destination: request.destination,
    departureTime: request.departureTime,
    waypoints: request.waypoints,
    generationMode: request.generationMode === "provider-only" || request.generationMode === "osrm-only"
      ? "provider-only" : "enhanced",
    // One fastest and one provider-alternative call plus at most four waypoints.
    // Keep server ranking defaults and never let a client expand the search budget.
    generationPolicy: {
      maxCandidateAttempts: capped(options?.maxCandidateAttempts, 4, 0),
      maxConcurrentCandidateRequests: capped(options?.maxConcurrentCandidateRequests, 3),
      maxEnvironmentAnalyzedCandidates: capped(options?.maxEnvironmentAnalyzedCandidates, 5),
      adaptiveAttempts: options?.adaptiveAttempts === true,
    },
    includeEnvironmentalDebug: request.includeEnvironmentalDebug === true,
    ...(request.includeBuildingView === true ? { includeBuildingView: true } : {}),
    weatherCoordinate: request.origin,
    weatherBundle: undefined,
  };
}
