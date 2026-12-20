import { booleanPointInPolygon, lineIntersect, lineString, nearestPointOnLine, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { coordinateDistanceMeters } from "@/lib/weather/location";

type XY = [number, number];
type Feature = { id: number; line: XY[] };
type DoorPath = Feature & { building: number; door: number; sidewalk: number };
export type AccessIndex = {
  snapshot: string;
  bounds: [number, number, number, number];
  walks: Feature[];
  obstacles: Feature[];
  footprints: Feature[];
  links: DoorPath[];
  junctions?: DoorPath[];
};
export type AccessPoint = {
  target: Coordinate;
  meters: number;
} & ({
  kind: "entrance" | "sidewalk" | "junction";
  sidewalk: number;
  door?: number;
  evidence?: "marked-link" | "door-side";
} | { kind:"footpath"; path:number; evidence?:"between-junctions"; sidewalk?:never; door?:never }
  | {kind:"plaza path"; path:number; area:number; sidewalk?:never; door?:never}
  | {kind:"meeting point"; label:string; description:string; guide:string; sidewalk?:never; door?:never});
export type AccessSelection = Partial<Record<"origin" | "destination", AccessPoint>>;
const coord = ([longitude, latitude]: XY): Coordinate => ({ longitude, latitude });
const meters = (a: XY, b: XY) => coordinateDistanceMeters(coord(a), coord(b));
const project = (p: XY, line: XY[]) =>
  nearestPointOnLine(lineString(line), p, { units: "meters" }).geometry.coordinates as XY;

export function inBounds(p: Coordinate, [w,s,e,n]: AccessIndex["bounds"]) {
  return isValidCoordinate(p) && p.longitude >= w && p.longitude <= e &&
    p.latitude >= s && p.latitude <= n;
}

// These are user-selectable targets, never connectors or evidence of permission.
export function accessPoint(pin: Coordinate, index: AccessIndex, now = Date.now()): AccessPoint | null {
  const age = now - Date.parse(index.snapshot);
  if (!Number.isFinite(age) || age < 0 || age > 90 * 86400000 || !inBounds(pin, index.bounds)) return null;
  const p: XY = [pin.longitude, pin.latitude];
  const dy = 100 / 110000;
  const dx = dy / Math.cos(p[1] * Math.PI / 180);
  const nearby = ({ line }: Feature) => !(
    line.every(q => q[0] < p[0] - dx) || line.every(q => q[0] > p[0] + dx) ||
    line.every(q => q[1] < p[1] - dy) || line.every(q => q[1] > p[1] + dy));
  const footprints = index.footprints.filter(nearby);
  const buildings = footprints.filter(b => booleanPointInPolygon(p, polygon([b.line])));
  if (buildings.length > 1) return null;
  const home = buildings[0]?.id;
  const walls = footprints.filter(b => b.id !== home);
  const blocked = (path: XY[]) => {
    const trace = lineString(path);
    return [...walls, ...index.obstacles.filter(nearby)].some(f =>
      lineIntersect(trace, lineString(f.line)).features.length > 0 ||
      meters(path.at(-1)!, project(path.at(-1)!, f.line)) < 3);
  };
  const applicable = (l: DoorPath) => l.building === home && meters(p, l.line[0]) <= 35 &&
    l.line.every(q => meters(p, q) < 85);
  const links = index.links.filter(applicable);
  const junctions = index.junctions?.filter(applicable) ?? [];
  if (links.length + junctions.length > 1) return null;
  if (links.length === 1) {
    const link = links[0];
    if (blocked(link.line)) return null;
    return { kind: "entrance", target: coord(link.line[0]), meters: meters(p, link.line[0]),
      door: link.door, sidewalk: link.sidewalk };
  }

  // Do not jump to a farther sidewalk when the nearest one is ambiguous or blocked.
  const candidates = index.walks.filter(nearby).map(w => {
    const q = project(p, w.line);
    return { id: w.id, q, distance: meters(p, q) };
  }).filter(c => c.distance <= 39).sort((a,b) => a.distance - b.distance);
  if (junctions.length) {
    const link = junctions[0], junction = link.line.at(-1)!;
    const distance = meters(p, junction);
    if (distance > 35 || distance < 3 || blocked(link.line) || blocked([p, junction]) ||
      !candidates.some(c => c.id === link.sidewalk) ||
      candidates.some(c => c.id !== link.sidewalk && c.distance < distance + 4 && meters(junction, c.q) > 2)) return null;
    return { kind: "junction", target: coord(junction), meters: distance, sidewalk: link.sidewalk };
  }
  const first = candidates[0];
  if (!first || first.distance < 3 || first.distance > 35 ||
      candidates.some(c => c.distance < first.distance + 4 && meters(first.q, c.q) > 2) ||
      blocked([p, first.q])) return null;
  const target = { longitude: +first.q[0].toFixed(7), latitude: +first.q[1].toFixed(7) };
  return { kind: "sidewalk", target, meters: coordinateDistanceMeters(pin, target), sidewalk: first.id };
}

export function routeTargets(origin: Coordinate | null, destination: Coordinate | null,
  selected: AccessSelection, edits: { origin?: Coordinate; destination?: Coordinate } | null) {
  const used = { ...selected };
  if (edits?.origin) delete used.origin;
  if (edits?.destination) delete used.destination;
  return {
    start: edits?.origin ?? used.origin?.target ?? origin,
    end: edits?.destination ?? used.destination?.target ?? destination,
    used,
  };
}
