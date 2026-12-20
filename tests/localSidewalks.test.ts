import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import type { AccessIndex } from "@/lib/routing/pedestrianAccess";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { localSidewalk, type Survey } from "@/lib/routing/localSidewalks";
import { walkingPoints } from "@/lib/routing/walkAreas";
import local from "@/config/data-regions/local-download.json";
import sources from "@/config/data-regions/local-sidewalks.json";
import la from "../fixtures/routes/louisiana-stage-10-5-routes.json";
import ct from "../fixtures/routes/connecticut-stage-10-5-routes.json";
import de from "../fixtures/routes/delaware-stage-10-4-routes.json";

const snapshot = "2026-12-20T00:00:00Z", time = Date.parse(snapshot);
const pin = {latitude:0,longitude:0};
const bounds: AccessIndex["bounds"] = [-1,-1,1,1];
const index: AccessIndex = {snapshot,bounds,walks:[],links:[],obstacles:[],footprints:[]};
const xy = (x:number,y:number):[number,number]=>[x/111195,y/111195];
const line = (x:number) => [xy(x,-20),xy(x,20)];
const base: Survey = {key:"bca58db",bounds,snapshot,lines:[{id:-1,line:line(10)}],excluded:[],surfaces:[]};
const signal = new AbortController().signal;
const path = "/walk-areas/"+local.file;
const date = Date.parse(local.areas.map(a=>a.snapshot).sort().at(-1)!) + 1000;

test("all local surveys match published sources, timestamps, extents and checksum",()=>{
  const bytes = readFileSync("public"+path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),local.hash);
  assert.equal(bytes.length,local.bytes);
  const surveys:Survey[] = JSON.parse(gunzipSync(bytes).toString());
  assert.deepEqual(surveys.map(({key,bounds,snapshot,lines})=>({key,bounds,snapshot,code:sources[key].code,lines:!!lines.length})),local.areas);
  const paths = readFileSync("public/walk-areas/"+local.support.file);
  assert.equal(createHash("sha256").update(paths).digest("hex"),local.support.hash);
  assert.deepEqual(new Set(surveys.map(s=>s.key)),new Set(Object.keys(sources)));
  for (const s of surveys) assert.ok(s.lines.every(l=>l.id < 0));
});
test("a surveyed line is never an entrance, implicit edit, crossing or detached replacement",()=>{
  const support={code:"LA",snapshot,lines:[{id:123,line:line(11)}]};
  const target = localSidewalk(pin,index,[base],time,support).option!;
  assert.equal(target.kind,"sidewalk");
  assert.equal(target.door,undefined);
  assert.equal(routeTargets(pin,pin,{},null).end,pin);
  assert.equal(routeTargets(pin,pin,{destination:target},null).end,target.target);
  assert.equal(routeTargets(pin,pin,{destination:target},{destination:pin}).end,pin);
  for (const extra of [{obstacles:[{id:32,line:line(5)}]},{walks:[{id:3,line:line(-12)}]}]) {
    assert.deepEqual(localSidewalk(pin,{...index,...extra},[base],time),{});
  }
  for (const surveys of [[],[base,base],[{...base,excluded:[line(6)]}],
    [{...base,lines:[...base.lines,{id:-2,line:line(-10)}]}],[{...base,lines:[{id:-3,line:line(36)}]}]]) {
    assert.deepEqual(localSidewalk(pin,index,surveys,time),{});
  }
  for (const age of [-1,91*86400000]) assert.deepEqual(localSidewalk(pin,index,[base],time+age),{});
  assert.deepEqual(localSidewalk(pin,index,[{...base,snapshot:"invalid"}],time),{});
  assert.equal(localSidewalk(pin,index,[{...base,lines:[{id:-1,line:line(1)}]}],time).option,undefined);
});
test("surface interiors, holes, edges and overlaps never create routed targets",()=>{
  const ring=(x:number)=>[xy(x,-10),xy(10,-10),xy(10,10),xy(x,10),xy(x,-10)];
  const check=(rings:ReturnType<typeof ring>[],duplicate=false)=>{
    const area={id:1,rings};
    return localSidewalk(pin,index,[{...base,lines:[],surfaces:duplicate ? [area,area] : [area]}],time);
  };
  assert.equal(check([ring(-10)]).evidence?.relation,"area");
  assert.equal(check([ring(-10)]).option,undefined);
  assert.equal(check([ring(2)]).evidence?.relation,"near");
  assert.deepEqual(check([ring(-10),ring(-5).map(([x,y])=>[x*.8,y*.8])]),{});
  assert.deepEqual(check([ring(-10)],true),{});
  assert.deepEqual(check([ring(0)]),{});
  assert.deepEqual(check([ring(8)]),{});
});

test("client uses one local file for both Hartford pins, no shifted target or external request",async t=>{
  t.mock.method(Date,"now",()=>date);
  const urls:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string)=>{urls.push(url);return new Response(readFileSync("public"+url))});
  const {origin,destination}=ct[0];
  const m=await walkingPoints(origin,destination,signal);
  assert.deepEqual(Object.values(m).map(a=>a.evidence?.relation),["area","near"]);
  assert.ok(!m.origin.option && !m.destination.option);
  assert.equal(urls.filter(u=>u===path).length,1);
  assert.ok(urls.every(u=>u.startsWith("/walk-areas/")&&!u.includes("?")));
});
test("missing support, a single crossing and multiple paths cannot support a sidewalk target",()=>{
  for (const lines of [[],[{id:23,line:[xy(-10,0),xy(30,0)]}],[{id:1,line:line(9)},{id:2,line:line(11)}]]) {
    const r=localSidewalk(pin,index,[base],time,{code:"LA",snapshot,lines});
    assert.equal(r.evidence?.relation,"unlinked");
    assert.equal(r.option,undefined);
  }
  assert.equal(localSidewalk(pin,index,[base],time).option,undefined);
});
test("client keeps Baton Rouge informational and requires the independent footway file in Delaware",async t=>{
  t.mock.method(Date,"now",()=>date);
  let fault = 0;
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    if (url===path && fault===1) return new Response("tampered");
    if (url===path && fault===2) throw Error("offline");
    if (url.endsWith(local.support.file) && fault===3) return new Response("tampered");
    return new Response(readFileSync("public"+url));
  });
  const {origin,destination}=la[1];
  for (fault of [0,1,2]) {
    const m = await walkingPoints(origin,destination,signal);
    assert.ok(m.origin.option?.kind==="sidewalk" && m.origin.option.sidewalk > 0 && !m.origin.evidence);
    assert.equal(m.destination.covered,true);
    assert.equal(m.destination.option,undefined);
    assert.equal(m.destination.evidence?.relation,fault ? undefined : "unlinked");
    assert.equal(m.destination.evidence?.source,fault ? undefined : "bca58db");
  }
  fault=0;
  const route = de.find(r=>r.id.includes("rehoboth"))!;
  const m=await walkingPoints(route.origin,route.destination,signal);
  assert.equal(m.origin.option,undefined);
  assert.equal(m.destination.evidence?.source,"0f1ede1");
  assert.equal(m.destination.option?.kind,"sidewalk");
  fault=3;
  const offline=await walkingPoints(route.origin,route.destination,signal);
  assert.equal(offline.destination.option,undefined);
  assert.equal(offline.destination.evidence?.relation,"unlinked");
});
