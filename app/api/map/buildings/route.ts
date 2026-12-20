import { parseCoordinateBody } from "@/lib/api/locationRequestBody";
import { API_RATE_LIMITS, checkRequestRateLimit } from "@/lib/api/rateLimit";
import { HttpBuildingProvider } from "@/lib/environment/buildings/providers/httpBuildingProvider";
import { compactBuildings, containsPoint, viewCell, type BuildingView } from "@/lib/map/buildingView";
import { listUsJurisdictionCoverage } from "@/lib/regions/usStates";

// Only coarse public map cells are shared. Never cache a request or caller location.
const cells = new Map<string, { expires: number; view: BuildingView }>();
const jurisdictions = listUsJurisdictionCoverage();

export async function POST(request: Request) {
  const limit = checkRequestRateLimit(request, API_RATE_LIMITS.buildings);
  const headers = { ...limit.headers, "Cache-Control": "private, no-store" };
  const empty = (status: number) => new Response(null, { status, headers });
  if (!limit.allowed) return empty(429);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      Number(request.headers.get("content-length")) > 256) return empty(400);
  const point = parseCoordinateBody(await request.json().catch(() => null));
  if (!point) return empty(400);
  const { id, center, bounds } = viewCell(point);
  if (center.longitude !== point.longitude || center.latitude !== point.latitude) return empty(400);
  if (!jurisdictions.some(({ bbox: [west, south, east, north] }) =>
    containsPoint({west, south, east, north}, center))) return empty(204);
  const hit = cells.get(id);
  if (hit && hit.expires > Date.now()) return Response.json(hit.view, { headers });
  const baseUrl = process.env.BUILDING_QUERY_SERVICE_URL;
  const authToken = process.env.BUILDING_QUERY_SERVICE_TOKEN;
  if (!baseUrl?.startsWith("https://") || !authToken ||
    !["http-overture", "building-query-service"].includes(process.env.BUILDING_PROVIDER ?? "")) return empty(503);
  try {
    const provider = new HttpBuildingProvider({
      baseUrl, authToken, requestTimeoutMs: 4500, maxResponseBytes: 4 * 1024 * 1024,
      // This Worker predates redirect:error. The provider rejects non-2xx responses.
      fetchImpl: (input, init) => fetch(input, { ...init, redirect: "manual" }),
    });
    const buildings = await provider.getBuildings(bounds, { signal: request.signal });
    const view = compactBuildings(buildings, bounds);
    if (cells.size >= 6) cells.delete(cells.keys().next().value!);
    cells.set(id, { expires: Date.now() + 900_000, view });
    return Response.json(view, { headers });
  } catch {
    return empty(503);
  }
}
