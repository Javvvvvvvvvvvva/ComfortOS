import { booleanPointInPolygon, lineIntersect, lineString, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import { unrestricted, type StreetExtract } from "./indexPedestrianWays";
import { inBounds, type AccessIndex } from "./pedestrianAccess";

type XY=[number,number];
const pin=([longitude,latitude]:XY)=>({longitude,latitude});
type Door={building:number; point:XY; main:boolean; stairs:boolean; trace?:XY[]};

// Inspection only. Never expose these doors as destinations or use the
// straight line from a place pin as the missing part of an approach.
export function indexDoorReferences({nodes,ways}:StreetExtract,index:AccessIndex,
  paths:Set<number>,roots:Set<number>,budget:number):Door[]|undefined {
  const graph=new Map<number,Set<number>>();
  const steps=new Set<number>(), blocks=new Set<number>(), walls=new Set<number>();
  const stairs=new Set<number>();
  const sidewalks=new Set(index.walks.map(w=>w.id));
  for (const [key,{n,t}] of Object.entries(ways)) {
    if (t.building) for (const k of n) walls.add(k);
    if (t.highway==="steps") {
      stairs.add(+key);
      for (const k of n) steps.add(k);
    } else if (paths.has(+key) && !t.vehicle && !t.motor_vehicle) {
      for (let i=1;i<n.length;i++) {
        const a=n[i-1],b=n[i];
        if (!graph.has(a)) graph.set(a,new Set());
        if (!graph.has(b)) graph.set(b,new Set());
        graph.get(a)!.add(b);
        graph.get(b)!.add(a);
      }
    } else if (t.barrier || t.railway || t.waterway || t.water || t.natural ||
      (t.highway && !sidewalks.has(+key) &&
        !(t.highway==="pedestrian" && t.area==="yes" && unrestricted(t)))) {
      for (const k of n) blocks.add(k);
    }
  }
  const clear=(k:number)=>{
    const t=nodes[k].t;
    return unrestricted(t) && !t.highway && !t.crossing && !t.kerb;
  };
  function trace(door:number,building:number) {
    if (blocks.has(door) || steps.has(door) || !graph.has(door)) return;
    const queue=[{k:door,d:0,path:[door]}], seen=new Set<number>();
    while(queue.length) {
      queue.sort((a,b)=>b.d-a.d);
      const {k,d,path}=queue.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      if (roots.has(k) && k!==door) {
        const line=path.map(i=>nodes[i].p);
        const shape=lineString(line);
        for (const o of [...index.footprints,...index.obstacles]) {
          const contacts=lineIntersect(shape,lineString(o.line)).features;
          if (contacts.some(f=>{
            const q=pin(f.geometry.coordinates as XY);
            if (o.id===building && coordinateDistanceMeters(q,pin(line[0]))<.01) return false;
            return !stairs.has(o.id) || !path.some(i=>ways[o.id].n.includes(i) &&
              coordinateDistanceMeters(q,pin(nodes[i].p))<.01);
          })) return;
        }
        const wall=polygon([ways[building].n.map(i=>nodes[i].p)]);
        if (line.slice(1).some(q=>booleanPointInPolygon(q,wall))) return;
        return {trace:line,stairs:path.some(i=>steps.has(i))};
      }
      for (const next of graph.get(k)??[]) {
        if (seen.has(next) || walls.has(next) || blocks.has(next) || !clear(next) ||
            nodes[next].t.entrance || nodes[next].t.door) continue;
        const step=coordinateDistanceMeters(pin(nodes[k].p),pin(nodes[next].p));
        if (step>=.01 && d+step<=budget) queue.push({k:next,d:d+step,path:[...path,next]});
      }
    }
  }
  const result:Door[]=[];
  for (const {id} of index.footprints) {
    const {n,t}=ways[id];
    if (!unrestricted({...t,opening_hours:""}) ||
        !/^(library|civic|public|government|museum|university|office|yes)$/.test(t.building)) continue;
    for (const k of new Set(n)) {
      const tag=nodes[k].t;
      if (!clear(k) || !["main","yes"].includes(tag.entrance) ||
          (t.building==="yes" && ![t.access,tag.access].some(a=>a==="yes" || a==="public"))) continue;
      result.push({building:id,point:nodes[k].p,main:tag.entrance==="main",stairs:steps.has(k),...trace(k,id)});
    }
  }
  return result.length ? result : undefined;
}

export function doorsAtPin(p:Coordinate,index:AccessIndex,doors?:Door[]) {
  if (!doors?.length) return [];
  const pt=[p.longitude,p.latitude];
  const near=doors.filter(o=>inBounds(pin(o.point),index.bounds) && coordinateDistanceMeters(pin(o.point),p)<=35);
  if (!near.length) return [];
  const home=index.footprints.filter(o=>booleanPointInPolygon(pt,polygon([o.line])));
  if (home.length!==1) return [];
  return near.filter(o=>o.building===home[0].id).map(o=>({
    ...o,trace:o.trace?.every(q=>inBounds(pin(q),index.bounds)) ? o.trace : undefined,
  }));
}
