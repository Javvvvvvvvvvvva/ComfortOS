import { booleanPointInPolygon, lineIntersect, lineString, nearestPointOnLine, polygon } from "@turf/turf";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import type { Coordinate } from "@/lib/geo/types";
import { inBounds, type AccessIndex, type AccessPoint } from "./pedestrianAccess";
import { maxLink, type Footpaths } from "./indexFootpaths";
import { clearBranch } from "./footwayBranches";
import parks from "@/config/data-regions/park-trails.json";

type XY = [number,number];
export type PathMatch = {
  context?: "footpath" | "sidewalk" | "door" | "plaza" | "park" | "entry" | "corner";
  option?: AccessPoint;
};
const asPin = ([longitude,latitude]:XY)=>({longitude,latitude});
const units = {units:"meters" as const};

// Secondary evidence only: never substitute a general footway for a tagged sidewalk.
export function footpathMatch(pin:Coordinate, index:AccessIndex, paths:Footpaths, now=Date.now()):PathMatch {
  const age=now-Date.parse(index.snapshot);
  if (!Number.isFinite(age) || age<0 || age>90*86400000 || paths.snapshot!==index.snapshot ||
      !inBounds(pin,index.bounds)) return {};
  const p:XY=[pin.longitude,pin.latitude];
  const dy=50/110000, dx=dy/Math.cos(pin.latitude*Math.PI/180);
  const near=(line:XY[])=> !(line.every(q=>q[0]<p[0]-dx)||line.every(q=>q[0]>p[0]+dx)||
    line.every(q=>q[1]<p[1]-dy)||line.every(q=>q[1]>p[1]+dy));
  const walls=index.footprints.filter(b=>near(b.line));
  const inside=walls.filter(b=>booleanPointInPolygon(p,polygon([b.line])));
  if (inside.length) {
    const doors=paths.doors.filter(d=>d.building===inside[0].id &&
      coordinateDistanceMeters(pin,asPin(d.point))<=35);
    return inside.length===1 && doors.length===1 ? {context:"door"} : {};
  }

  const plazas=paths.areas.filter(a=>near(a.line) && booleanPointInPolygon(p,polygon([a.line]),{ignoreBoundary:true}));
  if (plazas.length) return plazas.length===1 ? {context:"plaza"} : {};
  type Hit = {id:number;kind:"sidewalk"|"footpath"|"excluded";q:XY;meters:number;edge?:XY[];segment?:number};
  const candidates:Hit[]=[];
  for(const {id,line} of index.walks) {
    if(!near(line)) continue;
    const hit=nearestPointOnLine(lineString(line),p,units);
    candidates.push({id,kind:"sidewalk",q:hit.geometry.coordinates as XY,meters:hit.properties.pointDistance});
  }
  for(const [segment,[id,a,b,da,db]] of paths.segments.entries()) {
    if (!near([a,b])) continue;
    const hit=nearestPointOnLine(lineString([a,b]),p,units);
    const q=hit.geometry.coordinates as XY;
    const connected=(da>=0 && da+coordinateDistanceMeters(asPin(a),asPin(q))<=maxLink) ||
      (db>=0 && db+coordinateDistanceMeters(asPin(b),asPin(q))<=maxLink);
    candidates.push({id,kind:connected?"footpath":"excluded",q,meters:hit.properties.pointDistance,edge:[a,b],segment});
  }
  // Only local minima compete. A bend represented by several short
  // segments is not a second path, but a parallel return on a loop is.
  const minima=candidates.filter(c=>{
    if(c.meters>39) return false;
    const end=c.edge?.find(v=>v[0]===c.q[0] && v[1]===c.q[1]);
    return !end || !candidates.some(n=>n.id===c.id && n.meters<c.meters &&
      n.edge?.some(v=>v[0]===end[0] && v[1]===end[1]));
  });
  const first=minima.sort((a,b)=>a.meters-b.meters)[0];
  if (!first || first.meters>35 ||
      (first.kind==="sidewalk" && first.meters>=3)) return {};
  const q=first.q;
  const target=asPin(q);
  const rivals=minima.filter(c=>c.meters<first.meters+4 && c!==first);
  if (rivals.some(c=>{
    if (first.meters<3) return (c.kind==="sidewalk")!==(first.kind==="sidewalk") && c.meters<3;
    if (c.kind!==first.kind || (first.kind==="excluded" && c.id!==first.id)) return true;
    return coordinateDistanceMeters(target,asPin(c.q))>2;
  })) return {};
  const trace=lineString([p,q]);
  const obstacles=[...index.obstacles,...walls,...paths.blocked];
  for(const {line} of obstacles) {
    if (!near(line)) continue;
    const obstacle=lineString(line);
    if (nearestPointOnLine(obstacle,q,units).properties.pointDistance<3 ||
        (first.meters>=3 && nearestPointOnLine(obstacle,p,units).properties.pointDistance<3) ||
        lineIntersect(trace,obstacle).features.length) return {};
  }
  if (first.meters<3) {
    if (first.kind==="sidewalk") return {context:"sidewalk"};
    const surveyAge=now-Date.parse(parks.checked);
    const trail=surveyAge>=0 && surveyAge<=90*86400000 && parks.trails.some(t=>
      t.paths.some(line=>near(line as XY[]) &&
        nearestPointOnLine(lineString(line),p,units).properties.pointDistance < 3));
    return {context:trail ? "park" : "footpath"};
  }
  const point={longitude:+target.longitude.toFixed(7),latitude:+target.latitude.toFixed(7)};
  if (first.kind==="excluded") {
    const meters=coordinateDistanceMeters(pin,point);
    if (meters<3 || meters>35 || first.segment===undefined ||
        !clearBranch(index,paths,first.segment,point)) return {};
    return {option:{kind:"footpath",path:first.id,evidence:"between-junctions",target:point,meters}};
  }
  return {option:{kind:"footpath",path:first.id,target:point,meters:first.meters}};
}
