import type { Coordinate } from "@/lib/geo/types";

export const SEARCH_DEBOUNCE_MS = 550;
export const MIN_SEARCH_QUERY_LENGTH = 3;

export function normalizeSearchQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ");
}

export function shouldRequestSearch(query: string): boolean {
  return normalizeSearchQuery(query).length >= MIN_SEARCH_QUERY_LENGTH;
}

// Ranking needs a general area, not the exact point used for walking.
export function searchArea(point?: Coordinate): Coordinate | undefined {
  if (!point) return;
  return {
    latitude: Number(point.latitude.toFixed(2)),
    longitude: Number(point.longitude.toFixed(2)),
  };
}
