import { along, booleanPointInPolygon, length, lineString, nearestPointOnLine, polygon } from "@turf/turf";
import type { Coordinate } from "@/lib/geo/types";
import { accessPoint, inBounds, type AccessIndex, type AccessPoint } from "./pedestrianAccess";
import type sources from "@/config/data-regions/local-sidewalks.json";

type Line = [number,number][];
export type Survey = {
  key: keyof typeof sources;
  snapshot: string;
  bounds: AccessIndex["bounds"];
  lines: AccessIndex["walks"];
  surfaces: { id: number; rings: Line[] }[];
  excluded: Line[];
};
export type LocalEvidence = {
  source: Survey["key"];
  relation: "area" | "near" | "target" | "unlinked";
  meters: number;
};
export type Supplemental = { evidence?: LocalEvidence; option?: AccessPoint };
export type Support = { code:string; snapshot:string; lines:AccessIndex["walks"] };

// A crossing or a single coincident vertex is not longitudinal support.
function supported(target: Coordinate, candidates:Survey["lines"], paths:Support["lines"]) {
  const units = {units:"meters" as const};
  const q = [target.longitude,target.latitude];
  const line = candidates.find(c=>nearestPointOnLine(lineString(c.line),q,units).properties.pointDistance < .05);
  if (!line) return false;
  const walk = lineString(line.line);
  const pos = nearestPointOnLine(walk,q,units).properties.lineDistance;
  if (pos < 4 || length(walk,units)-pos < 4) return false;
  const samples = [-4,0,4].map(offset=>along(walk,pos+offset,units));
  const matches = paths.filter(path=>{
    const trace = lineString(path.line);
    return samples.every(p=>nearestPointOnLine(trace,p,units).properties.pointDistance <= 3);
  });
  return matches.length === 1;
}

// A surface outline is not a footpath. Esri rings can include holes and
// disjoint parts: parity over rings, then reject overlaps and exact edges.
export function localSidewalk(pin: Coordinate, index: AccessIndex, surveys: Survey[],
  now = Date.now(), support?:Support): Supplemental {
  const hits = surveys.filter(s=>inBounds(pin,s.bounds));
  if (hits.length !== 1 || !inBounds(pin,index.bounds)) return {};
  const s = hits[0];
  for (const date of [index.snapshot,s.snapshot]) {
    const age = now - Date.parse(date);
    if (!Number.isFinite(age) || age < 0 || age > 90 * 86400000) return {};
  }
  const p = [pin.longitude,pin.latitude];
  const distance = (line:Line) =>
    nearestPointOnLine(lineString(line),p,{units:"meters"}).properties.pointDistance;
  const source = s.key;
  const excluded = Math.min(Infinity,...s.excluded.map(distance));
  if (s.surfaces.length) {
    const areas = s.surfaces.map(({rings})=>({
      inside:rings.filter(r=>booleanPointInPolygon(p,polygon([r]),{ignoreBoundary:true})).length % 2 === 1,
      edge:Math.min(...rings.map(distance)),
    }));
    const inside = areas.filter(a=>a.inside).length;
    const edge = Math.min(...areas.map(a=>a.edge));
    if (inside > 1 || edge < 0.05 || excluded <= edge || !(edge < 3 || inside)) return {};
    return { evidence:{source, relation:inside ? "area" : "near", meters:inside ? 0 : edge} };
  }
  const nearest = Math.min(Infinity,...s.lines.map(l=>distance(l.line)));
  if (!Number.isFinite(nearest) || excluded <= nearest + 4) return {};
  if (nearest < 3) return {evidence:{source,relation:"near",meters:nearest}};
  // Keep OSM alternatives and all obstructions in the comparison. Local IDs
  // are negative and never participate in the OSM door/junction topology.
  const option = accessPoint(pin,{...index,walks:[...index.walks,...s.lines]},now);
  if (option?.kind !== "sidewalk" || option.sidewalk >= 0) return {};
  if (!support || support.snapshot !== index.snapshot ||
      !supported(option.target,s.lines.filter(l=>l.id===option.sidewalk),support.lines)) {
    return { evidence:{source,relation:"unlinked",meters:option.meters} };
  }
  return { option, evidence:{source,relation:"target",meters:option.meters} };
}
