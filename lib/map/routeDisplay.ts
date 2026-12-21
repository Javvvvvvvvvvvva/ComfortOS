import type { Coordinate, LineStringGeometry } from "@/lib/geo/types";
import type { PlaceResult } from "@/lib/geocoding/types";
import type { AnalyzedRouteCandidate, ComfortRouteComparisonResult } from "@/lib/comfort-routing/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { endpointOffsets, pickCloser, SHOW_GAP_METERS } from "@/lib/routing/endpointFit";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import type { AccessPoint, AccessSelection } from "@/lib/routing/pedestrianAccess";
import { gapFootprint, type GapReview } from "@/lib/routing/gapReview";

export function adjustmentGap(endpoint: ReturnType<typeof routeEndpoints>["origin"], chosen?: AccessPoint) {
  if (!endpoint) return null;
  if (chosen) {
    const meters = coordinateDistanceMeters(chosen.target, endpoint.point);
    if (meters > 3) return { meters, reference: "selected point" };
  }
  return endpoint.gapMeters ? { meters: endpoint.gapMeters, reference: "original pin" } : null;
}

// Reverse geocoding names a nearby feature, not necessarily the point tapped.
export function labelPin(current: PlaceResult | null, pin: PlaceResult, nearby: PlaceResult) {
  if (current !== pin) return current;
  return { ...pin, name: `Near ${nearby.name}`, address: nearby.address ?? pin.address };
}

function endpoint(pin: Coordinate | null, position?: [number, number]) {
  if (!position) return null;
  const point = { longitude: position[0], latitude: position[1] };
  if (!isValidCoordinate(point)) return null;
  const offset = pin && isValidCoordinate(pin) ? coordinateDistanceMeters(pin, point) : null;
  // Presentation only: avoid a second symbol for sub-marker differences at fit zoom.
  return { point, gapMeters: offset !== null && offset >= SHOW_GAP_METERS ? Math.round(offset) : null };
}

// In CSS pixels the two radii plus the pin's white outline occupy 20px.
// Allow for marker rounding, then separate a little later to avoid zoom flicker.
export function groupStartPin(
  start: { x: number; y: number },
  pin: { x: number; y: number },
  grouped: boolean,
) {
  return Math.hypot(start.x - pin.x, start.y - pin.y) < (grouped ? 26 : 23);
}

export function routeEndpoints(
  geometry: LineStringGeometry | null,
  origin: Coordinate | null,
  destination: Coordinate | null,
) {
  const line = geometry?.coordinates;
  return {
    origin: endpoint(origin, line?.[0]),
    destination: endpoint(destination, line?.at(-1)),
  };
}

export function closerWalk(
  comparison: ComfortRouteComparisonResult | null,
  start: Coordinate | null,
  end: Coordinate | null,
  selected: AccessSelection = {},
  review?: GapReview,
) {
  if (!comparison || !start || !end) return null;
  const eligible = comparison.candidates.filter(c => c.metrics.detourEligible);
  if (comparison.pinAlternative?.metrics.detourEligible) eligible.push(comparison.pinAlternative);
  // Suppress only the pin-distance bonus. Do not edit geometry or rank
  // environmental alternatives using an off-route straight line.
  const checked = !review || selected.origin ? eligible : eligible.filter(c => {
    const first = c.route.geometry.coordinates[0];
    return first && !gapFootprint(review,start,{longitude:first[0],latitude:first[1]});
  });
  if (!selected.origin && !selected.destination) return pickCloser(comparison.comfort.route, checked, start, end);
  // Compare whole routes against the requested targets, while protecting both
  // original pins from regressions. Never combine pieces of different walks.
  const original = endpointOffsets(comparison.comfort.route.geometry, start, end);
  if (!original) return null;
  const safe = checked.filter(c => {
    const gap = endpointOffsets(c.route.geometry, start, end);
    return gap && gap.start <= original.start && gap.end <= original.end;
  });
  const closer = pickCloser(comparison.comfort.route, safe,
    selected.origin?.target ?? start, selected.destination?.target ?? end);
  return closer && { ...closer, selectedTargets: true };
}

export function displayedWalks(comparison: ComfortRouteComparisonResult, closer: AnalyzedRouteCandidate | undefined) {
  const visible = comparison.candidates.filter(c => c.role !== "alternative");
  if (closer?.role === "alternative") visible.push(closer);
  return visible;
}

export function pinTradeoff(walk: AnalyzedRouteCandidate, reference: AnalyzedRouteCandidate) {
  const seconds = Math.round(walk.route.durationSeconds - reference.route.durationSeconds);
  const meters = Math.round(walk.route.distanceMeters - reference.route.distanceMeters);
  return [
    seconds ? `${seconds > 0 ? "+" : ""}${seconds} sec` : "",
    meters ? `${meters > 0 ? "+" : ""}${meters} m` : "",
  ].filter(Boolean).join(" / ");
}

export type DisplayRoute = {
  id: string;
  role: "fastest" | "comfort" | "fastest-and-comfort" | "alternative";
  geometry: LineStringGeometry;
  selected: boolean;
};

export function routeLines(active: LineStringGeometry | null, comparisons: DisplayRoute[]) {
  if (!active) return [];
  // Keep the active geometry intact and on top, including shared streets.
  return [...comparisons.filter(r => !r.selected), {
    geometry: active, selected: true,
  }].map(({geometry, selected}) => ({
    type: "Feature" as const, properties: { selected }, geometry,
  }));
}
