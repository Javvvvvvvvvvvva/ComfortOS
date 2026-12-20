import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { getUsStateCatalog } from "@/lib/regions/usStates";
import { POST } from "@/app/api/map/walking-points/route";
import { normalizeWalkArea } from "@/lib/routing/providers/walkAreaProvider";
import { walkingPoints, walkCell, uncovered } from "@/lib/routing/walkAreas";
import { accessPoint, inBounds, type AccessIndex } from "@/lib/routing/pedestrianAccess";
import { buildIndex, type StreetExtract } from "@/lib/routing/indexPedestrianWays";
import downloads from "@/config/data-regions/walk-downloads.json";

const catalog = JSON.parse(readFileSync("public/walk-areas/catalog.json","utf8"));
const getFiles = (url: string) => new Response(readFileSync("public" + url));
const pin = { latitude: 47.605423, longitude: -122.331531 };
const cell = walkCell(pin);
const {x,y} = cell;
const signal = new AbortController().signal;

test("each state and DC has a dated, checksummed, publicly downloadable sample with precise inner bounds", () => {
  assert.deepEqual(downloads.map(d => d.code).sort(), getUsStateCatalog().jurisdictions.map(j=>j.code).sort());
  assert.equal(catalog.rows.length,51);
  for (const row of catalog.rows) {
    const bytes = readFileSync("public/walk-areas/" + row.file);
    assert.ok(downloads.some(d=>d.file === row.file && d.snapshot === row.snapshot && d.code === row.code));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),row.hash);
    const index = JSON.parse(gunzipSync(bytes).toString());
    assert.equal(index.snapshot,row.snapshot);
    assert.ok(index.walks.length > 0 && index.walks.length === row.sidewalks);
    assert.ok(index.attribution.includes("OpenStreetMap"));
    assert.deepEqual(index.boxes,row.boxes);
    assert.ok(index.boxes.every(([w,s,e,n]:number[])=>w<e && s<n && e-w < .05 && n-s < .01));
    assert.ok(index.walks.every((w: {line:number[][]})=>w.line.length>1));
    assert.ok(!("nodes" in index) && !("ways" in index) && !("tags" in index));
  }
});

test("two campus paths meet mapped sidewalks; neither becomes a public door, no external request", async t => {
  const row = downloads.find(d=>d.code==="WA")!;
  const bundle = JSON.parse(gunzipSync(readFileSync("public/walk-areas/"+row.file)).toString()) as AccessIndex;
  const [start,end] = [11950728720,11950728706].map(id=>{
    const [longitude,latitude] = bundle.junctions!.find(l=>l.door===id)!.line[0];
    return {longitude,latitude};
  });
  t.mock.method(Date,"now",()=> Date.parse(row.snapshot)+3600000);
  const call = t.mock.method(globalThis,"fetch", async (url:string)=>getFiles(url));
  const a = await walkingPoints(start,end,signal);
  assert.equal(call.mock.callCount(),2);
  assert.deepEqual(Object.values(a).map(v=>v.option?.kind),["junction","junction"]);
  assert.equal(a.origin.option?.door,undefined);
  assert.ok(!inBounds({latitude:0,longitude:0},bundle.bounds));
  assert.equal(accessPoint(start,bundle,Date.parse(bundle.snapshot)+100*86400000),null);
});

test("regional file tampering never initiates a fallback network lookup", async t => {
  const [w,s,e,n] = catalog.rows[0].boxes[0];
  const p = { longitude:(w+e)/2, latitude:(s+n)/2 };
  const call = t.mock.method(globalThis,"fetch",async (url:string) =>
    url.endsWith("catalog.json") ? getFiles(url) : new Response("bad"));
  const result = await walkingPoints(p,p,signal);
  assert.deepEqual(result,{origin:uncovered,destination:uncovered});
  assert.equal(call.mock.callCount(),2);
});

