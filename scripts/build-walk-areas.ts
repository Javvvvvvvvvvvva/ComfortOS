import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { regions } from "./access-regions.mjs";
import { buildIndex, type StreetExtract } from "../lib/routing/indexPedestrianWays";
import { accessPoint, inBounds, type AccessIndex } from "../lib/routing/pedestrianAccess";
import type { Coordinate } from "../lib/geo/types";

const output = "public/walk-areas";
const attr = "© OpenStreetMap contributors, ODbL 1.0";
const rows = [];
const bundles = [];
const report = [];
for (const { code, areas, routes } of regions()) {
  const filename = join(process.argv[2], code + ".json.gz");
  const feature = JSON.parse(gunzipSync(readFileSync(filename)).toString()) as StreetExtract & {
    areas: typeof areas; code: string; source: string;
  };
  if (JSON.stringify(areas) !== JSON.stringify(feature.areas) || code !== feature.code ||
    !/^[a-f0-9]{64}$/.test(feature.sha) || !Number.isFinite(Date.parse(feature.snapshot)) ||
    feature.source !== "https://ovp.dresel.systems/api-na/interpreter") throw Error(code);
  const boxes = areas.map((area: {bounds: number[]}) => area.bounds) as AccessIndex["bounds"][];
  const index = buildIndex(feature, boxes[0]);
  const assess = (pin: Coordinate) => {
    const bounds = boxes.find(box => inBounds(pin, box));
    return bounds ? accessPoint(pin, { ...index, bounds }, Date.parse(index.snapshot)) : null;
  };
  const usable = (index.links.concat(index.junctions ?? [])).filter(path => {
    const [longitude, latitude] = path.line[0];
    const point = assess({ longitude, latitude });
    return point?.kind === "junction" || point?.kind === "entrance";
  });
  const examples = routes.map((r: { id:string; origin:Coordinate; destination:Coordinate }) => {
    const start = assess(r.origin), end = assess(r.destination);
    return { id:r.id, start:start?.kind ?? null, end:end?.kind ?? null };
  });
  const body = JSON.stringify({ ...index, attribution:attr, boxes, code, source:feature.source,
    inputSha256:feature.sha, license:"https://opendatacommons.org/licenses/odbl/1-0/" });
  const packed = gzipSync(body, { level: 9 });
  if (packed.length > 1500000 || body.length > 8000000 || index.walks.length === 0) throw Error(code+" size or sidewalk check");
  const hash = createHash("sha256").update(packed).digest("hex");
  const file = code + "-" + hash.slice(0,12) + ".bin";
  const stats = {
    code, snapshot:index.snapshot, sidewalks:index.walks.length,
    taggedMain:Object.values(feature.nodes).filter(n => n.t.entrance === "main").length,
    publicLinks:index.links.length, junctions:index.junctions?.length ?? 0,
    usableDoorProbes:usable.length,
    options:examples.flatMap((x: {start:string|null;end:string|null}) => [x.start,x.end]).filter(Boolean).length,
  };
  console.log(code,stats.sidewalks,stats.publicLinks,stats.junctions,stats.usableDoorProbes,stats.options);
  rows.push({ ...stats, boxes, file, hash });
  report.push({ ...stats, examples });
  bundles.push({ file, packed });
}
if (rows.length !== 51 || new Set(rows.map(r=>r.code)).size !== 51) throw Error("Incomplete national sample");
mkdirSync(output,{recursive:true});
for (const {file,packed} of bundles) writeFileSync(join(output,file),packed);
writeFileSync(join(output,"catalog.json"), JSON.stringify({ attribution:attr, format:"gzip JSON", rows })+"\n");
writeFileSync("config/data-regions/walk-downloads.json",JSON.stringify(
  rows.map(({code,file,snapshot})=>({code,file,snapshot})),null,2)+"\n");
writeFileSync(join(process.argv[2],"review.json"), JSON.stringify(report,null,2)+"\n");
