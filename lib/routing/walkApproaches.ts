import { booleanPointInPolygon, lineIntersect, lineString, nearestPointOnLine, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import { unrestricted, type StreetExtract } from "./indexPedestrianWays";
import { inBounds, type AccessIndex, type AccessPoint } from "./pedestrianAccess";
import type { Footpaths } from "./indexFootpaths";

type XY = [number, number];
const units = { units: "meters" as const };
const asPin = ([longitude, latitude]: XY) => ({ longitude, latitude });
type SideEnd = { building: number; sidewalk: number; point: XY };
type PlazaLeg = { way: number; area: number; line: XY[] };
export type WalkApproaches = { ends: SideEnd[]; legs: PlazaLeg[] };

// Compute membership from source node IDs, never from a visual intersection.
export function indexApproaches({ nodes, ways }: StreetExtract, index: AccessIndex,
  areas: Footpaths["areas"]): WalkApproaches | undefined {
  const sides = new Set(index.walks.map(w => w.id));
  const neighbors = new Map<number, number[]>();
  for (const [id, w] of Object.entries(ways)) {
    for (const k of new Set(w.n)) neighbors.set(k, [...neighbors.get(k) ?? [], Number(id)]);
  }
  const at = (k: number) => neighbors.get(k) ?? [];
  const clean = (k: number) => {
    const t = nodes[k].t;
    return unrestricted(t) && !t.highway && !t.kerb && !t.crossing && !t.entrance && !t.door;
  };
  const ends: SideEnd[] = [];
  for (const {id} of index.footprints) {
    const {t, n} = ways[id];
    if (!unrestricted(t) || !/^(civic|library|museum|government|university|public|train_station)$/.test(t.building)) continue;
    const doors = [...new Set(n)].filter(k => nodes[k].t.entrance === "main");
    if (doors.length !== 1) continue;
    const door = doors[0], tag = nodes[door].t;
    if (!unrestricted(tag) || tag.crossing || tag.kerb || tag.highway || at(door).length !== 2) continue;
    const sidewalk = at(door).find(i => sides.has(i));
    if (!sidewalk || !unrestricted(ways[sidewalk].t) || ways[sidewalk].t.crossing) continue;
    const path = [...ways[sidewalk].n];
    if (path[0] !== door) path.reverse();
    if (path[0] !== door || new Set(path).size !== path.length ||
        !path.slice(1).every(k => clean(k) && at(k).every(i => sides.has(i)))) continue;
    if (!at(path.at(-1)!).some(i => i !== sidewalk && sides.has(i))) continue;
    ends.push({ building: id, sidewalk, point: nodes[door].p });
  }

  // The line must traverse a mapped pedestrian area between two distinct
  // pedestrian junctions. Do not turn a polygon outline into a path.
  const legs: PlazaLeg[] = [];
  const areaIds = new Set(areas.map(a => a.id));
  for (const [key, {t,n}] of Object.entries(ways)) {
    if (t.highway !== "pedestrian" || t.area || t.building || !unrestricted(t) || t.crossing ||
        t.vehicle === "yes" || t.motor_vehicle === "yes" || new Set(n).size !== n.length) continue;
    const way = Number(key);
    const possible = new Set(n.flatMap(at).filter(id => areaIds.has(id)));
    if (!possible.size) continue;
    const pivots: number[] = [];
    for (const [i,k] of n.entries()) {
      const others = at(k).filter(id => id !== way && !areaIds.has(id));
      if (others.length && others.every(id => {
        const v = ways[id].t;
        return (v.highway === "footway" || v.highway === "pedestrian") &&
          !v.footway && !v.area && !v.crossing && !v.building && v.vehicle !== "yes" &&
          v.motor_vehicle !== "yes" && unrestricted(v);
      })) pivots.push(i);
    }
    for (let i=1; i<pivots.length; i++) {
      const chain = n.slice(pivots[i-1], pivots[i]+1);
      if (!chain.every(clean) || chain.slice(1,-1).some(k => at(k).length !== 1)) continue;
      const line = chain.map(k => nodes[k].p);
      for (const area of possible) {
        const ring = ways[area].n.map(k => nodes[k].p);
        const shape = polygon([ring]);
        const boundary = chain.filter(k => ways[area].n.includes(k));
        if (boundary.length > 1 || !chain.every(k => boundary.includes(k) ||
            booleanPointInPolygon(nodes[k].p, shape, {ignoreBoundary:true}))) continue;
        const intersections = lineIntersect(lineString(line),lineString(ring)).features;
        if (intersections.every(h => boundary.some(k =>
            coordinateDistanceMeters(asPin(nodes[k].p),asPin(h.geometry.coordinates as XY)) < 0.01))) {
          legs.push({way,area,line});
        }
      }
    }
  }
  return ends.length || legs.length ? { ends, legs } : undefined;
}

export function walkApproach(pin: Coordinate, index: AccessIndex, paths: Footpaths, now = Date.now()): AccessPoint | null {
  const evidence = paths.approaches;
  const age = now - Date.parse(index.snapshot);
  if (!evidence || !Number.isFinite(age) || age < 0 || age > 90*86400000 ||
      index.snapshot !== paths.snapshot || !inBounds(pin,index.bounds)) return null;
  const p: XY = [pin.longitude, pin.latitude];
  const near = (line: XY[]) => {
    const dx = 45 / (110000*Math.cos(pin.latitude*Math.PI/180)), dy = 45/110000;
    return !(line.every(v=>v[0]<p[0]-dx) || line.every(v=>v[0]>p[0]+dx) ||
      line.every(v=>v[1]<p[1]-dy) || line.every(v=>v[1]>p[1]+dy));
  };
  const homes = index.footprints.filter(w => near(w.line) && booleanPointInPolygon(p, polygon([w.line])));
  if (homes.length > 1) return null;
  const home = homes[0]?.id;
  const options: AccessPoint[] = [];
  if (home) {
    const ends = evidence.ends.filter(e => e.building === home);
    if (ends.length !== 1 || [...index.links,...(index.junctions ?? [])].some(l => l.building === home)) return null;
    const {point,sidewalk} = ends[0];
    const target = asPin(point);
    options.push({kind:"sidewalk", evidence:"door-side", sidewalk, target, meters:coordinateDistanceMeters(pin,target)});
  } else {
    const nearby = evidence.legs.filter(leg => near(leg.line)).map(leg => ({
      leg, hit: nearestPointOnLine(lineString(leg.line),p,units),
    }));
    const closest = Math.min(...nearby.map(h => h.hit.properties.pointDistance));
    for (const {leg,hit} of nearby) {
      if (hit.properties.pointDistance >= closest+4) continue;
      const q = hit.geometry.coordinates as XY;
      const target = asPin([+q[0].toFixed(7),+q[1].toFixed(7)]);
      const meters = coordinateDistanceMeters(pin,target);
      if (meters > 39) continue;
      const area = paths.areas.find(a => a.id === leg.area);
      if (!area || !booleanPointInPolygon(q,polygon([area.line]),{ignoreBoundary:true}) ||
          nearestPointOnLine(lineString(area.line),q,units).properties.pointDistance < 1) return null;
      // Reject bends with another plausible approach to the same plaza.
      for (let j=1; j<leg.line.length; j++) {
        const alt = nearestPointOnLine(lineString([leg.line[j-1],leg.line[j]]),p,units);
        if (alt.properties.pointDistance < meters+4 &&
            coordinateDistanceMeters(asPin(alt.geometry.coordinates as XY),target)>2) return null;
      }
      options.push({kind:"plaza path", path:leg.way, area:leg.area, target, meters});
    }
  }
  if (options.length !== 1) return null;
  const candidate = options[0], {target,meters} = candidate;
  if (meters < 3 || meters > 35 || !inBounds(target,index.bounds)) return null;
  const q: XY = [target.longitude,target.latitude];
  const trace = lineString([p,q]);
  for (const {id,line} of [...index.obstacles,...index.footprints,...paths.blocked]) {
    if (!near(line) || id === home) continue;
    if (candidate.kind === "plaza path" && (id === candidate.path || id === candidate.area)) continue;
    const obstacle = lineString(line);
    if (nearestPointOnLine(obstacle,p,units).properties.pointDistance < 3 ||
        nearestPointOnLine(obstacle,q,units).properties.pointDistance < 3 ||
        lineIntersect(trace,obstacle).features.length) return null;
  }
  const rival = (line: XY[]) => {
    if (!near(line)) return false;
    const hit = nearestPointOnLine(lineString(line),p,units);
    return hit.properties.pointDistance < meters+4 &&
      coordinateDistanceMeters(asPin(hit.geometry.coordinates as XY),target)>2;
  };
  if (index.walks.some(w=>rival(w.line)) || paths.segments.some(([,a,b])=>rival([a,b]))) return null;
  return candidate;
}
