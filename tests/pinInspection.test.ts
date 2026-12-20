import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { inspectPin, visitorGuide, type InspectionFile } from "@/lib/routing/pinInspection";
import { walkingPoints } from "@/lib/routing/walkAreas";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { pinLineGap } from "@/lib/routing/pinReferences";
import spec from "../config/data-regions/inspection.json";
import links from "../config/data-regions/visitor-guides.json";
import hi from "../fixtures/routes/hawaii-stage-10-5-routes.json";
import dc from "../fixtures/routes/dc-stage-10-4-routes.json";
import de from "../fixtures/routes/delaware-stage-10-4-routes.json";
import sd from "../fixtures/routes/south-dakota-stage-10-5-routes.json";
import wy from "../fixtures/routes/wyoming-stage-10-5-routes.json";

const now=Date.parse("2026-12-20T19:00:00Z");
const path="/walk-areas/"+spec.file;
const bytes=readFileSync("public"+path);
const records:InspectionFile=JSON.parse(bytes.toString());
const signal=new AbortController().signal;

test("registration is anonymous, bounded, content-addressed and never a routing choice",()=>{
  assert.equal(createHash("sha256").update(bytes).digest("hex"),spec.hash);
  assert.deepEqual(records.areas.map(a=>[a.x,a.y]),spec.centers);
  assert.equal(records.areas.length,16);
  assert.equal(records.areas.filter(a=>a.waterRadius>0).length,5);
  for(const a of records.areas){
    const pin={latitude:a.y,longitude:a.x};
    const info=inspectPin(pin,records,now);
    assert.ok(!("option" in info));
    assert.equal(!!info.water,a.waterRadius>0);
    assert.equal(!!info.references,!info.water);
    if(info.references) {
      assert.equal(pinLineGap(info.references,pin,now),null);
      assert.ok(info.references.focus.every(xy=>xy.every(Number.isFinite)));
      assert.ok(info.references.lines.every(l=>l.isolated));
      for(const surface of info.references.surfaces??[]) {
        for(const ring of surface)assert.deepEqual(ring[0],ring.at(-1));
      }
    }
    assert.deepEqual(inspectPin(pin,records,now+91*86400000),{});
    assert.deepEqual(inspectPin(pin,records,now-86400000),{});
    assert.deepEqual(inspectPin(pin,{...records,areas:[a,a]},now),{});
  }
});

test("overlapping mapped water does not extend to an entire neighborhood or imply an entrance",()=>{
  const p=de[1].destination;
  assert.deepEqual(inspectPin(p,records,now),{water:true});
  assert.deepEqual(inspectPin({...p,latitude:p.latitude+.00022},records,now),{});
  assert.deepEqual(inspectPin({...p,latitude:NaN},records,now),{});
  assert.deepEqual(inspectPin(p,{...records,checked:"invalid"},now),{});
});

test("exact visitor links are time-limited and never inferred from a dropped pin or name alone",()=>{
  assert.equal(links.guides.length,28);
  for(const row of links.guides){
    const place={id:"poi",name:row.name,coordinate:{latitude:row.latitude,longitude:row.longitude}};
    const url=visitorGuide(place,now)?.url;
    assert.equal(url,row.url);
    assert.equal(new URL(url!).protocol,"https:");
    assert.equal(visitorGuide({...place,name:"Near "+place.name},now),undefined);
    assert.equal(visitorGuide({...place,coordinate:{latitude:0,longitude:0}},now),undefined);
    assert.equal(visitorGuide({...place,id:"selected:foo"},now),undefined);
    assert.equal(visitorGuide({...place,category:"current-location"},now),undefined);
    assert.equal(visitorGuide(place,now+91*86400000),undefined);
  }
  assert.equal(visitorGuide({id:"poi",name:"Queen Kaʻahumanu Center",coordinate:hi[2].destination},now)?.label,"Visitor info");
  assert.equal(visitorGuide({id:"poi",name:"City Park",coordinate:wy[1].destination},now),undefined);
});

test("actual app entry shows areas, stairs, lines and water separately, retaining original pins",async t=>{
  t.mock.method(Date,"now",()=>now);
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:string)=>{
    calls.push(url);return new Response(readFileSync("public"+url));
  });
  async function check({origin,destination}:typeof hi[number],existingOrigin?:string){
    calls.length=0;
    const result=await walkingPoints(origin,destination,signal);
    assert.equal(result.origin.option?.kind,existingOrigin);
    assert.equal(result.destination.option,undefined);
    assert.equal(calls.filter(c=>c===path).length,1);
    assert.ok(calls.every(c=>/^\/walk-areas\/[\w.-]+$/.test(c)));
    const trip=routeTargets(origin,destination,{},null);
    assert.equal(trip.start,origin);assert.equal(trip.end,destination);
    return result;
  }
  const pair=await check(dc[0]);
  for(const v of [pair.origin,pair.destination]){
    assert.ok(v.references?.surfaces?.length);assert.equal(v.references.lines.length,0);
  }
  assert.equal((await check(hi[2])).destination.references?.inventory,"6486281");
  assert.equal((await check(sd[0])).origin.references?.inventory,"d0aaec3");
  assert.ok((await check(wy[1])).origin.references?.kinds.includes("stairs"));
  assert.equal((await check(de[1],"sidewalk")).destination.water,true);
});

test("corrupt supplementary files fail closed without disabling original walking",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async(url:string)=>new Response(url===path?"altered":readFileSync("public"+url)));
  for(const r of [hi[2],de[1],dc[0]]){
    const m=await walkingPoints(r.origin,r.destination,signal);
    assert.deepEqual(m.destination,{covered:true});
    if(r===de[1])assert.equal(m.origin.option?.kind,"sidewalk");
  }
});
