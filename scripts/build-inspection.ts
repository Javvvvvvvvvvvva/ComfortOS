// Regenerate only from reviewed public extracts, never search or Directions responses.
import { createHash } from "node:crypto";
import { readFileSync,writeFileSync,readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import { bboxClip,booleanClockwise,booleanPointInPolygon,featureCollection,intersect,
  lineString,nearestPointOnLine,polygon,bboxPolygon } from "@turf/turf";
import { unrestricted,type StreetExtract } from "../lib/routing/indexPedestrianWays";
import { inBounds } from "../lib/routing/pedestrianAccess";
import type { Survey } from "../lib/routing/localSidewalks";
import local from "../config/data-regions/local-download.json";
import catalog from "../public/walk-areas/catalog.json";
import { regions } from "./access-regions.mjs";

type XY=[number,number];
type Sample={id:string;code:string;x:number;y:number;rows:{meta:{class:string;sources:string}}[]};
type Water={keys:string[];url:string;checked:string;features:{attributes:{OBJECTID:number;MTFCC:string};geometry:{rings:XY[][]}}[]};
const [cache,rawDir,hydroDir,agencyDir]=process.argv.slice(2);
const json=(file:string)=>JSON.parse(readFileSync(file,"utf8"));
const {output:pins,url,checked}:{output:Sample[];url:string;checked:string}=json(cache);
if(url!=="https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/2026-12-16.0/transportation.pmtiles" ||
    pins.length!==29 || new Set(pins.map(p=>p.id)).size!==29) throw Error("Check transport sample");
const waterUrl="https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/1";
const stateUrl="https://geodata.hawaii.gov/arcgis/rest/services/Transportation/MapServer/27";
const waters:Water[]=readdirSync(hydroDir).filter(f=>/^\d+\.json$/.test(f)).map(f=>json(join(hydroDir,f)));
const surveys:Survey[]=JSON.parse(gunzipSync(readFileSync("public/walk-areas/"+local.file)).toString());
const samples=regions();
const units={units:"meters" as const};
const checkedDates=[checked];
const areas=[];
for(const {id,code,x,y,rows} of pins) {
  const region=samples.find((r:{code:string})=>r.code===code);
  const [pair,side]=id.split(":");
  const ref=region?.routes.find((r:{id:string})=>r.id===pair)?.[side];
  if(!ref||ref.longitude!==x||ref.latitude!==y)throw Error("Unknown sample: "+id);
  const point={longitude:x,latitude:y},p:XY=[x,y];
  const dist=(line:XY[])=>nearestPointOnLine(lineString(line),p,units).properties.pointDistance;
  const water=waters.filter(w=>w.keys.includes(id));
  if(water.length!==1||water[0].url!==waterUrl)throw Error("Water window: "+id);
  checkedDates.push(water[0].checked);
  let waterRadius=0;
  for(const f of water[0].features) {
    if(!["H2030","H3010"].includes(f.attributes.MTFCC))continue;
    const rings=f.geometry.rings;
    if(rings.filter(r=>booleanPointInPolygon(p,polygon([r]),{ignoreBoundary:true})).length%2===0)continue;
    // Conservative inner disk, not a claim about the shoreline or a crossing.
    const meters=Math.floor(Math.min(...rings.map(dist)))-2;
    waterRadius=Math.max(waterRadius,Math.min(40,meters));
  }
  const lines:{id:number;kind:string;line:XY[]}[]=[];
  const surfaces:XY[][][]=[];
  const box=(meters:number):[number,number,number,number]=>{
    const dy=meters/110000,dx=dy/Math.cos(y*Math.PI/180);
    return [x-dx,y-dy,x+dx,y+dy];
  };
  const addLine=(i:number,kind:string,line:XY[],limit:number)=>{
    if(line.length<2 || dist(line)>limit)return;
    const clip=bboxClip(lineString(line),box(limit)).geometry;
    const parts=clip.type==="LineString"?[clip.coordinates]:clip.type==="MultiLineString"?clip.coordinates:[];
    for(const part of parts)if(part.length>=2) lines.push({id:i,kind,line:part as XY[]});
  };
  let source="";
  const windows=surveys.filter(s=>inBounds(point,s.bounds));
  if (windows.length>1) throw Error("Ambiguous survey");
  const survey=windows[0];
  if(survey){
    source=survey.key;
    checkedDates.push(survey.snapshot);
    for(const row of survey.lines) addLine(Math.abs(row.id),"survey",row.line,100);
    for(const {rings} of survey.surfaces){
      if(!rings.some(r=>dist(r)<=100))continue;
      // Do not draw an inventory boundary as a sidewalk centerline.
      const outer=rings.filter(r=>booleanClockwise(r));
      if(outer.length!==1)throw Error("Review disjoint surface");
      const shape=polygon([outer[0],...rings.filter(r=>r!==outer[0])]);
      const g=intersect(featureCollection([shape,bboxPolygon(box(100))]))?.geometry;
      if(g) surfaces.push(...(g.type==="Polygon"?[g.coordinates]:g.coordinates) as XY[][][]);
    }
  } else if(code==="HI"){
    const src=json(join(agencyDir,"6486281_"+id.replace(":","_")+".json"));
    if(src.source!==stateUrl || src.point.x!==x || src.point.y!==y || src.kind!=="esriGeometryPolyline" ||
      src.features.map((f:{attributes:{objectid:number}})=>f.attributes.objectid).sort().join(",")!=="2176,2217")throw Error("State inventory");
    source="6486281";
    checkedDates.push(src.checked);
    for(const {attributes:a,geometry:g} of src.features) if(a.type==="Sidewalk" && a.material==="Concrete")
      for(const line of g.paths)addLine(a.objectid,"survey",line,100);
  } else if(!waterRadius){
    // Overture segment IDs locate existing OSM ways. Use the unrounded OSM
    // geometry once; tile duplicates and restricted or multi-level links are not evidence.
    const ids=new Set<number>();
    for(const {meta} of rows)if(["footway","path","steps"].includes(meta.class)){
      for(const item of JSON.parse(meta.sources))if(item.dataset==="OpenStreetMap" && /^w\d+@\d+$/.test(item.record_id))
        ids.add(Number(item.record_id.slice(1).split("@")[0]));
    }
    if(ids.size){
      const raw:StreetExtract=JSON.parse(gunzipSync(readFileSync(join(rawDir,code+".json.gz"))).toString());
      const row=catalog.rows.find(r=>r.code===code)!;
      const bytes=readFileSync("public/walk-areas/"+row.file);
      if(createHash("sha256").update(bytes).digest("hex")!==row.hash ||
        raw.sha!==JSON.parse(gunzipSync(bytes).toString()).inputSha256 || raw.snapshot!==row.snapshot)throw Error("Regional source");
      checkedDates.push(raw.snapshot);
      source="osm";
      for(const i of ids){
        const w=raw.ways[i];if(!w)continue;
        const {n,t}=w;
        if(!["footway","steps"].includes(t.highway) || t.footway || t.crossing || t.area || t.building ||
          t.vehicle || t.motor_vehicle || !unrestricted(t) || n.some(k=>{
            const v=raw.nodes[k].t;return !unrestricted(v)||v.crossing||v.entrance||v.highway||v.kerb||v.door;
          }))continue;
        addLine(i,t.highway==="steps"?"stairs":"fragment",n.map(k=>raw.nodes[k].p),120);
      }
    }
  }
  if(lines.length||surfaces.length||waterRadius)areas.push({x,y,source,lines,surfaces,waterRadius});
}
if(!checkedDates.every(v=>Number.isFinite(Date.parse(v))))throw Error("Invalid source date");
const output={oldest:new Date(Math.min(...checkedDates.map(d=>Date.parse(d)))).toISOString(),checked,waterUrl,stateUrl,areas};
const payload=JSON.stringify(output)+"\n";
if(payload.length>150000)throw Error("Review size");
const hash=createHash("sha256").update(payload).digest("hex");
const file="inspection-"+hash.slice(0,12)+".json";
writeFileSync("public/walk-areas/"+file,payload);
writeFileSync("config/data-regions/inspection.json",JSON.stringify({
  file,hash,checked,waterUrl,stateUrl,centers:areas.map(({x,y})=>[x,y])
},null,2)+"\n");
console.log(payload.length,areas.map(r=>[r.source,r.lines.length,r.surfaces.length,r.waterRadius]));
