import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { mapLanding, MAP_HOME, EXHIBITION_ORIGIN } from "@/lib/map/mapOrigin";
import { adjustmentGap } from "@/lib/map/routeDisplay";
import { walkingPoints } from "@/lib/routing/walkAreas";
import { walkApproach, indexApproaches } from "@/lib/routing/walkApproaches";
import { inBounds, routeTargets, type AccessIndex } from "@/lib/routing/pedestrianAccess";
import { buildIndex, type StreetExtract } from "@/lib/routing/indexPedestrianWays";
import type { Footpaths } from "@/lib/routing/indexFootpaths";
import { NwsWeatherProvider } from "@/lib/weather/providers/nwsWeatherProvider";
import { WeatherService } from "@/lib/weather/service";
import catalog from "../public/walk-areas/catalog.json";
import paths from "../config/data-regions/footpaths.json";
import wa from "../fixtures/routes/washington-stage-10-5-routes.json";

test("only the exhibition root has a fixed map destination, never a query or fragment",()=>{
  assert.equal(mapLanding(new URL(EXHIBITION_ORIGIN+"/?next=https://invalid.example/#trip")),MAP_HOME);
  for(const url of [MAP_HOME,EXHIBITION_ORIGIN+"/privacy",EXHIBITION_ORIGIN+"/api/weather",
    EXHIBITION_ORIGIN+".example/", "http://localhost:3000/"]) assert.equal(mapLanding(new URL(url)),null);
});

const now=Date.parse("2026-12-20T16:00:00Z");
const read=(file:string)=>JSON.parse(gunzipSync(readFileSync("public/walk-areas/"+file)).toString());
test("real plaza line is strictly interior, opt-in only, never a door, orphan or blocked projection",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>new Response(readFileSync("public"+url)));
  const {origin,destination}=wa[1];
  const points=await walkingPoints(origin,destination,new AbortController().signal);
  const option=points.destination.option;
  assert.ok(option?.kind==="plaza path" && option.path===40029109 && option.area===1307355816);
  assert.equal(option.door,undefined);
  assert.ok(option.meters>17 && option.meters<18);
  assert.equal(routeTargets(origin,destination,{},null).end,destination);
  assert.equal(routeTargets(origin,destination,{destination:option},null).end,option.target);
  const row=catalog.rows.find(r=>r.code==="WA")!;
  const index:AccessIndex=read(row.file);
  index.bounds=row.boxes.find(b=>inBounds(destination,b as AccessIndex["bounds"])) as AccessIndex["bounds"];
  const network:Footpaths=read(paths.find(r=>r.code==="WA")!.file);
  const match=()=>walkApproach(destination,index,network,now);
  assert.deepEqual(match(),option);
  assert.equal(walkApproach(destination,index,network,now+91*86400000),null);
  const original=network.areas;
  network.areas=[];
  assert.equal(match(),null);
  network.areas=original;
  const legs=network.approaches!.legs;
  legs.push({...legs.find(l=>l.way===option.path)!,way:-9});
  assert.equal(match(),null);
  legs.pop();
  index.obstacles.push({id:-1,line:[[-117.403,47.6675],[-117.402,47.6675]]});
  assert.equal(match(),null);
});

test("door-side evidence requires an actual shared node at both ends and rejects private, mixed and unlinked ways",()=>{
  const make=():StreetExtract=>({sha:"",snapshot:new Date(now).toISOString(),nodes:{
    1:{p:[0,0],t:{entrance:"main"}},2:{p:[0,-.001],t:{}},3:{p:[.001,-.001],t:{}},
    4:{p:[0,.0001],t:{}},5:{p:[.001,.0001],t:{}},6:{p:[0,0],t:{}},
  },ways:{
    10:{t:{building:"civic"},n:[1,2,3,1]},11:{t:{highway:"footway",footway:"sidewalk"},n:[1,4]},
    12:{t:{highway:"footway",footway:"sidewalk"},n:[4,5]},
  }});
  const inspect=(raw:StreetExtract)=>indexApproaches(raw,buildIndex(raw,[-1,-1,1,1]),[])?.ends.length??0;
  assert.equal(inspect(make()),1);
  for(const change of [
    (s:StreetExtract)=>{s.ways[11].n[0]=6;},(s:StreetExtract)=>{s.ways[10].t.access="private";},
    (s:StreetExtract)=>{s.nodes[4].t.barrier="gate";},(s:StreetExtract)=>{s.nodes[1].t.entrance="service";},
    (s:StreetExtract)=>{s.nodes[2].t.entrance="main";},(s:StreetExtract)=>{s.ways[12].t.highway="service";},
    (s:StreetExtract)=>{s.ways[11].t.level="1";},(s:StreetExtract)=>{s.nodes[4].t.highway="crossing";},
  ]) {const s=make();change(s);assert.equal(inspect(s),0);}
});

test("a small original pin gap cannot hide a missed door; real Denver sidewalk is not a public entrance",async t=>{
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url:string)=>new Response(readFileSync("public"+url)));
  const pin={latitude:39.73812,longitude:-104.9852821};
  const m=await walkingPoints(pin,wa[1].destination,new AbortController().signal);
  const side=m.origin.option;
  assert.ok(side?.kind==="sidewalk" && side.evidence==="door-side" && side.sidewalk===333530567);
  const point={point:pin,gapMeters:null};
  assert.equal(adjustmentGap(point)?.reference,undefined);
  assert.equal(adjustmentGap(point,side)?.reference,"selected point");
  assert.equal(adjustmentGap({...point,point:side.target},side),null);
});

test("NWS retries transient metadata failures once, not denied or throttled requests",async()=>{
  for (const status of [503,429,404,403,502]) {
    let calls=0;
    const provider=new NwsWeatherProvider({fetcher:async url=>{
      if (String(url).includes("/points/")) {
        if (++calls===1) return new Response(null,{status,headers:status===502?{"retry-after":"60"}:{}});
        return Response.json({properties:{forecastHourly:"https://api.weather.gov/hour",observationStations:"https://api.weather.gov/list"}});
      }
      return Response.json({properties:{periods:[{startTime:new Date().toISOString(),temperature:5,temperatureUnit:"C"}]}});
    }});
    const forecast=provider.getHourlyForecast(wa[1].origin);
    if(status===503) assert.equal((await forecast).length,1);
    else await assert.rejects(forecast);
    assert.equal(calls,status===503?2:1);
  }
});

test("NWS timeout retry stays bounded; missing alerts cannot become a clear report",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"],now});
  let calls=0;
  const provider=new NwsWeatherProvider({fetcher:async (_,opts)=>{
    calls++;
    return new Promise((_,reject)=>opts?.signal?.addEventListener("abort",()=>reject(Error("timeout"))));
  }});
  const service = new WeatherService({
    async getCurrentWeather(){return {timestamp:new Date().toISOString(),temperatureC:5,source:"test"};},
    async getHourlyForecast(){return [];},getActiveAlerts:p=>provider.getActiveAlerts(p),
  });
  const task=service.getWeatherBundle(wa[1].origin);
  t.mock.timers.tick(1700);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  t.mock.timers.tick(1800);
  assert.equal((await task).quality?.alertsAvailable,false);
  assert.equal(Date.now()-now,3500);
});
