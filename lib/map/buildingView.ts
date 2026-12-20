import type { BoundingBox, Building } from "@/lib/environment/buildings/types";
import type { Coordinate } from "@/lib/geo/types";
import { isValidCoordinate } from "@/lib/geo/validation";

export type Block = {
  rings: [number, number][][];
  height: number;
  base: number;
  estimated: boolean;
};
export type BuildingView = { bounds: BoundingBox; blocks: Block[]; partial: boolean };
export const MIN_BUILDING_ZOOM = 14;
export const BUILDING_PITCH = 34;

// Query a fixed, coarse area, never a GPS fix or the actual viewport corners.
export function viewCell(point: Coordinate) {
  const lng = Math.round(point.longitude * 200);
  const lat = Math.round(point.latitude * 200);
  const x = lng / 200;
  const y = lat / 200;
  return {
    id: `${lng}:${lat}`, center: { longitude: x, latitude: y },
    bounds: { west: x - 0.009, east: x + 0.009, south: y - 0.007, north: y + 0.007 },
  };
}

export function containsPoint(b: BoundingBox, p: Coordinate, inset = 0) {
  return p.latitude >= b.south + inset && p.latitude <= b.north - inset &&
    p.longitude >= b.west + inset && p.longitude <= b.east - inset;
}

export function compactBuildings(buildings: Building[], bounds: BoundingBox): BuildingView {
  const blocks: Block[] = [];
  let vertices = 0;
  const centerX = (bounds.west + bounds.east) / 2;
  const centerY = (bounds.south + bounds.north) / 2;
  const cos = Math.cos(centerY * Math.PI / 180);
  const distance = (item: Building) => {
    const p = item.footprint?.type === "Polygon" ? item.footprint.coordinates?.[0]?.[0]
      : item.footprint?.coordinates?.[0]?.[0]?.[0];
    return p ? ((p[0] - centerX) * cos) ** 2 + (p[1] - centerY) ** 2 : Infinity;
  };
  const ordered = buildings.length > 1200
    ? [...buildings].sort((a, b) => distance(a) - distance(b)) : buildings;
  for (const item of ordered) {
    const height = item.heightMeters;
    const base = item.minHeightMeters ?? 0;
    if (!["provider", "measured", "floors-derived"].includes(item.heightSource) ||
        !height || !Number.isFinite(height) ||
        !Number.isFinite(base) || base < 0 || base >= height || height > 1000) continue;
    const shape = item.footprint;
    const polygons = shape?.type === "MultiPolygon" ? shape.coordinates :
      shape?.type === "Polygon" ? [shape.coordinates] : [];
    for (const polygon of polygons) {
      if (!Array.isArray(polygon) || !polygon.length) continue;
      const rings: Block["rings"] = [];
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 4 || ring.length > 1200 ||
          !ring.every(p => Array.isArray(p) && isValidCoordinate({longitude:p[0], latitude:p[1]})) ||
          ring[0][0] !== ring.at(-1)?.[0] || ring[0][1] !== ring.at(-1)?.[1]) break;
        rings.push(ring.slice(0, -1).map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]));
      }
      if (!rings.length || rings.length !== polygon.length) continue;
      vertices += rings.reduce((n, r) => n + r.length, 0);
      if (blocks.length >= 1200 || vertices > 24_000) {
        return {bounds, blocks, partial: true};
      }
      blocks.push({rings, height, base, estimated: item.heightSource === "floors-derived"});
    }
  }
  return {bounds, blocks, partial: false};
}

export function preferFlat(device: { memory?: number; cores?: number; saveData?: boolean; reduced: boolean }) {
  return device.reduced || device.saveData === true ||
    (device.memory != null && device.memory <= 4) ||
    (device.cores != null && device.cores <= 4);
}
