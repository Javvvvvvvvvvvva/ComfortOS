import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { regions } from "./access-regions.mjs";
import { walkingPoints } from "../lib/routing/walkAreas";
import type { Coordinate } from "../lib/geo/types";
import downloads from "../config/data-regions/walk-downloads.json";
import local from "../config/data-regions/local-download.json";
import paths from "../config/data-regions/footpaths.json";
import inspection from "../config/data-regions/inspection.json";

const root = resolve(process.argv[2] ?? "public");
const catalog = JSON.parse(readFileSync(resolve(root,"walk-areas/catalog.json"),"utf8"));
const native = globalThis.fetch;
const files = new Set(["/walk-areas/catalog.json","/walk-access-20261219.json",...downloads.map(r=>"/walk-areas/"+r.file)]);
const rows = ["code,reference,sidewalk_ways_in_state_sample,door_path_junctions_in_state_sample,origin,destination"];
files.add("/walk-areas/"+local.file);
files.add("/walk-areas/"+inspection.file);
files.add("/walk-areas/"+local.support.file);
for (const file of paths) files.add("/walk-areas/"+file.file);
let options = 0, evidenceOnly = 0;
const states = new Set();
const references=["code,reference,end,kinds,parts"];
try {
  globalThis.fetch = async url => {
    if (typeof url !== "string" || !files.has(url)) throw Error("Unexpected online request");
    return new Response(readFileSync(root + url));
  };
  for (const {code,routes} of regions()) {
    const row = catalog.rows.find((r: {code:string})=>r.code===code);
    if (!row) throw Error("Missing area: "+code);
    for (const r of routes as {origin:Coordinate;destination:Coordinate;id:string}[]) {
      const result = await walkingPoints(r.origin,r.destination,new AbortController().signal);
      if (!result.origin.covered || !result.destination.covered) throw Error("Missing or expired data: "+r.id);
      const pair = [result.origin.option?.kind ?? "UNKNOWN",result.destination.option?.kind ?? "UNKNOWN"];
      if (pair.some(k=>k!=="UNKNOWN")) states.add(code);
      options += pair.filter(k=>k!=="UNKNOWN").length;
      for (const [end,m] of Object.entries(result)) if (m.evidence) {
        if (!m.option) evidenceOnly++;
        console.log([r.id,end,m.evidence.source,m.evidence.relation,m.evidence.meters.toFixed(2)].join(","));
      } else if (m.option?.kind === "plaza path") {
        console.log([r.id,end,"OSM","plaza-path",m.option.meters.toFixed(2)].join(","));
      } else if((m.option?.kind==="sidewalk" || m.option?.kind==="footpath") && m.option.evidence) {
        console.log([r.id,end,"OSM",m.option.evidence,m.option.meters.toFixed(2)].join(","));
      } else if(m.context || m.option?.kind==="footpath") {
        if(m.context) evidenceOnly++;
        console.log([r.id,end,"OSM",m.context??"target",m.option?.meters.toFixed(2)??""].join(","));
      }
      for(const [end,m] of Object.entries(result)) if(m.water) {
        if(m.option || m.references || m.evidence)throw Error("Water is not a path");
        console.log([r.id,end,"Census","water-review"].join(","));
      } else if(m.references) {
        if(m.option || m.evidence || (m.context && !m.references.doors?.length)) throw Error("Reference promoted to a choice");
        if (m.references.doors?.length) console.log([r.id,end,"OSM","mapped-doors",
          m.references.doors.length,m.references.doors.filter(d=>d.trace).length].join(","));
        if (m.references.wider) console.log([r.id,end,m.references.inventory??"OSM","wider",m.references.kinds.join("|")].join(","));
        if (m.context) continue;
        const kinds=[...m.references.kinds,...(m.references.doors ? ["door"] : [])];
        const fills=m.references.surfaces?.length??0;
        if(fills)kinds.push("surface");
        references.push([code,r.id,end,kinds.join("|"),m.references.lines.length+fills].join(","));
      }
      rows.push([code,r.id,row.sidewalks,row.junctions,...pair].join(","));
    }
  }
} finally {
  globalThis.fetch = native;
}
if (rows.length !== 154) throw Error("Unexpected reference count");
console.log({jurisdictions:catalog.rows.length,pairs:rows.length-1,points:(rows.length-1)*2,
  options,unknown:(rows.length-1)*2-options,evidenceOnly,statesWithOptions:states.size});
if (process.argv[3]) writeFileSync(process.argv[3],rows.join("\n")+"\n");
if (process.argv[4]) writeFileSync(process.argv[4],references.join("\n")+"\n");
