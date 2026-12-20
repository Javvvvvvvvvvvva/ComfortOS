import { unrestricted, type StreetExtract } from "./indexPedestrianWays";
import type { AccessIndex } from "./pedestrianAccess";

type XY = [number,number];
export type SidewalkTopology = {
  corners: [XY, number[]][];
  detached: [number, boolean][];
  cautions: XY[];
  entries: [number, XY][];
};
const marked = new Set(["marked","traffic_signals","zebra"]);

// Topology is built from OSM IDs, never by joining coincident coordinates.
// A crossing is a witness to the sidewalk network, not an endpoint or a
// recommendation to cross the street.
export function sidewalkTopology({nodes,ways}:StreetExtract, index:AccessIndex):SidewalkTopology {
  const corners:SidewalkTopology["corners"]=[];
  const entries:SidewalkTopology["entries"]=[];
  const cautions:XY[]=[];
  const indexed=new Set(index.walks.map(w=>w.id));
  const sideAt=new Map<number,Set<number>>();
  const other=new Set<number>();
  const otherHighways=new Set<number>();
  const streets=new Set<number>();
  const conflicts=new Set<number>();
  const crossingEnds=new Set<number>();
  const candidates=new Map<number,number[]>();
  const witnesses=new Set<number>();
  const clean=(k:number)=>{
    const t=nodes[k].t;
    return unrestricted(t) && !t.highway && !t.crossing && !t.entrance && !t.door && !t.kerb;
  };
  for(const [key,{n,t}] of Object.entries(ways)) {
    const id=Number(key);
    if(indexed.has(id)){
      for(const k of n) {
        if(!sideAt.has(k)) sideAt.set(k,new Set());
        sideAt.get(k)!.add(id);
      }
      continue;
    }
    if(t.building || t.highway || t.barrier || t.natural || t.waterway || t.railway)
      for(const k of n) other.add(k);
    if((t.highway && t.highway!=="footway") || t.railway || t.barrier || t.building)
      for(const k of n) otherHighways.add(k);
    if(/^(residential|living_street|unclassified|tertiary|secondary|primary)$/.test(t.highway) &&
       !t.bridge && !t.tunnel && !t.construction && (!t.layer || t.layer==="0")) {
      for(const k of n) streets.add(k);
    } else if ((t.highway && t.highway!=="footway") || t.railway || t.barrier || t.building ||
        t.natural || t.waterway || t.water) {
      for(const k of n) conflicts.add(k);
    }
    if(t.highway==="footway" && t.footway==="sidewalk" && !t.area && !t.crossing &&
       !t.building && !t.waterway && !t.natural && unrestricted(t) && n.length>=2 &&
       n.every(k=>unrestricted(nodes[k].t))) {
      candidates.set(id,n);
      for(const k of n) if(clean(k)) crossingEnds.add(k);
      for(const k of n) if(!clean(k)) cautions.push(nodes[k].p);
    }
    if(t.building && /^(civic|public|government|library|university|museum|train_station|office)$/.test(t.building)
       && unrestricted(t) && n.length>=4 && n[0]===n.at(-1)) {
      for(const k of new Set(n)) {
        const tag=nodes[k].t;
        if(tag.entrance==="yes" && unrestricted(tag) && !tag.highway && !tag.crossing && !tag.kerb)
          entries.push([id,nodes[k].p]);
      }
    }
  }
  for(const [k,ids] of sideAt) {
    if(ids.size>=2 && !other.has(k) && clean(k)) corners.push([nodes[k].p,[...ids]]);
  }
  for(const {n,t} of Object.values(ways)) {
    if(t.highway!=="footway" || t.footway!=="crossing" || !unrestricted(t) ||
       t.area || (t.crossing && !marked.has(t.crossing))) continue;
    // A way may contain several legs. A verified leg starts or ends at
    // an indexed sidewalk and contains exactly one marked crossing node.
    for(let i=0;i<n.length;i++) {
      if(!sideAt.has(n[i]) || !clean(n[i]) || otherHighways.has(n[i])) continue;
      for(const direction of [-1,1]) {
        let crossings=0;
        for(let j=i+direction;j>=0 && j<n.length;j+=direction) {
          const k=n[j], tag=nodes[k].t;
          if(!unrestricted(tag) || tag.kerb || tag.entrance || tag.door || conflicts.has(k)) break;
          if(tag.highway || tag.crossing) {
            if(tag.highway!=="crossing" || !marked.has(tag.crossing) || !streets.has(k) || ++crossings>1) break;
          } else if(crossings===1 && crossingEnds.has(k) && !otherHighways.has(k)) {
            witnesses.add(k);
            break;
          } else if(sideAt.has(k) || crossingEnds.has(k) || otherHighways.has(k)) break;
        }
      }
    }
  }
  return {corners,entries,cautions,detached:[...candidates].map(([id,n])=>
    [id,n.every(k=>clean(k) && !otherHighways.has(k)) && n.some(k=>witnesses.has(k))])};
}
