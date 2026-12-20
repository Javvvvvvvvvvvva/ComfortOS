import { coordinateDistanceMeters } from "@/lib/weather/location";
import { unrestricted, type StreetExtract } from "./indexPedestrianWays";
import type { AccessIndex } from "./pedestrianAccess";
import { sidewalkTopology, type SidewalkTopology } from "./sidewalkTopology";
import { indexApproaches, type WalkApproaches } from "./walkApproaches";
import { branchSpans } from "./footwayBranches";
import { indexDoorReferences } from "./doorReferences";

type XY = [number,number];
export type Footpaths = {
  code:string;
  snapshot:string;
  inputSha256:string;
  segments:[number,XY,XY,number,number][];
  branches?:[number,number][];
  doorRefs?:ReturnType<typeof indexDoorReferences>;
  otherPaths?:XY[][];
  blocked:AccessIndex["obstacles"];
  areas:AccessIndex["walks"];
  doors:{building:number;point:XY}[];
  topology?:SidewalkTopology;
  approaches?:WalkApproaches;
};

const asPin = ([longitude,latitude]:XY)=>({longitude,latitude});
export const maxLink = 120;

// Walk outward from existing tagged sidewalks at shared *node IDs*. Geometric
// intersections, nearby parallel roads and co-located nodes do not form links.
export function indexFootpaths(raw:StreetExtract, index:AccessIndex, code:string):Footpaths {
  const {nodes,ways}=raw;
  const roots=new Set<number>();
  const denied=new Set<number>();
  const paths=new Set<number>();
  const blocked:Footpaths["blocked"]=[];
  const doors:Footpaths["doors"]=[];
  const areas:Footpaths["areas"]=[];
  const otherPaths:XY[][]=[];
  const sidewalks=new Set(index.walks.map(w=>w.id));
  for (const [key,{n,t}] of Object.entries(ways)) {
    const id=Number(key);
    if (sidewalks.has(id)) {
      for (const k of n) roots.add(k);
    } else if (t.highway==="footway" && !t.footway && !t.area && !t.crossing &&
        !t.building && !t.waterway && !t.natural && !t.water && unrestricted(t)) {
      paths.add(id);
    } else if (t.highway || t.barrier || t.railway || t.water || t.waterway || t.building || t.natural) {
      for (const k of n) denied.add(k);
      if (t.highway==="footway" && !t.footway && unrestricted(t))
        blocked.push({id,line:n.map(k=>nodes[k].p)});
    }
    if (t.highway==="pedestrian" && t.area==="yes" && unrestricted(t) &&
        n.length>=4 && n[0]===n.at(-1) && n.every(k=>unrestricted(nodes[k].t))) {
      areas.push({id,line:n.map(k=>nodes[k].p)});
    }
    // A shared path is map context, not a sidewalk or a routing edge.
    if ((t.highway==="path" || t.highway==="pedestrian") && !t.area && !t.crossing &&
        !t.vehicle && !t.motor_vehicle && !t.building && unrestricted(t) &&
        n.length>=2 && n[0]!==n.at(-1) && n.every(k=>{
          const tag=nodes[k].t;
          return unrestricted(tag) && !tag.highway && !tag.kerb && !tag.crossing && !tag.entrance && !tag.door;
        })) otherPaths.push(n.map(k=>nodes[k].p));
    // A scheduled building may have a mapped door, never an implied open door.
    if (t.building && unrestricted({...t,opening_hours:""}) &&
        /^(library|civic|public|government|museum|university|train_station|transportation|office|yes)$/.test(t.building)) {
      const main=[...new Set(n)].filter(k=>nodes[k].t.entrance==="main");
      if (main.length===1 && unrestricted(nodes[main[0]].t) &&
          (t.building!=="yes" || ["yes","public"].includes(nodes[main[0]].t.access)))
        doors.push({building:id,point:nodes[main[0]].p});
    }
  }
  const clean=(k:number)=>{
    const t=nodes[k].t;
    return !denied.has(k) && !t.entrance && !t.door && !t.crossing && !t.kerb && !t.highway && unrestricted(t);
  };
  const edges:[number,number,number,number][]=[];
  const graph=new Map<number,[number,number][]>();
  for (const id of paths) {
    const n=ways[id].n;
    for (let i=1;i<n.length;i++) {
      const a=n[i-1], b=n[i];
      const line:[XY,XY]=[nodes[a].p,nodes[b].p];
      const meters=coordinateDistanceMeters(asPin(line[0]),asPin(line[1]));
      if (meters<.01) continue;
      if (!clean(a)||!clean(b)) {
        blocked.push({id,line});
        continue;
      }
      edges.push([id,a,b,meters]);
      graph.set(a,[...graph.get(a)??[],[b,meters]]);
      graph.set(b,[...graph.get(b)??[],[a,meters]]);
    }
  }
  const dist=new Map<number,number>();
  const queue=[...roots].filter(k=>graph.has(k));
  for (const k of queue) dist.set(k,0);
  for (let i=0;i<queue.length;i++) {
    const k=queue[i], d=dist.get(k)!;
    for (const [other,step] of graph.get(k)!) {
      if (d+step<=maxLink && d+step<(dist.get(other)??Infinity)) {
        dist.set(other,d+step);
        queue.push(other);
      }
    }
  }
  const segments:Footpaths["segments"]=[];
  for (const [id,a,b] of edges) {
    const line:[XY,XY]=[nodes[a].p,nodes[b].p];
    segments.push([id,...line,dist.get(a)??-1,dist.get(b)??-1]);
  }
  return {code,snapshot:raw.snapshot,inputSha256:raw.sha,segments,blocked,doors,areas,
    branches:branchSpans(raw,edges,maxLink),
    doorRefs:indexDoorReferences(raw,index,paths,roots,maxLink),
    otherPaths:otherPaths.length?otherPaths:undefined,
    topology:sidewalkTopology(raw,index), approaches:indexApproaches(raw,index,areas)};
}
