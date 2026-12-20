import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bboxClip, lineString } from "@turf/turf";
import { regions } from "./access-regions.mjs";

type XY = [number,number];
type Feature = {
  attributes: Record<string, string|number|null>;
  geometry: { paths: XY[][] };
};
const sources = {
  census:"https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/8",
  nps:"https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Trails_Geographic/FeatureServer/0",
};
const pins = new Map<string, {longitude:number;latitude:number}>();
for (const {routes} of regions()) for (const route of routes) {
  for (const key of ["origin","destination"]) pins.set(route.id+":"+key,route[key]);
}
const lines:{source:keyof typeof sources;id:number;line:XY[]}[]=[];
const checked:string[]=[];
const ids=new Set<string>();
const seen=new Set<string>();
for(const source of ["census","nps"] as const) {
  const dir=process.argv[source==="census"?2:3];
  const included=new Set<string>();
  for(const name of readdirSync(dir).sort()) {
    if(!(source==="census"?/^walk\d+\.json$/:/^Trails\d+\.json$/).test(name)) continue;
    const file=JSON.parse(readFileSync(join(dir,name),"utf8"));
    if(file.source!==sources[source] || !Number.isFinite(Date.parse(file.checked))) throw Error(name);
    checked.push(file.checked);
    for(const key of file.keys) {
      const pin=pins.get(key);
      if(!pin||included.has(key)) throw Error("Invalid reference window");
      included.add(key);
      if(source==="census") ids.add(key);
      else if(!ids.has(key)) throw Error("Mismatched window");
      // Clip context to the reviewed inner window. Never join across parts.
      const {longitude:x,latitude:y}=pin;
      const dy=90/111320,dx=dy/Math.cos(y*Math.PI/180);
      for(const {attributes:a,geometry} of file.features as Feature[]) {
        if(source==="census" ? a.MTFCC!=="S1710" :
           a.TRLSTATUS!=="Existing" || a.TRLFEATTYPE!=="Park Trail" || a.TRLTYPE!=="Standard Terra Trail" ||
           a.OPENTOPUBLIC==="No" || a.ISEXTANT==="No" || a.SEASONAL==="Yes" || a.ACCESSNOTES) continue;
        if(!Number.isSafeInteger(a.OBJECTID)) throw Error("Missing source ID");
        for(const path of geometry.paths) {
          if(path.some(([lon,lat])=>!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>90)) throw Error(name);
          const shape=bboxClip(lineString(path),[x-dx,y-dy,x+dx,y+dy]).geometry;
          if(shape.type!=="LineString" && shape.type!=="MultiLineString") throw Error(name);
          for(const part of shape.type==="LineString"?[shape.coordinates]:shape.coordinates) {
            if(part.length<2) continue;
            const line=part.map(([lon,lat]):XY=>[+lon.toFixed(7),+lat.toFixed(7)]);
            const entry={source,id:Number(a.OBJECTID),line};
            const identity=JSON.stringify(entry);
            if(!seen.has(identity)) lines.push(entry);
            seen.add(identity);
          }
        }
      }
    }
  }
  if(included.size!==223) throw Error("Review coverage before replacing reference data");
}
if(!lines.length) throw Error("Empty reference set");
const data={sources,checked:checked.sort()[0],lines};
writeFileSync("config/data-regions/walk-references.json",JSON.stringify(data)+"\n");
console.log({windows:ids.size,parts:lines.length,bytes:JSON.stringify(data).length});
