import { booleanPointInPolygon, lineIntersect, lineString, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import { inBounds, type AccessIndex } from "./pedestrianAccess";
import type { StreetExtract } from "./indexPedestrianWays";
import type { Footpaths } from "./indexFootpaths";

type XY = [number,number];
type Edge = [way:number, start:number, end:number, meters:number];
const coord = ([longitude,latitude]:XY)=>({longitude,latitude});

// Indices into the clean segments, inclusive. A skipped or restricted edge
// breaks the run even if its endpoints have identical coordinates.
export function branchSpans({ways}:StreetExtract, edges:Edge[], budget:number) {
  const adj=new Map<number,Set<number>>();
  const usable=new Set<number>();
  for (const id of new Set(edges.map(e=>e[0]))) {
    const {n,t}=ways[id];
    if (new Set(n).size===n.length && !t.vehicle && !t.motor_vehicle && !t.motorcar) usable.add(id);
  }
  for (const [id,a,b] of edges) {
    if (!usable.has(id)) continue;
    if (!adj.has(a)) adj.set(a,new Set());
    if (!adj.has(b)) adj.set(b,new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  const spans:[number,number][]=[];
  let start=-1, length=0;
  for (const [i,[id,a,b,meters]] of edges.entries()) {
    if (!usable.has(id)) continue;
    if (edges[i-1]?.[0]!==id || edges[i-1][2]!==a) start=-1;
    // A non-repeating way contributes at most two distinct neighbors.
    if ((adj.get(a)?.size??0)>=3) {
      start=i;
      length=0;
    }
    length+=meters;
    if (start>=0 && length<=budget && (adj.get(b)?.size??0)>=3) spans.push([start,i]);
  }
  return spans.length ? spans : undefined;
}

export function clearBranch(index:AccessIndex, paths:Footpaths, edge:number, target:Coordinate) {
  const span=paths.branches?.find(([a,b])=>a<=edge && edge<=b);
  if (!span || !inBounds(target,index.bounds)) return false;
  const [start,end]=span;
  const section=paths.segments.slice(start,end+1);
  const line=[section[0][1],...section.map(s=>s[2])];
  const ends=[line[0],line.at(-1)!];
  if (ends.some(v=>coordinateDistanceMeters(coord(v),target)<3) ||
      line.some(v=>!inBounds(coord(v),index.bounds))) return false;
  const shape=lineString(line);
  for (const wall of index.footprints) {
    if (booleanPointInPolygon(line[0],polygon([wall.line])) ||
        lineIntersect(shape,lineString(wall.line)).features.length) return false;
  }
  if (index.obstacles.some(o=>lineIntersect(shape,lineString(o.line)).features.length)) return false;
  // A discarded spur can start at a junction. Never use it as evidence
  // or allow it to cross the interior of the selected section.
  return !paths.blocked.some(o=>lineIntersect(shape,lineString(o.line)).features.some(f=>
    !ends.some(v=>coordinateDistanceMeters(coord(v),coord(f.geometry.coordinates as XY))<.01)));
}
