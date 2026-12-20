import { booleanPointInPolygon, lineIntersect, lineString, nearestPointOnLine, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import type { PathMatch } from "./footpathMatch";
import type { Footpaths } from "./indexFootpaths";
import { inBounds, type AccessIndex } from "./pedestrianAccess";

type XY = [number,number];
const coord=([longitude,latitude]:XY)=>({longitude,latitude});
const units={units:"meters" as const};
const distance=(a:XY,b:XY)=>coordinateDistanceMeters(coord(a),coord(b));

export function recoverSidewalk(pin:Coordinate, index:AccessIndex, paths:Footpaths, now=Date.now()):PathMatch {
  const topology=paths.topology;
  const age=now-Date.parse(index.snapshot);
  if(!topology || paths.snapshot!==index.snapshot || !Number.isFinite(age) || age<0 ||
     age>90*86400000 || !inBounds(pin,index.bounds)) return {};
  const p:XY=[pin.longitude,pin.latitude];
  const dy=50/110000, dx=dy/Math.cos(pin.latitude*Math.PI/180);
  const near=({line}:{line:XY[]})=>!(line.every(q=>q[0]<p[0]-dx)||line.every(q=>q[0]>p[0]+dx)||
    line.every(q=>q[1]<p[1]-dy)||line.every(q=>q[1]>p[1]+dy));
  const walls=index.footprints.filter(near);
  const inside=walls.filter(b=>booleanPointInPolygon(p,polygon([b.line])));
  if (inside.length) {
    const matches=topology.entries.filter(([id,q])=>id===inside[0].id && distance(q,p)<=35);
    return inside.length===1 && matches.length===1 ? {context:"entry"} : {};
  }
  const detached=new Map(topology.detached);
  const obstacles=index.obstacles.filter(near);
  const project=(line:XY[],point=p)=>nearestPointOnLine(lineString(line),point,units);
  if(paths.areas.some(o=>near(o) && booleanPointInPolygon(p,polygon([o.line])))) return {};
  const sides=index.walks.filter(near).concat(obstacles.filter(o=>detached.has(o.id)))
    .map(({id,line})=>{
      const hit=project(line);
      return {id,line,d:hit.properties.pointDistance,q:hit.geometry.coordinates as XY};
    }).sort((a,b)=>a.d-b.d);
  const first=sides[0];
  if(!first || first.d>35) return {};
  // A near-line notice does not assert connectivity or move an endpoint.
  if(first.d<3) {
    if(sides.some(s=>s.d<3 && distance(s.q,first.q)>2)) return {};
    if(paths.segments.some(([,a,b])=>near({line:[a,b]}) && project([a,b]).properties.pointDistance<3)) return {};
    if(obstacles.some(o=>!detached.has(o.id) && project(o.line).properties.pointDistance<3)) return {};
    return {context:"sidewalk"};
  }
  const rivals=sides.filter(s=>s.d<first.d+4);
  let q:XY;
  const detachedSidewalk = detached.has(first.id);
  if(detachedSidewalk) {
    if(!detached.get(first.id) || rivals.length!==1) return {};
    q=first.q;
  } else {
    if(!rivals.some(s=>distance(s.q,first.q)>2) || rivals.some(s=>detached.has(s.id))) return {};
    const corners=topology.corners.filter(([,ids])=>ids.length===rivals.length &&
      rivals.every(s=>ids.includes(s.id)));
    if(corners.length!==1) return {};
    q=corners[0][0];
    if(distance(p,q)>=first.d+4 || rivals.some(s=>distance(q,s.q)>10)) return {};
  }
  const meters=distance(p,q);
  if(meters>35 || meters<3 || topology.cautions.some(v=>distance(v,q)<3)) return {};
  // Reject another nearby approach even when a loop is stored as one way.
  for (const side of rivals) {
    const edges=side.line.slice(1).map((b,i)=>project([side.line[i],b]));
    for (let i=0;i<edges.length;i++) {
      const point=edges[i].geometry.coordinates as XY;
      const d=edges[i].properties.pointDistance;
      if(d>=meters+4 || distance(point,side.q)<=2) continue;
      if(distance(point,side.line[i])<.01 && edges[i-1]?.properties.pointDistance<d) continue;
      if(distance(point,side.line[i+1])<.01 && edges[i+1]?.properties.pointDistance<d) continue;
      return {};
    }
  }
  if(paths.blocked.some(o=>near(o) && project(o.line).properties.pointDistance<meters+4)) return {};
  if(sides.some(s=>!rivals.includes(s) && s.d<meters+4)) return {};
  if(paths.segments.some(([,a,b])=>near({line:[a,b]}) &&
    project([a,b]).properties.pointDistance<meters+4)) return {};
  const gap=lineString([p,q]);
  for(const o of [...obstacles,...walls,...paths.blocked.filter(near)]) {
    if(detachedSidewalk && o.id===first.id) continue;
    if(project(o.line).properties.pointDistance<3 || project(o.line,q).properties.pointDistance<3 ||
      lineIntersect(gap,lineString(o.line)).features.length) return {};
  }
  // A common vertex resolves the mapped corner, not the router's endpoint.
  if(!detachedSidewalk) return {context:"corner"};
  const target={longitude:+q[0].toFixed(7),latitude:+q[1].toFixed(7)};
  return {option:{kind:"sidewalk",target,meters:coordinateDistanceMeters(pin,target),sidewalk:first.id,evidence:"marked-link"}};
}
