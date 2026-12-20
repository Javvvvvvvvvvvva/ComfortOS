import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { buildIndex, type StreetExtract } from "@/lib/routing/indexPedestrianWays";
import { indexFootpaths } from "@/lib/routing/indexFootpaths";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { recoverSidewalk } from "@/lib/routing/sidewalkRecovery";
import { walkingPoints } from "@/lib/routing/walkAreas";
import { MapboxWalkingRoutingProvider } from "@/lib/routing/providers/mapboxWalkingRoutingProvider";
import me from "../fixtures/routes/maine-stage-10-5-routes.json";
import mi from "../fixtures/routes/michigan-stage-10-5-routes.json";
import nh from "../fixtures/routes/new-hampshire-stage-10-5-routes.json";
import az from "../fixtures/routes/arizona-stage-10-5-routes.json";

const snapshot="2026-12-20T05:00:00Z", now=Date.parse(snapshot);
const pin={latitude:0,longitude:0};
const side={highway:"footway",footway:"sidewalk"};
const node=(x:number,y:number,t:Record<string,string>={}):StreetExtract["nodes"][number]=>
  ({p:[x/111195,y/111195],t});
function network():StreetExtract {
  return {snapshot,sha:"fixture",nodes:{
    1:node(6,-30),2:node(6,30),3:node(6,40,{highway:"crossing",crossing:"marked"}),
    4:node(6,50),5:node(34,50),6:node(60,50),7:node(-20,40),8:node(30,40),
  },ways:{
    10:{n:[1,2],t:{...side}},11:{n:[2,3,4],t:{highway:"footway",footway:"crossing"}},
    12:{n:[4,5],t:{...side}},13:{n:[5,6],t:{...side}},
    14:{n:[7,3,8],t:{highway:"residential"}},
  }};
}
function match(raw:StreetExtract, time=now) {
  const index=buildIndex(raw,[-1,-1,1,1]);
  return recoverSidewalk(pin,index,indexFootpaths(raw,index,"XX"),time);
}
test("only explicit choice can target the sidewalk, never the crossing itself",()=>{
  const raw=network();
  const end=match(raw).option;
  assert.ok(end?.kind==="sidewalk" && end.sidewalk===10 && end.evidence==="marked-link");
  assert.ok(Math.abs(end.meters-6)<0.05);
  assert.equal(routeTargets(pin,pin,{},null).end,pin);
  assert.equal(routeTargets(pin,pin,{destination:end},null).end,end.target);
  assert.equal(routeTargets(pin,pin,{destination:end},{destination:pin}).end,pin);
  for(const age of [-1,91*86400000]) assert.deepEqual(match(raw,now+age),{});
  raw.nodes[9]=node(6,30);
  raw.ways[11].n[0]=9;
  assert.deepEqual(match(raw),{});
});
test("refuse crossing with a road gap, driveway, rail, restrictions, obstructions or two approaches",()=>{
  const edits:((r:StreetExtract)=>void)[]=[
    r=>{delete r.ways[14];},
    r=>{r.ways[15]={n:[1,7],t:{highway:"service"}};},
    r=>{r.ways[15]={n:[3,8],t:{railway:"rail"}};},
    r=>{r.nodes[3].t.crossing="unmarked";},
    r=>{r.nodes[2].t.barrier="kerb";},
    r=>{r.ways[11].t.access="private";},
    r=>{r.ways[10].t.foot="no";},
    r=>{r.nodes[9]=node(3,30);r.nodes[10]=node(3,-30);r.ways[15]={n:[9,10],t:{barrier:"fence"}};},
    r=>{r.nodes[9]=node(-7,-30);r.nodes[10]=node(-7,30);r.ways[10].n=[10,9,1,2];},
  ];
  for(const edit of edits) {
    const raw=network();edit(raw);
    assert.deepEqual(match(raw),{},edit.toString());
  }
});
test("shared corner is context only and requires one common ID, not nearby geometry",()=>{
  const raw:StreetExtract={snapshot,sha:"fixture",nodes:{
    1:node(6,-30),2:node(6,6),3:node(-30,6),4:node(6,6)},
    ways:{1:{n:[1,2],t:side},2:{n:[2,3],t:side}}};
  assert.deepEqual(match(raw),{context:"corner"});
  raw.ways[2].n[0]=4;
  assert.deepEqual(match(raw),{});
});
test("nearby line and a mapped door are context only, not public entrance evidence",()=>{
  const raw=network();
  raw.nodes[1]=node(1,-30);raw.nodes[2]=node(1,30);
  assert.deepEqual(match(raw),{context:"sidewalk"});
  const wall:StreetExtract={snapshot,sha:"fixture",nodes:{1:node(-6,6,{entrance:"yes"}),
    2:node(6,6),3:node(6,-6),4:node(-6,-6)},ways:{1:{n:[1,2,3,4,1],t:{building:"library"}}}};
  assert.deepEqual(match(wall),{context:"entry"});
  wall.nodes[2].t.entrance="yes";
  assert.deepEqual(match(wall),{});
  wall.ways[1].t.access="private";
  delete wall.nodes[2].t.entrance;
  assert.deepEqual(match(wall),{});
});
test("app entry: distinct regional cases with a conflicting service road and an unverified door",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>new Response(readFileSync("public"+url)));
  const check=(r:typeof me[number])=>walkingPoints(r.origin,r.destination,new AbortController().signal);
  assert.deepEqual((await check(me[1])).destination,{covered:true,context:"corner"});
  const link=(await check(mi[2])).destination.option;
  assert.ok(link?.kind==="sidewalk" && link.evidence==="marked-link");
  const park=(await check(nh.find(r=>r.id.includes("portsmouth"))!)).destination;
  assert.ok(park.covered && !park.option && !park.context && !park.evidence);
  assert.ok(park.references?.lines.length);
  const {references,...tucson}=(await check(az.find(r=>r.id.includes("tucson"))!)).origin;
  assert.deepEqual(tucson,{covered:true,context:"entry"});
  assert.equal(references?.doors?.length,1);
  assert.equal(references.doors[0].main,false);
});

test("both walking requests use the selected destination; reference and user pins remain distinct (offline)",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>new Response(readFileSync("public"+url)));
  for(const pair of [me[1],mi[2]]) {
    const {origin,destination}=pair;
    const choice=(await walkingPoints(origin,destination,new AbortController().signal)).destination.option;
    if(pair===me[1]) assert.equal(choice,undefined);
    else assert.ok(choice?.kind==="sidewalk" && choice.evidence==="marked-link");
    const requests:string[]=[];
    const provider=new MapboxWalkingRoutingProvider({
      accessToken:["pk","test","offline"].join("."),
      fetcher:async url=>{requests.push(String(url));return new Response(null,{status:503});},
    });
    for(const selected of [{},{destination:choice}]) {
      const {start,end}=routeTargets(origin,destination,selected,null);
      const request={origin:start!,destination:end!,departureTime:snapshot};
      await assert.rejects(provider.getWalkingRoute(request));
      await assert.rejects(provider.getWalkingRouteCandidates(request));
    }
    assert.equal(requests.length,4);
    for(const [i,request] of requests.entries()) {
      const url=new URL(request);
      const end: typeof destination = i<2 || !choice ? destination : choice.target;
      assert.equal(url.pathname,"/directions/v5/mapbox/walking/"+origin.longitude+","+origin.latitude+
        ";"+end.longitude+","+end.latitude);
      assert.equal(url.searchParams.get("alternatives"),String(i%2===1));
    }
  }
});
