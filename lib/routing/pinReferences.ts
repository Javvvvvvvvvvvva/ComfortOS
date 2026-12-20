import { bboxClip, lineIntersect, lineString, nearestPointOnLine } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import federal from "@/config/data-regions/walk-references.json";
import type { Footpaths } from "./indexFootpaths";
import { doorsAtPin } from "./doorReferences";
import { inBounds, type AccessIndex } from "./pedestrianAccess";

type XY = [number, number];
export type ReferenceKind = "sidewalk" | "footpath" | "census" | "nps" | "path" | "survey" | "fragment" | "stairs";
type Reference = {kind:ReferenceKind; line:XY[]; isolated?:boolean};
export type PinReferences = {
  center:Coordinate;
  lines:Reference[];
  kinds:ReferenceKind[];
  focus:XY[];
  expires:number;
  exclusions:XY[][];
  doors?:ReturnType<typeof doorsAtPin>;
  wider?:boolean;
  surfaces?:XY[][][];
  inventory?:string;
};
const lifetime=90*86400000;
const units={units:"meters" as const};
const xy=(c:Coordinate):XY=>[c.longitude,c.latitude];
const coord=([longitude,latitude]:number[])=>({longitude,latitude});
const fresh=(ms:number,now:number)=>now>=ms && now-ms<=lifetime;

// Display only. Never construct an endpoint or join lines across sources.
// Retain individual parts: clipping a loop can produce several disjoint lines.
export function pinReferences(pin:Coordinate,index:AccessIndex,paths:Footpaths|undefined,now=Date.now()):PinReferences|null {
  const snapshot=Date.parse(index.snapshot);
  if(!fresh(snapshot,now)||!inBounds(pin,index.bounds))return null;
  const near=inspectWindow(pin,index,paths,now,65);
  if (near || !paths || paths.snapshot!==index.snapshot) return near;
  return inspectWindow(pin,index,paths,now,120);
}

function inspectWindow(pin:Coordinate,index:AccessIndex,paths:Footpaths|undefined,now:number,radius:65|120):PinReferences|null {
  const snapshot=Date.parse(index.snapshot);
  const p=xy(pin),dy=radius/110000,dx=dy/Math.cos(pin.latitude*Math.PI/180);
  const bounds:[number,number,number,number]=[p[0]-dx,p[1]-dy,p[0]+dx,p[1]+dy];
  const parts:{ref:Reference;meters:number}[]=[];
  const outside=(line:XY[])=>line.length<2 || line.every(q=>q[0]<bounds[0]) || line.every(q=>q[0]>bounds[2]) ||
       line.every(q=>q[1]<bounds[1]) || line.every(q=>q[1]>bounds[3]);
  const add=(kind:ReferenceKind,line:XY[],isolated=false)=>{
    if(outside(line))return;
    const shape=bboxClip(lineString(line),bounds).geometry;
    if(shape.type!=="LineString" && shape.type!=="MultiLineString") return;
    for(const clip of shape.type==="LineString"?[shape.coordinates]:shape.coordinates) {
      if(clip.length<2 || clip.some(v=>!isValidCoordinate(coord(v))) ||
          !clip.some(v=>coordinateDistanceMeters(coord(clip[0]),coord(v))>0.15))continue;
      const meters=nearestPointOnLine(lineString(clip),p,units).properties.pointDistance;
      if(meters<=radius) parts.push({ref:{kind,line:clip as XY[],isolated},meters});
    }
  };
  for(const w of index.walks) add("sidewalk",w.line);
  const network=paths?.snapshot===index.snapshot?paths:undefined;
  if(network) {
    for(const [,a,b,s,e] of network.segments) {
      add("footpath",[a,b],s<0 && e<0);
    }
    // These ways are tagged sidewalks but lack verified connectivity.
    // They stay in the exclusion set and cannot authorize a snap or a gap.
    const detached=new Set(network.topology?.detached.map(([id])=>id));
    for(const obstacle of index.obstacles) {
      if(detached.has(obstacle.id)) add("sidewalk",obstacle.line,true);
    }
  }
  const checked=Date.parse(federal.checked);
  if(radius===65 && fresh(checked,now)) for(const {source,line} of federal.lines) {
    if(source==="census"||source==="nps") add(source,line as XY[]);
  }
  const doors=doorsAtPin(pin,index,network?.doorRefs);
  if (!parts.length && !doors.length) {
    for (const line of network?.otherPaths??[]) add("path",line,true);
  }
  if(!parts.length && !doors.length)return null;
  const lines=parts.sort((a,b)=>a.meters-b.meters).slice(0,96).map(v=>v.ref);
  const kinds=[...new Set(lines.map(l=>l.kind))];
  const expires=Math.min(snapshot,kinds.some(k=>k==="nps"||k==="census")?checked:snapshot)+lifetime;
  const focus=kinds.map(kind=>{
    const line=lines.find(ref=>ref.kind===kind)!.line;
    return nearestPointOnLine(lineString(line),p,units).geometry.coordinates as XY;
  });
  const exclusions=[...index.obstacles,...index.footprints,...(network?.blocked??[])]
    .filter(o=>!outside(o.line)).map(o=>o.line);
  if(doors.length) {
    for (const d of doors) focus.push(...(d.trace??[d.point]));
    return {center:pin,lines,kinds,focus,expires,exclusions,doors};
  }
  return {center:pin,lines,kinds,focus,expires,exclusions,...(radius===120 ? {wider:true} : {})};
}

export function doorDistances(refs:PinReferences) {
  if (refs.doors?.length!==1) return;
  const {point,trace}=refs.doors[0];
  const offset=coordinateDistanceMeters(refs.center,coord(point));
  const along=trace?.slice(1).reduce((d,q,i)=>d+coordinateDistanceMeters(coord(trace[i]),coord(q)),0);
  return {offset,along};
}

// Gap to local map geometry, not a sidewalk match or distance along a walk.
// Federal inventories never contribute to a numeric endpoint gap.
export function pinLineGap(refs:PinReferences,point:Coordinate,now=Date.now()) {
  if(refs.inventory || refs.wider || refs.doors?.length || !isValidCoordinate(point)||now>refs.expires||now<refs.expires-lifetime ||
     coordinateDistanceMeters(point,refs.center)>30 || refs.lines.length>=96)return null;
  const hits=refs.lines.flatMap(({kind,line,isolated})=>{
    if(kind!=="sidewalk" && kind!=="footpath") return [];
    return line.slice(1).map((b,i)=>{
      const hit=nearestPointOnLine(lineString([line[i],b]),xy(point),units);
      return {kind,isolated,meters:hit.properties.pointDistance,point:coord(hit.geometry.coordinates)};
    });
  }).sort((a,b)=>a.meters-b.meters);
  const first=hits[0];
  if(!first || first.isolated || first.meters>25)return null;
  if(hits.some(h=>h.meters<first.meters+4 && (h.kind!==first.kind ||
    coordinateDistanceMeters(h.point,first.point)>2))) return {ambiguous:true} as const;
  const gap=lineString([xy(point),xy(first.point)]);
  for(const line of refs.exclusions) {
    const obstacle=lineString(line);
    if(nearestPointOnLine(obstacle,xy(point),units).properties.pointDistance<3 ||
       nearestPointOnLine(obstacle,xy(first.point),units).properties.pointDistance<3 ||
       lineIntersect(gap,obstacle).features.length)return null;
  }
  return {ambiguous:false,kind:first.kind,meters:first.meters} as const;
}
