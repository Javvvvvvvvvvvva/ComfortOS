import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {venueStart, stillOffered} from "@/lib/routing/venueStart";
import {walkingPoints} from "@/lib/routing/walkAreas";
import {routeTargets} from "@/lib/routing/pedestrianAccess";
import {routeEndpoints, adjustmentGap} from "@/lib/map/routeDisplay";
import {endpointOffsets} from "@/lib/routing/endpointFit";
import type {LineStringGeometry} from "@/lib/geo/types";
import hi from "../fixtures/routes/hawaii-stage-10-5-routes.json";
import sd from "../fixtures/routes/south-dakota-stage-10-5-routes.json";

const now = Date.parse("2026-12-20T19:30:00Z");
const cases = [
  {pair:hi[2], name:"Maui Arts and Cultural Center", shift:41, latitude:20.89356, longitude:-156.48090},
  {pair:sd[0], name:"Falls Park", shift:269, latitude:43.558065, longitude:-96.725997},
];

test("named starts are optional and leave the original endpoint classifications intact",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    assert.match(url,/^\/walk-areas\/[\w.-]+$/);
    return new Response(readFileSync("public"+url));
  });
  for (const {pair:{origin,destination},name,shift,latitude,longitude} of cases) {
    const result=await walkingPoints(origin,destination,new AbortController().signal);
    assert.equal(result.origin.option,undefined);
    assert.equal(result.origin.water,undefined);
    const place={id:"poi",name,coordinate:origin};
    const choice=venueStart(place);
    assert.ok(choice);
    assert.equal(choice.kind,"meeting point");
    assert.equal(Math.round(choice.meters),shift);
    assert.deepEqual(choice.target,{latitude,longitude});
    assert.equal(stillOffered(choice,place),true);
    assert.equal(stillOffered(choice,{...place,name:"Elsewhere"}),false);
    assert.equal(routeTargets(origin,destination,{},null).start,origin);
    const selected={origin:choice};
    const trip=routeTargets(origin,destination,selected,null);
    assert.deepEqual(trip.start,choice.target);
    assert.equal(trip.end,destination);
    assert.equal(routeTargets(origin,destination,selected,{origin}).used.origin,undefined);
    assert.equal(routeTargets(origin,destination,selected,{destination}).start,choice.target);
    t.mock.method(Date,"now",()=>now+91*86400000);
    assert.equal(stillOffered(choice,place),false);
    t.mock.method(Date,"now",()=>now);
  }
});

test("same-name lookalikes, GPS, pins, address features and stale reviews cannot move a walk",()=>{
  for (const {pair:{origin},name} of cases) {
    const p={name,coordinate:origin,id:"poi"};
    for (const change of [{name:"Near "+name},{name:name+" Parking"},{id:"selected:pin"},
      {category:"current-location"},{id:"device-location"},{category:"map-selection"},
      {category:"address"},{category:"intersection"},{coordinate:{...origin,latitude:NaN}},
      {coordinate:{...origin,longitude:origin.longitude+.03}}]) {
      assert.equal(venueStart({...p,...change},now),undefined);
    }
    for (const time of [NaN,now-86400000,now+91*86400000]) assert.equal(venueStart(p,time),undefined);
    assert.equal(venueStart({...p,coordinate:venueStart(p,now)!.target},now),undefined);
  }
  assert.ok(venueStart({id:"poi",name:"Maui Arts & Cultural Center",coordinate:hi[2].origin},now));
});

test("simulated arrival on or off a meeting point never rewrites the baseline gap",()=>{
  for (const {name,pair:{origin,destination}} of cases) {
    const choice=venueStart({id:"poi",name,coordinate:origin},now)!;
    const {longitude,latitude}=choice.target;
    for (const m of [0,2.9,3.1,7,47]) {
      const geometry:LineStringGeometry={type:"LineString",coordinates:[
        [longitude,latitude-m/111195],[destination.longitude,destination.latitude],
      ]};
      const actual=routeEndpoints(geometry,origin,destination);
      const gap=adjustmentGap(actual.origin,choice);
      assert.equal(gap?.reference,m>3?"selected point":"original pin");
      assert.ok(Math.abs(endpointOffsets(geometry,choice.target,destination)!.start-m)<.01);
      assert.ok(endpointOffsets(geometry,origin,destination)!.start>35);
      assert.equal(actual.destination?.gapMeters,null);
    }
  }
});
