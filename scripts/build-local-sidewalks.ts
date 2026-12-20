// Offline input: complete WGS84 envelope responses checked against returnIdsOnly.
// Never read a route response, device location, address or a search history here.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { unrestricted, type StreetExtract } from "../lib/routing/indexPedestrianWays";
import sources from "../config/data-regions/local-sidewalks.json";
import { regions } from "./access-regions.mjs";
import type { Survey } from "../lib/routing/localSidewalks";
import type { Coordinate } from "../lib/geo/types";

type Fields = Record<string, string | number | null>;
type XY = [number, number];
type Sample = {
  key: keyof typeof sources; source: string; checked: string;
  point: { x: number; y: number; code: string };
  features: { attributes: Fields; geometry: { paths?: XY[][]; rings?: XY[][] } }[];
};

function eligible(key: Sample["key"], a: Fields) {
  switch (key) {
    case "bca58db": return true; // Dedicated sidewalk line layer
    case "0f1ede1": return a.NETWORK_TYPE === "Sidewalk";
    case "507f49b": return a.COMPTYPE === 97 && a.UNITTYPE === "SDW" &&
      a.CURRENT_STATUS === "INSVC" && a.SW_CATEGORY === "BLOCK" &&
      ["EXCELLENT","GOOD","FAIR"].includes(String(a.CONDITION));
    case "254ce72":
    case "8e0eb3b": return /^(mono curb and walk|boulevard walk)$/i.test(String(a.SIDEWALK_TYPE)) &&
      ["Good","Fair"].includes(String(a.CONDITION)) && a.SURFACE_TYPE === "Concrete";
    case "d0aaec3": return a.Status === "Active" && ["Boulevard","Back of Curb"].includes(String(a.SIDEWALKTYPE));
    case "2347fa1": return a.FEATURECODE === 1480 && a.DESCRIPTION === "Sidewalk";
    case "1aebd63":
    case "6aa3bdc": return true; // Dedicated polygon inventories, never routing targets
    default: return false;
  }
}
const dir = process.argv[2];
const surveys: Survey[] = [];
const catalog = regions();
const rounded = ([x,y]: XY): XY => {
  if (!(x >= -180 && x <= 180 && y >= -90 && y <= 90)) throw Error("Invalid vertex");
  return [+x.toFixed(7), +y.toFixed(7)];
};
for (const file of readdirSync(dir).sort()) {
  if (!file.includes("_") || !file.endsWith(".json") || !Object.hasOwn(sources,file.split("_")[0])) continue;
  const { key, source, checked, point: { code, x, y }, features }: Sample = JSON.parse(readFileSync(join(dir,file),"utf8"));
  const config = sources[key];
  const pins = catalog.find((r:{code:string}) => r.code === code)?.routes.flatMap((r:{origin:Coordinate;destination:Coordinate}) => [r.origin,r.destination]);
  if (file.split("_")[0] !== key || config.code !== code || source !== config.layer ||
      !pins?.some((p:Coordinate) => p.longitude === x && p.latitude === y) ||
      !Number.isFinite(Date.parse(checked))) throw Error(file);
  if (!features.length) continue;
  const dy = 45 / 110000, dx = dy / Math.cos(y * Math.PI / 180);
  const survey: Survey = { key, snapshot:new Date(checked).toISOString(),
    bounds:[x-dx,y-dy,x+dx,y+dy], lines:[], surfaces:[], excluded:[] };
  const seen = new Set<number>();
  for (const {attributes:a,geometry:g} of features) {
    const id = Number(a.OBJECTID ?? a.objectid);
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) throw Error(file);
    seen.add(id);
    const surface = ["1aebd63","6aa3bdc","2347fa1"].includes(key);
    const paths = surface ? g.rings : g.paths;
    if (!paths?.length) throw Error(file);
    const lines = paths.map(path => {
      const line = path.map(rounded);
      if (line.length < (surface ? 4 : 2) ||
        (surface && String(line[0]) !== String(line.at(-1)))) throw Error(file);
      return line;
    });
    // Never let a rejected ramp, median, stair or parking feature expose a farther target.
    if (!eligible(key,a)) survey.excluded.push(...lines);
    else if (surface) survey.surfaces.push({ id, rings:lines });
    else for (const line of lines) survey.lines.push({id:-id,line});
  }
  if (survey.lines.length || survey.surfaces.length) surveys.push(survey);
}
if (new Set(surveys.map(s=>s.key)).size !== Object.keys(sources).length) throw Error("Missing sources");
// Keep the ODbL support layer independently downloadable. It can veto a
// sidewalk suggestion, never supply a sidewalk or a door on its own.
const catalogRows = JSON.parse(readFileSync("public/walk-areas/catalog.json","utf8")).rows;
const support = [];
for (const code of new Set(surveys.filter(s=>s.lines.length).map(s=>sources[s.key].code))) {
  const {file,hash} = catalogRows.find((r:{code:string})=>r.code===code);
  const bytes = readFileSync("public/walk-areas/"+file);
  const extract:StreetExtract = JSON.parse(gunzipSync(readFileSync(join(process.argv[3],code+".json.gz"))).toString());
  const regional = JSON.parse(gunzipSync(bytes).toString());
  if (createHash("sha256").update(bytes).digest("hex") !== hash ||
      extract.sha !== regional.inputSha256 || extract.snapshot !== regional.snapshot) throw Error(code);
  const lines = Object.entries(extract.ways).filter(([,w])=>w.t.highway==="footway" &&
    !w.t.footway && !w.t.area && !w.t.crossing && unrestricted(w.t) && w.n.length>=2 &&
    w.n.every(n=>unrestricted(extract.nodes[n].t) && !extract.nodes[n].t.crossing))
    .map(([id,w])=>({id:Number(id),line:w.n.map(n=>extract.nodes[n].p)}));
  support.push({ code,snapshot:extract.snapshot,lines });
}
const osm = gzipSync(JSON.stringify({credit:"© OpenStreetMap contributors · ODbL 1.0",support}),{level:9});
if (osm.length > 400000) throw Error("Footway budget exceeded");
const osmHash = createHash("sha256").update(osm).digest("hex");
const osmFile = "support-"+osmHash.slice(0,12)+".bin";
writeFileSync("public/walk-areas/"+osmFile,osm);
const raw = JSON.stringify(surveys);
const packed = gzipSync(raw,{level:9});
if (packed.length > 600000 || raw.length > 2400000) throw Error("Size budget exceeded");
const hash = createHash("sha256").update(packed).digest("hex");
const file = "local-" + hash.slice(0,12) + ".bin";
writeFileSync("public/walk-areas/"+file,packed);
writeFileSync("config/data-regions/local-download.json", JSON.stringify({
  file, hash, bytes:packed.length, length:raw.length,
  support:{file:osmFile, hash:osmHash, bytes:osm.length},
  areas:surveys.map(s=>({key:s.key,bounds:s.bounds,snapshot:s.snapshot,code:sources[s.key].code,lines:!!s.lines.length}))
},null,2)+"\n");
console.log({file,queries:surveys.length,bytes:packed.length,unpacked:raw.length});
