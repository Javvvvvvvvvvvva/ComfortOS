import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { MINNEAPOLIS_CENTER } from "@/lib/geo/types";
import { compactBuildings, containsPoint, preferFlat, viewCell, type BuildingView } from "@/lib/map/buildingView";
import { buildingMesh } from "@/lib/map/buildingLayer";
import type { Building } from "@/lib/environment/buildings/types";
import { getEdgeRateLimitPolicy } from "@/lib/api/distributedRateLimit";
import { POST } from "@/app/api/map/buildings/route";
import { listUsJurisdictionCoverage } from "@/lib/regions/usStates";

const {bounds} = viewCell(MINNEAPOLIS_CENTER);
const sample: Building = {
  id: "test-id", heightSource:"provider", heightMeters:18, minHeightMeters:3, source:"test", confidence:1,
  footprint: { type:"Polygon", coordinates: [
    [[-93.26,44.97],[-93.261,44.97],[-93.261,44.971],[-93.26,44.971],[-93.26,44.97]],
  ] },
};

test("the 51 public reference cells are eligible and do not send exact selected points", () => {
  const regions = listUsJurisdictionCoverage();
  const visited = new Set<string>();
  for (const file of readdirSync("fixtures/routes").filter(f=>/stage-10-[45]-routes.json$/.test(f))) {
    const [place] = JSON.parse(readFileSync("fixtures/routes/" + file,"utf8"));
    const code = place.id.split("-")[0].toUpperCase();
    const region = regions.find(j => j.code === code)!;
    const [west,south,east,north] = region.bbox;
    const cell = viewCell(place.origin);
    assert.ok(containsPoint({west,south,east,north}, cell.center),code);
    assert.ok(containsPoint(cell.bounds, place.origin));
    assert.deepEqual(viewCell(cell.center), cell);
    visited.add(code);
  }
  assert.equal(visited.size,51);
  assert.notDeepEqual(viewCell(MINNEAPOLIS_CENTER).center,MINNEAPOLIS_CENTER);
  assert.equal(getEdgeRateLimitPolicy("/api/map/buildings")?.limit,12);
});

test("unknown and invalid heights do not generate buildings or leak provider data", () => {
  const input: Building[] = [sample,{...sample,heightSource:"unknown"},{...sample,heightMeters:null},
    {...sample,heightMeters:NaN},{...sample,heightMeters:1},{...sample,heightSource:"floors-derived"}];
  const view = compactBuildings(input,bounds);
  assert.deepEqual(view.blocks.map(b=>b.estimated),[false,true]);
  assert.equal(view.blocks[0].base,3);
  assert.ok(!JSON.stringify(view).includes("test-id"));
  assert.equal(sample.footprint.coordinates[0].length,5);
  const dense = compactBuildings(Array(1350).fill(sample),bounds);
  assert.equal(dense.partial,true);
  assert.equal(dense.blocks.length,1200);
});

test("a courtyard and separate buildings stay separate and the initial real mesh is finite", () => {
  const outer = sample.footprint.type === "Polygon" ? sample.footprint.coordinates[0] : [];
  const withHole: Building = {...sample,footprint:{type:"MultiPolygon",coordinates:[
    [outer, [[-93.2603,44.9703],[-93.2603,44.9705],[-93.2605,44.9705],[-93.2603,44.9703]]],
    [outer],
  ]}};
  const view = compactBuildings([withHole],bounds);
  assert.equal(view.blocks.length,2);
  assert.equal(view.blocks[0].rings.length,2);
  const {geometry} = buildingMesh(view);
  assert.equal(geometry.index!.count / 3, 31);
  geometry.dispose();
  const startup: BuildingView = JSON.parse(readFileSync("public/buildings-20260819.json","utf8"));
  assert.deepEqual(startup.bounds,bounds);
  const real = buildingMesh(startup).geometry;
  assert.ok(real.index!.count > 3000);
  assert.ok(real.attributes.position.array.every(Number.isFinite));
  real.dispose();
});

test("2D starts on resource-constrained devices and reduced-motion or data-saving settings", () => {
  for (const settings of [{cores:2}, {memory:4}, {saveData:true}, {reduced:true}])
    assert.ok(preferFlat({reduced:false,...settings}));
  assert.equal(preferFlat({reduced:false,cores:8,memory:8}),false);
});

test("public building requests reject exact coordinates, invalid input and foreign views", async () => {
  const query = (point:unknown) => POST(new Request("https://example.test/api/map/buildings", {
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(point),
  }));
  assert.equal((await query(null)).status,400);
  assert.equal((await query(MINNEAPOLIS_CENTER)).status,400);
  assert.equal((await query({latitude:0,longitude:0})).status,204);
});
