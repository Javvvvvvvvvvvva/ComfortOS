import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { indexFootpaths } from "@/lib/routing/indexFootpaths";
import { footpathMatch } from "@/lib/routing/footpathMatch";
import { buildIndex, type StreetExtract } from "@/lib/routing/indexPedestrianWays";
import { doorDistances, pinLineGap, pinReferences } from "@/lib/routing/pinReferences";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { walkingPoints } from "@/lib/routing/walkAreas";
import ca from "../fixtures/routes/california-stage-10-5-routes.json";
import wa from "../fixtures/routes/washington-stage-10-5-routes.json";
import or from "../fixtures/routes/oregon-stage-10-5-routes.json";
import ind from "../fixtures/routes/indiana-stage-10-5-routes.json";

const snapshot="2026-12-20T17:00:00Z",now=Date.parse(snapshot);
const origin={longitude:0,latitude:0};
const node=(x:number,y:number,t:Record<string,string>={})=>({p:[x/111195,y/111195] as [number,number],t});
const way=(...n:number[])=>({n,t:{highway:"footway"}});
function sample():StreetExtract {
  return {snapshot,sha:"test",nodes:{
    1:node(8,-30),2:node(8,4),3:node(8,35),4:node(40,-30),5:node(-30,-30),
    6:node(40,35),7:node(-30,35),8:node(8,35),
  },ways:{10:way(1,2,3),11:way(1,4),12:way(1,5),13:way(6,3,7)}};
}
function inspect(raw:StreetExtract,time=now) {
  const ix=buildIndex(raw,[-1,-1,1,1]),net=indexFootpaths(raw,ix,"XX");
  return footpathMatch(origin,ix,net,time).option;
}
test("a footpath between junctions needs two actual branches and zero omitted legs",()=>{
  const ok=inspect(sample());
  assert.ok(ok?.kind==="footpath" && ok.evidence==="between-junctions" && Math.abs(ok.meters-8)<.01);
  const reversed=sample();reversed.ways[10].n.reverse();
  assert.deepEqual(inspect(reversed),ok);
  assert.equal(inspect(sample(),now+91*86400000),undefined);
  for(const mutate of [
    (s:StreetExtract)=>s.ways[13].n=[6,8,7],
    (s:StreetExtract)=>s.ways[10].n.push(1),
    (s:StreetExtract)=>s.ways[11].n=[1,5],
    (s:StreetExtract)=>s.nodes[2].t.barrier="gate",
    (s:StreetExtract)=>s.nodes[3]=node(8,100),
    (s:StreetExtract)=>s.nodes[1]=node(8,-1),
    (s:StreetExtract)=>s.ways[13].t.highway="steps",
    (s:StreetExtract)=>s.ways[11].t.bicycle="designated",
    (s:StreetExtract)=>s.ways[10].t.access="private",
    (s:StreetExtract)=>s.ways[10].t.indoor="yes",
    (s:StreetExtract)=>s.ways[13].t.layer="1",
    (s:StreetExtract)=>s.ways[13].t.footway="crossing",
    (s:StreetExtract)=>s.ways[13].t.opening_hours="Mo",
  ]) {
    const raw=sample();mutate(raw);assert.equal(inspect(raw),undefined,mutate.toString());
  }
});

test("a remote crossing, wall, or competing parallel projection blocks a branch target",()=>{
  for(const type of ["service","footway","barrier"]) {
    const raw=sample();
    if(type==="footway") {
      raw.nodes[9]=node(-9,-20);raw.nodes[10]=node(-9,20);
      raw.ways[14]=way(9,10);
    } else {
      raw.nodes[9]=node(4,23);raw.nodes[10]=node(16,23);
      raw.ways[14]={n:[9,10],t:type==="service"?{highway:type}:{barrier:"wall"}};
    }
    assert.equal(inspect(raw),undefined);
  }
});

test("door traces follow separate shared ways, not stairs or a straight connector",()=>{
  const make=():StreetExtract=>({snapshot,sha:"test",nodes:{
    1:node(-6,5),2:node(6,5),3:node(6,-5),4:node(-6,-5),5:node(6,0,{entrance:"main"}),
    6:node(12,0),7:node(12,8),8:node(12,20),9:node(20,8),10:node(20,0),11:node(12,0),
  },ways:{1:{n:[1,2,5,3,4,1],t:{building:"library"}},2:way(5,6),3:way(6,7),
    4:{n:[7,8],t:{highway:"footway",footway:"sidewalk"}},5:{n:[7,9],t:{highway:"footway",footway:"sidewalk"}},
    6:{n:[6,10],t:{highway:"steps"}}}});
  const refs=(raw:StreetExtract)=>{
    const ix=buildIndex(raw,[-1,-1,1,1]);
    return pinReferences(origin,ix,indexFootpaths(raw,ix,"XX"),now)!;
  };
  const m=refs(make());
  assert.ok(m.doors?.[0].stairs);
  assert.equal(m.doors[0].trace?.length,3);
  assert.ok(Math.abs(doorDistances(m)!.along!-14)<.01);
  assert.equal(pinLineGap(m,origin,now),null);
  const missing=make();missing.ways[3].n[0]=11;
  assert.equal(refs(missing).doors?.[0].trace,undefined);
  const steps=make();steps.ways[3].t.highway="steps";
  assert.equal(refs(steps).doors?.[0].trace,undefined);
  const closed=make();closed.nodes[6].t.barrier="gate";
  assert.equal(refs(closed).doors?.[0].trace,undefined);
  const privateDoor=make();privateDoor.nodes[5].t.access="private";
  assert.equal(refs(privateDoor).doors,undefined);
  const privateHome=make();privateHome.ways[1].t.access="no";
  assert.equal(refs(privateHome).doors,undefined);
});

test("regional opt-in is path-only, and door inspection never moves a route pin",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    assert.match(url,/^\/walk-areas\/[\w.-]+$/);
    return new Response(readFileSync("public"+url));
  });
  for(const [r,id,meters] of [[wa[2],356117977,7.16],[ca[2],467652489,5.21]] as const) {
    const {origin:a,destination:b}=r;
    const points=await walkingPoints(a,b,new AbortController().signal);
    const option=points.destination.option;
    assert.equal(points.origin.option,undefined);
    assert.ok(option?.kind==="footpath" && option.path===id && option.evidence==="between-junctions");
    assert.ok(Math.abs(option.meters-meters)<.01);
    assert.equal(routeTargets(a,b,{},null).end,b);
    assert.equal(routeTargets(a,b,{destination:option},null).end,option.target);
    assert.equal(routeTargets(a,b,{destination:option},{destination:b}).end,b);
  }
  const portland=(await walkingPoints(or[0].origin,or[0].destination,new AbortController().signal)).origin;
  assert.equal(portland.option,undefined);
  const refs=portland.references!;
  assert.equal(refs.doors?.length,1);
  assert.ok(refs.doors[0].main && refs.doors[0].stairs);
  const d=doorDistances(refs)!;
  assert.ok(Math.abs(d.offset-11.35)<.05 && Math.abs(d.along!-30.49)<.05);
  const indy=(await walkingPoints(ind[0].origin,ind[0].destination,new AbortController().signal)).origin;
  assert.equal(indy.option,undefined);
  assert.equal(indy.references?.doors?.length,2);
  assert.equal(doorDistances(indy.references!),undefined);
});
