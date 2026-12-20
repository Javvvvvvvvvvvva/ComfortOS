import { booleanPointInPolygon, lineIntersect, lineString, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import { inBounds, type AccessIndex } from "./pedestrianAccess";

type XY = [number, number];
export type GapReview = Pick<AccessIndex, "bounds" | "snapshot" | "footprints"> & { pin: Coordinate };

// Retain only local rings, not the region. Missing evidence never authorizes a link.
export function reviewArea(pin: Coordinate, index: AccessIndex): GapReview | undefined {
  const {longitude:x, latitude:y} = pin;
  const dy = 100 / 110000, dx = dy / Math.cos(y * Math.PI / 180);
  const footprints = index.footprints.filter(({line}) => !(
    line.every(p => p[0] < x-dx) || line.every(p => p[0] > x+dx) ||
    line.every(p => p[1] < y-dy) || line.every(p => p[1] > y+dy)));
  if (footprints.length) return {pin, bounds:index.bounds, snapshot:index.snapshot, footprints};
}

// Inspect the *missing* portion only, never the route itself. A footprint is
// cartographic evidence, not proof that a person can or cannot pass through.
export function gapFootprint(review: GapReview | undefined, pin: Coordinate, point: Coordinate, now=Date.now()) {
  if (!review || review.pin.latitude !== pin.latitude || review.pin.longitude !== pin.longitude ||
      !inBounds(pin,review.bounds) || !inBounds(point,review.bounds)) return;
  const age = now - Date.parse(review.snapshot);
  const meters = coordinateDistanceMeters(pin,point);
  if (!Number.isFinite(age) || age < 0 || age > 90*86400000 || meters < 1 || meters > 100) return;
  const a:XY = [pin.longitude,pin.latitude], b:XY = [point.longitude,point.latitude];
  const gap = lineString([a,b]);
  const axis = Math.abs(b[0]-a[0]) > Math.abs(b[1]-a[1]) ? 0 : 1;
  for (const feature of review.footprints) {
    const ring = feature.line;
    if (ring.length < 4 || ring[0][0] !== ring.at(-1)![0] || ring[0][1] !== ring.at(-1)![1] ||
        ring.some(([x,y]) => !Number.isFinite(x) || !Number.isFinite(y))) continue;
    const shape = polygon([ring]);
    if (booleanPointInPolygon(a,shape) || booleanPointInPolygon(b,shape)) continue;
    const hits = lineIntersect(gap,lineString(ring)).features
      .map(hit => hit.geometry.coordinates).sort((p,q) => p[axis]-q[axis]);
    // A touch or a shared edge is insufficient. Check each interior interval,
    // including disjoint crossings of a concave outline.
    for (let i=1; i<hits.length; i++) {
      const u=hits[i-1], v=hits[i];
      const length = meters * Math.abs((v[axis]-u[axis]) / (b[axis]-a[axis]));
      if (length >= 0.5 && booleanPointInPolygon([(u[0]+v[0])/2,(u[1]+v[1])/2],shape,
          {ignoreBoundary:true})) return feature;
    }
  }
}
