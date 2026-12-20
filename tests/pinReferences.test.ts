import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AccessIndex } from "@/lib/routing/pedestrianAccess";
import { routeTargets } from "@/lib/routing/pedestrianAccess";
import { pinLineGap, pinReferences } from "@/lib/routing/pinReferences";
import { walkingPoints } from "@/lib/routing/walkAreas";
import type { Footpaths } from "@/lib/routing/indexFootpaths";
import wa from "../fixtures/routes/washington-stage-10-5-routes.json";
import mn from "../fixtures/routes/minnesota-stage-10-5-routes.json";
import mi from "../fixtures/routes/michigan-stage-10-5-routes.json";
import me from "../fixtures/routes/maine-stage-10-5-routes.json";

const snapshot="2026-12-20T16:45:00Z", now=Date.parse(snapshot);
const pin={latitude:0,longitude:0};
const xy=(x:number,y:number):[number,number]=>[x/111195,y/111195];
const index:AccessIndex={bounds:[-1,-1,1,1],snapshot,walks:[{id:1,line:[xy(7,-130),xy(7,130)]}],
  links:[],footprints:[],obstacles:[]};
const network:Footpaths={snapshot,code:"XX",inputSha256:"",blocked:[],doors:[],areas:[],segments:[]};
test("wider map is inspection only, without extending coverage or overriding nearby lines",()=>{
  const far={id:8,line:[xy(96,-20),xy(96,20)]};
  const base={...index,walks:[far]};
  const refs=pinReferences(pin,base,network,now)!;
  assert.equal(refs.wider,true);
  assert.equal(pinLineGap(refs,pin,now),null);
  assert.equal(pinReferences(pin,base,undefined,now),null);
  assert.equal(pinReferences(pin,base,{...network,snapshot:"wrong"},now),null);
  assert.equal(pinReferences(pin,{...index,walks:[{id:9,line:[xy(121,0),xy(121,80)]}]},network,now),null);
  const both=pinReferences(pin,{...index,walks:[...index.walks,far]},network,now)!;
  assert.equal(both.lines.length,1);
  assert.equal(both.wider,undefined);
  const shared=pinReferences(pin,base,{...network,otherPaths:[[xy(8,1),xy(8,10)]]},now)!;
  assert.deepEqual(shared.kinds,["path"]);
  assert.equal(pinLineGap(shared,pin,now),null);
});
test("inspection clips disjoint parts without inventing an edge or a selectable target",()=>{
  const ref=pinReferences(pin,{...index,walks:[{id:1,line:[
    xy(7,-130),xy(7,130),xy(-8,130),xy(-8,-130)]}]},network,now)!;
  assert.equal(ref.lines.length,2);
  assert.ok(ref.lines.every(v=>v.line.every(p=>Math.abs(p[1]*111195)<66)));
  assert.deepEqual(pinLineGap(ref,pin,now),{ambiguous:true});
  assert.equal("option" in ref,false);
  assert.equal(pinReferences(pin,index,network,now-1),null);
  assert.equal(pinReferences(pin,index,network,now+91*86400000),null);
  assert.equal(pinReferences({...pin,latitude:22},index,network,now),null);
});
test("distance is never an access claim, even beside a path, wall or distant endpoint",()=>{
  const ref=pinReferences(pin,index,network,now)!;
  const gap=pinLineGap(ref,pin,now);
  assert.ok(gap && !gap.ambiguous && gap.kind==="sidewalk" && Math.abs(gap.meters-7)<.01);
  assert.equal(pinLineGap(ref,{...pin,latitude:.001},now),null);
  assert.equal(pinLineGap(ref,pin,now+91*86400000),null);
  assert.equal(pinLineGap({...ref,exclusions:[[xy(4,-10),xy(4,10)]]},pin,now),null);
  for(const kind of ["census","nps"] as const) {
    assert.equal(pinLineGap({...ref,lines:[{...ref.lines[0],kind}]},pin,now),null);
  }
  const conflict=pinReferences(pin,index,{...network,segments:[[2,xy(7,-10),xy(7,10),0,20]]},now)!;
  assert.deepEqual(pinLineGap(conflict,pin,now),{ambiguous:true});
});
test("missing, stale, disconnected and blocked paths never become route suggestions",()=>{
  const paths:Footpaths={...network,segments:[[3,xy(4,-10),xy(4,10),-1,-1]]};
  const bare={...index,walks:[]};
  assert.equal(pinReferences(pin,bare,undefined,now),null);
  assert.equal(pinReferences(pin,bare,{...paths,snapshot:"invalid"},now),null);
  const refs=pinReferences(pin,bare,paths,now)!;
  assert.deepEqual(refs.kinds,["footpath"]);
  assert.equal(pinLineGap(refs,pin,now),null);
  const barrier={id:5,line:[xy(3,-10),xy(3,10)]};
  assert.equal(pinReferences(pin,{...bare,obstacles:[barrier]},network,now),null);
  const detached=pinReferences(pin,{...bare,obstacles:[barrier]},{...network,
    topology:{corners:[],entries:[],cautions:[],detached:[[5,false]]}},now)!;
  assert.equal(pinLineGap(detached,pin,now),null);
});
test("federal lines remain advisory and optional plaza selection leaves all original pins intact",async t=>{
  t.mock.method(Date,"now",()=>now);
  const requests:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    requests.push(url);return new Response(readFileSync("public"+url));
  });
  for(const [r,source,key] of [[wa[1],"census","origin"],[mn[1],"nps","destination"]] as const) {
    requests.length=0;
    const m=await walkingPoints(r.origin,r.destination,new AbortController().signal);
    assert.ok(m[key].references?.kinds.includes(source));
    assert.equal(m[key].references?.kinds.length,m[key].references?.focus.length);
    assert.ok(m[key].references?.focus.every(p=>p.length===2 && p.every(Number.isFinite)));
    if (r===wa[1]) {
      assert.equal(m.destination.option?.kind,"plaza path");
      assert.ok(!m.origin.option);
    } else {
      assert.ok(m.origin.references && m.destination.references);
      assert.ok(!m.origin.option && !m.destination.option);
    }
    const selected=routeTargets(r.origin,r.destination,{},null);
    assert.equal(selected.start,r.origin);assert.equal(selected.end,r.destination);
    assert.equal(requests.length,3);
    assert.ok(requests.every(u=>u.startsWith("/walk-areas/") && !u.includes("?")));
  }
  const good=await walkingPoints(mi[2].origin,mi[2].destination,new AbortController().signal);
  assert.equal(good.destination.option?.kind,"sidewalk");
  assert.equal(good.destination.references,undefined);
  const original=await walkingPoints(me[1].origin,me[1].destination,new AbortController().signal);
  assert.equal(original.destination.context,"corner");
  assert.equal(original.destination.option,undefined);
});
