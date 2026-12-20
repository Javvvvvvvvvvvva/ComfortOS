import type { Coordinate, LineStringGeometry } from "@/lib/geo/types";
import { isLineStringGeometry, isValidCoordinate } from "@/lib/geo/validation";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import type { RouteResult } from "./types";

export const SHOW_GAP_METERS = 5;

export function endpointOffsets(geometry: LineStringGeometry, start: Coordinate, end: Coordinate) {
  if (!isValidCoordinate(start) || !isValidCoordinate(end) || !isLineStringGeometry(geometry)) return null;
  const line = geometry.coordinates;
  const [a, b] = line[0];
  const [c, d] = line[line.length - 1];
  const first = { longitude: a, latitude: b };
  const last = { longitude: c, latitude: d };
  if (!isValidCoordinate(first) || !isValidCoordinate(last)) return null;
  return {
    start: coordinateDistanceMeters(start, first),
    end: coordinateDistanceMeters(end, last),
  };
}

// Compare complete, unmodified walks against the same two pins, before rounding.
export function pickCloser<T extends { route: RouteResult }>(
  reference: RouteResult, candidates: T[], start: Coordinate, end: Coordinate,
) {
  const original = endpointOffsets(reference.geometry, start, end);
  if (!original || Math.max(original.start, original.end) < SHOW_GAP_METERS) return null;
  const options = [];
  for (const candidate of candidates) {
    const { geometry, distanceMeters, durationSeconds } = candidate.route;
    if (!Number.isFinite(distanceMeters) || distanceMeters <= 0 ||
        !Number.isFinite(durationSeconds) || durationSeconds <= 0) continue;
    const gaps = endpointOffsets(geometry, start, end);
    if (!gaps || gaps.start > original.start || gaps.end > original.end) continue;
    const reduction = original.start - gaps.start + original.end - gaps.end;
    if (reduction < SHOW_GAP_METERS) continue;
    options.push({ candidate, gaps, reduction, startReduction: original.start - gaps.start });
  }
  return options.sort((a, b) => b.reduction - a.reduction ||
    Math.max(a.gaps.start, a.gaps.end) - Math.max(b.gaps.start, b.gaps.end) ||
    a.candidate.route.durationSeconds - b.candidate.route.durationSeconds)[0] ?? null;
}