test("denied/private doors and parking entrances cannot produce a junction", () => {
  for(const building of ["parking","house","yes"]) {
    const source:StreetExtract = { snapshot:catalog.rows[0].snapshot,sha:"",nodes:{
      1:{p:[0,0],t:{entrance:"main"}},2:{p:[0.0001,0],t:{}},3:{p:[0.0001,0.0001],t:{}},
      4:{p:[0.0001,-0.0001],t:{}},5:{p:[-0.0001,0],t:{}},6:{p:[-0.0001,-0.0001],t:{}},
    },ways:{
      10:{n:[1,5,6,1],t:{building,access:building==="yes"?"private":"yes"}},
      11:{n:[1,2],t:{highway:"footway"}},
      12:{n:[2,3],t:{highway:"footway",footway:"sidewalk"}},
      13:{n:[2,4],t:{highway:"footway",footway:"sidewalk"}},
    }};
    const index=buildIndex(source,[-1,-1,1,1]);
    assert.equal(index.walks.length,2);
    assert.equal(index.links.length+index.junctions!.length,0);
  }
});

const now = Date.parse("2026-12-20T00:00:00Z");
const raw = {osm3s:{timestamp_osm_base:new Date(now).toISOString()},elements:[
  {type:"node",id:1,lon:-122.331,lat:47.605},
  {type:"node",id:2,lon:-122.332,lat:47.606},
  {type:"way",id:10,nodes:[1,2],tags:{name:"Excluded",highway:"service"}},
]};
test("a timeout remark, stale extract, empty result or missing geometry is unknown", () => {
  for (const bad of [{...raw,remark:"partial"}, {...raw,elements:raw.elements.slice(1)}, {...raw,elements:[]},null]) {
    assert.equal(normalizeWalkArea(bad,cell.bounds,now),null);
  }
  assert.equal(normalizeWalkArea(raw,cell.bounds,now+91*86400000),null);
});

test("online lookup requires an explicit second action and sends only the missing coarse cell",async t=>{
  const fetcher=t.mock.method(globalThis,"fetch",async () => new Response(null,{status:503}));
  const result=await walkingPoints(pin,pin,signal,{origin:uncovered,destination:uncovered});
  assert.equal(fetcher.mock.callCount(),1);
  const args=fetcher.mock.calls[0].arguments as unknown as [string,RequestInit];
  assert.equal(args[0],"/api/map/walking-points");
  assert.deepEqual(JSON.parse(String(args[1].body)),{x,y});
  assert.equal(result.origin.covered,false);
});

test("server rejects raw pins, invalid grids and cross-site calls; caches only public geometry",async t=>{
  const previous = process.env.WALK_AREA_LOOKUP;
  t.after(() => {
    if (previous === undefined) delete process.env.WALK_AREA_LOOKUP;
    else process.env.WALK_AREA_LOOKUP = previous;
  });
  delete process.env.WALK_AREA_LOOKUP;
  const call=t.mock.method(globalThis,"fetch",async () => Response.json({
    ...raw,osm3s:{timestamp_osm_base:new Date(Date.now()-30000).toISOString()},
  }));
  const invoke = (body:object, site="same-origin") => POST(new Request("https://example.org/api/map/walking-points",{
    method:"POST",headers:{"content-type":"application/json","sec-fetch-site":site},body:JSON.stringify(body),
  }));
  assert.equal((await invoke({x,y})).status,404);
  process.env.WALK_AREA_LOOKUP = "approved";
  assert.equal((await invoke(pin)).status,400);
  assert.equal((await invoke({x:1,y:1})).status,400);
  assert.equal((await invoke({x,y},"cross-site")).status,400);
  assert.equal(call.mock.callCount(),0);
  const r=await invoke({x,y});
  assert.equal(r.status,200);
  assert.match(r.headers.get("Cache-Control")!,/no-store/);
  assert.doesNotMatch(await r.text(),/Excluded/);
  assert.equal((await invoke({x,y})).status,200);
  assert.equal(call.mock.callCount(),1);
  assert.doesNotMatch(JSON.stringify(call.mock.calls[0].arguments),/47\.605423|122\.331531|authorization|forwarded/i);
});
