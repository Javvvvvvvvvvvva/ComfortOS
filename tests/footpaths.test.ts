import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { indexFootpaths, type Footpaths } from "@/lib/routing/indexFootpaths";
import type { StreetExtract } from "@/lib/routing/indexPedestrianWays";
import { routeTargets, type AccessIndex } from "@/lib/routing/pedestrianAccess";
import { footpathMatch } from "@/lib/routing/footpathMatch";
import { walkingPoints } from "@/lib/routing/walkAreas";
import paths from "@/config/data-regions/footpaths.json";
import catalog from "../public/walk-areas/catalog.json";
import al from "../fixtures/routes/alabama-stage-10-5-routes.json";
import oh from "../fixtures/routes/ohio-stage-10-5-routes.json";
import ar from "../fixtures/routes/arkansas-stage-10-5-routes.json";
import or from "../fixtures/routes/oregon-stage-10-5-routes.json";
import tn from "../fixtures/routes/tennessee-stage-10-5-routes.json";
import il from "../fixtures/routes/illinois-stage-10-5-routes.json";

const snapshot="2026-12-20T05:00:00Z", now=Date.parse(snapshot);
const pin={latitude:0,longitude:0};
function xy(x:number,y:number):[number,number] {return [x/111195,y/111195];}
const side=[xy(10,40),xy(60,40)];
const index:AccessIndex={snapshot,bounds:[-1,-1,1,1],walks:[{id:11,line:side}],links:[],obstacles:[],footprints:[]};
function sample():StreetExtract {
  return {snapshot,sha:"sample",nodes:{
    1:{p:side[0],t:{}},2:{p:side[1],t:{}},3:{p:xy(10,20),t:{}},
    4:{p:xy(10,-30),t:{}},5:{p:side[0],t:{}},
  },ways:{
    11:{n:[1,2],t:{highway:"footway",footway:"sidewalk"}},
    12:{n:[1,3],t:{highway:"footway"}},13:{n:[3,4],t:{highway:"footway"}},
  }};
}
const match=(s:StreetExtract)=>footpathMatch(pin,index,indexFootpaths(s,index,"XX"),now);

test("same node chain to an indexed sidewalk is required, with distinct opt-in and original pins",()=>{
  const s=sample(), target=match(s).option!;
  assert.equal(target.kind,"footpath");
  assert.ok(Math.abs(target.meters-10)<0.1);
  assert.equal(target.sidewalk,undefined);
  assert.equal(routeTargets(pin,pin,{},null).start,pin);
  assert.equal(routeTargets(pin,pin,{origin:target},null).start,target.target);
  assert.equal(routeTargets(pin,pin,{origin:target},{origin:pin}).start,pin);
  s.ways[12].n[0]=5;
  assert.equal(match(s).option,undefined);
  s.nodes[3].p=xy(1,20);s.nodes[4].p=xy(1,-30);
  assert.deepEqual(match(s),{context:"footpath"});
});
test("a blocked intermediate leg cannot support a farther footpath",()=>{
  for(const tags of [{access:"private"},{foot:"no"},{tunnel:"yes"},{bridge:"yes"},{layer:"1"},
    {indoor:"yes"},{opening_hours:"Mo-Fr"},{highway:"steps"},{highway:"cycleway"},
    {highway:"service"},{footway:"crossing"},{area:"yes"},{bicycle:"designated"}]){
    const s=sample();
    Object.assign(s.ways[12].t,tags);
    assert.equal(match(s).option,undefined);
  }
  const s=sample();s.nodes[3].t.barrier="gate";
  assert.equal(match(s).option,undefined);
  const long=sample();long.nodes[3].p=xy(10,160);
  assert.equal(match(long).option,undefined);
});
test("stale coverage, walls, competing paths, loop returns and unmapped gaps reject optional targets",()=>{
  const network=indexFootpaths(sample(),index,"XX");
  for (const age of [-1,91*86400000]) assert.deepEqual(footpathMatch(pin,index,network,now+age),{});
  assert.deepEqual(footpathMatch(pin,index,{...network,snapshot:"unknown"},now),{});
  const obstacles=[{id:18,line:[xy(5,-20),xy(5,20)]}];
  assert.deepEqual(footpathMatch(pin,{...index,obstacles},network,now),{});
  for (const id of [13,14]) {
    const other:Footpaths={...network,segments:[...network.segments,[id,xy(-12,-25),xy(-12,12),50,13]]};
    assert.deepEqual(footpathMatch(pin,index,other,now),{});
  }
  const hidden:Footpaths={...network,segments:[...network.segments,[44,xy(5,-10),xy(5,10),-1,-1]]};
  assert.deepEqual(footpathMatch(pin,index,hidden,now),{});
});
test("regional paths are tied to the same dated public data and contain no route responses",()=>{
  assert.deepEqual(paths.map(r=>r.code),catalog.rows.map(r=>r.code));
  for(const entry of paths) {
    const row=catalog.rows.find(r=>r.code===entry.code)!;
    assert.equal(row.hash,entry.baseHash);
    const bytes=readFileSync("public/walk-areas/"+entry.file);
    assert.equal(bytes.length,entry.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"),entry.hash);
    const bundle=JSON.parse(gunzipSync(bytes).toString());
    const base=JSON.parse(gunzipSync(readFileSync("public/walk-areas/"+row.file)).toString());
    assert.equal(base.inputSha256,bundle.inputSha256);
    assert.equal(bundle.snapshot,base.snapshot);
    assert.equal(bundle.code,row.code);
    assert.ok(bundle.credit.includes("OpenStreetMap"));
    assert.ok(!("nodes" in bundle || "routes" in bundle || "addresses" in bundle));
  }
});
test("real regional files distinguish path, door, park, plaza and unresolved ambiguity",async t=>{
  t.mock.method(Date,"now",()=>now);
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string)=>{calls.push(url);return new Response(readFileSync("public"+url));});
  async function check(route:typeof al[number]) {
    return walkingPoints(route.origin,route.destination,new AbortController().signal);
  }
  const first=await check(al[0]);
  assert.equal(first.origin.option?.kind,"footpath");
  assert.equal(first.destination.option?.kind,"sidewalk");
  assert.equal((await check(oh[2])).destination.option?.kind,"footpath");
  assert.equal((await check(il[1])).origin.option,undefined);
  for(const [r,context] of [[ar.find(p=>p.id.includes("fort-smith"))!,"park"],
    [or.find(p=>p.id.includes("portland"))!,"door"],[tn.find(p=>p.id.includes("knoxville"))!,"plaza"]] as const) {
    const m=await check(r);
    assert.equal(m.origin.context,context);
    assert.equal(m.origin.option,undefined);
  }
  assert.ok(calls.every(s=>s.startsWith("/walk-areas/")&&!s.includes("?")));
});
test("tampering or aborting the supplemental download leaves normal routing and the other endpoint available",async t=>{
  t.mock.method(Date,"now",()=>now);
  let offline=false;
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    if(url.includes("paths-")){
      if(offline) throw Error("aborted");
      return new Response("altered");
    }
    return new Response(readFileSync("public"+url));
  });
  for (offline of [true,false]) {
    const m=await walkingPoints(al[0].origin,al[0].destination,new AbortController().signal);
    assert.deepEqual(m.origin,{covered:true});
    assert.equal(m.destination.option?.kind,"sidewalk");
  }
});
