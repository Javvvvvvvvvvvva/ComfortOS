import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gapFootprint, type GapReview } from "@/lib/routing/gapReview";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { walkingPoints } from "@/lib/routing/walkAreas";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import hi from "../fixtures/routes/hawaii-stage-10-5-routes.json";
import sd from "../fixtures/routes/south-dakota-stage-10-5-routes.json";

const now = Date.parse("2026-12-20T22:00:00Z");
const point = (x:number, y:number) => ({longitude:x/100000,latitude:y/100000});
const pin = point(0,0);
const review:GapReview = {
  pin, bounds:[-1,-1,1,1], snapshot:new Date(now).toISOString(),
  footprints:[{id:1,line:[[.0001,-.0001],[.0002,-.0001],[.0002,.0001],[.0001,.0001],[.0001,-.0001]]}],
};

test("require a strict interior crossing with both ends outside, not touches or walls",()=>{
  const end = point(40,0);
  assert.equal(gapFootprint(review,pin,end,now)?.id,1);
  assert.equal(gapFootprint({...review,pin:end},end,pin,now)?.id,1);
  for (const target of [point(0,0),point(40,40),point(15,0),point(20,0),point(120,0)]) {
    assert.equal(gapFootprint(review,pin,target,now),undefined);
  }
  const edge = point(0,10);
  assert.equal(gapFootprint({...review,pin:edge},edge,point(40,10),now),undefined);
});

test("never transfer a warning to another pin, outside the extract or beyond its lifetime",()=>{
  const end=point(40,0);
  for (const t of [NaN,now-1,now+91*86400000]) assert.equal(gapFootprint(review,pin,end,t),undefined);
  assert.equal(gapFootprint(undefined,pin,end,now),undefined);
  assert.equal(gapFootprint(review,point(1,0),end,now),undefined);
  assert.equal(gapFootprint({...review,bounds:[-1,-1,0.0003,1]},pin,end,now),undefined);
  assert.equal(gapFootprint({...review,footprints:[]},pin,end,now),undefined);
});

test("unchanged HI/SD pins versus independent OSM road projections, not provider responses",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    assert.match(url,/^\/walk-areas\/[\w.-]+$/);
    return new Response(readFileSync("public"+url));
  });
  // Project onto OSM ways 289971325 and 506269617 (2026-12-18), respectively.
  for(const {pair:{origin,destination},road,id,meters} of [
    {pair:hi[2],road:{longitude:-156.4809711,latitude:20.8935659},id:192796207,meters:46.52},
    {pair:sd[0],road:{longitude:-96.72838876076003,latitude:43.56010080345052},id:715529182,meters:47.44},
  ]) {
    const match=(await walkingPoints(origin,destination,new AbortController().signal)).origin;
    assert.equal(match.option,undefined);
    assert.equal(routeTargets(origin,destination,{},null).start,origin);
    assert.ok(Math.abs(coordinateDistanceMeters(origin,road)-meters)<.02);
    assert.equal(gapFootprint(match.review,origin,road)?.id,id);
    if (origin===sd[0].origin) {
      assert.equal(match.references?.inventory,"d0aaec3");
      const [longitude,latitude]=match.references.focus[0];
      assert.equal(gapFootprint(match.review,origin,{longitude,latitude})?.id,id);
    } else assert.equal(match.references?.wider,true);
  }
});

