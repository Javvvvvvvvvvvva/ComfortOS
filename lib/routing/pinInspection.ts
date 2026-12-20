import { lineString, nearestPointOnLine } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import type { PlaceResult } from "@/lib/geocoding/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { coordinateDistanceMeters } from "@/lib/weather/location";
import sources from "@/config/data-regions/local-sidewalks.json";
import guides from "@/config/data-regions/visitor-guides.json";
import files from "@/config/data-regions/inspection.json";
import type { PinReferences } from "./pinReferences";

type XY=[number,number];
type Area={
  x:number; y:number; source:string; waterRadius:number;
  lines:{kind:"survey"|"stairs"|"fragment";line:XY[]}[];
  surfaces:XY[][][];
};
export type InspectionFile={oldest:string; checked:string; areas:Area[]};
export type PinInspection={references?:PinReferences; water?:true};
const lifetime=90*86400000;
const coord=([longitude,latitude]:number[])=>({longitude,latitude});
const normal=(s:string)=>s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g,"");

// A guide is a link, never a coordinate provider. Never infer a venue
// from an unlabelled pin, a reverse-geocoded address or device location.
export function visitorGuide(place:PlaceResult|null,now=Date.now()) {
  const age=now-Date.parse(guides.checked);
  if (!place || !Number.isFinite(age) || age<0 || age>lifetime ||
      !isValidCoordinate(place.coordinate) || place.category==="map-selection" ||
      place.category==="current-location" || place.id.startsWith("selected:")) return;
  const name=normal(place.name);
  const candidates=guides.guides.filter(g=>[g.name,...g.aliases??[]].some(s=>normal(s)===name) &&
    coordinateDistanceMeters(g,place.coordinate)<=270);
  if(candidates.length!==1)return;
  const g=candidates[0];
  return {url:g.url,label:g.label??"Visitor info"};
}

export function inspectionNearby(pin:Coordinate) {
  return isValidCoordinate(pin) && files.centers.some(p=>coordinateDistanceMeters(coord(p),pin)<=40);
}

// Last resort only. No option, connector, gap estimate or routing input.
export function inspectPin(pin:Coordinate,data:InspectionFile,now=Date.now()):PinInspection {
  const age=now-Date.parse(data.oldest);
  if(!isValidCoordinate(pin)||!Number.isFinite(age)||age<0||age>lifetime||
      data.checked!==files.checked || now<Date.parse(data.checked) ||
      Date.parse(data.oldest)>Date.parse(data.checked))return {};
  const candidates=data.areas.filter(a=>coordinateDistanceMeters(coord([a.x,a.y]),pin)<=40);
  if(candidates.length!==1)return {};
  const a=candidates[0];
  if(a.waterRadius>0)return coordinateDistanceMeters(coord([a.x,a.y]),pin)<=a.waterRadius ? {water:true} : {};
  if(a.source!=="osm" && a.source!=="6486281" && !Object.hasOwn(sources,a.source))return {};
  const p:XY=[pin.longitude,pin.latitude];
  const project=(line:XY[])=>nearestPointOnLine(lineString(line),p,{units:"meters"});
  const lines=a.lines.filter(v=>project(v.line).properties.pointDistance<=120)
    .map(({line,kind})=>({line,kind,isolated:true}));
  const surfaces=a.surfaces.filter(s=>project(s[0]).properties.pointDistance<=120);
  const hits=[...lines.map(v=>project(v.line)),...surfaces.map(s=>project(s[0]))]
    .sort((u,v)=>u.properties.pointDistance-v.properties.pointDistance);
  if(!hits.length)return {};
  const focus=hits.slice(0,5).map(h=>h.geometry.coordinates as XY);
  return {references:{center:pin,lines,surfaces,focus,kinds:[...new Set(lines.map(l=>l.kind))],
    wider:hits[0].properties.pointDistance>65,inventory:a.source,
    exclusions:[],expires:Date.parse(data.oldest)+lifetime}};
}
