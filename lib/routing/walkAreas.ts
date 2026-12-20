import type { Coordinate } from "@/lib/geo/types";
import { isValidCoordinate } from "@/lib/geo/validation";
import { ACCESS_PILOT } from "./accessPilot";
import local from "@/config/data-regions/local-download.json";
import footpaths from "@/config/data-regions/footpaths.json";
import inspection from "@/config/data-regions/inspection.json";
import { inspectPin, inspectionNearby, type InspectionFile, type PinInspection } from "./pinInspection";
import type { Footpaths } from "./indexFootpaths";
import { footpathMatch, type PathMatch } from "./footpathMatch";
import { recoverSidewalk } from "./sidewalkRecovery";
import { pinReferences, type PinReferences } from "./pinReferences";
import { walkApproach } from "./walkApproaches";
import { reviewArea, type GapReview } from "./gapReview";
import { localSidewalk, type Survey, type Supplemental, type Support } from "./localSidewalks";
import { accessPoint, inBounds, type AccessIndex } from "./pedestrianAccess";

type Area = { code: string; file: string; hash: string; snapshot: string; boxes: AccessIndex["bounds"][] };
type Match = Supplemental & PathMatch & PinInspection & { covered: boolean; review?: GapReview };
export type WalkingPoints = { origin: Match; destination: Match };
export const uncovered: Match = { covered: false };

// A fixed grid keeps pins, addresses and route geometry out of data requests.
export function walkCell(pin: Coordinate) {
  const x = Math.round(pin.longitude * 200), y = Math.round(pin.latitude * 200);
  return { x, y, center: { longitude:x/200, latitude:y/200 },
    bounds: [(x-.5)/200,(y-.5)/200,(x+.5)/200,(y+.5)/200] as AccessIndex["bounds"] };
}

export function liveArea(pin: Coordinate, signal: AbortSignal) {
  const { x, y } = walkCell(pin);
  return fetch("/api/map/walking-points", {
    method:"POST", body:JSON.stringify({x,y}), headers:{"content-type":"application/json"},
    credentials:"omit", cache:"no-store", signal,
  }).then(async response => {
    if (response.status !== 200) return null;
    const data: AccessIndex = await response.json();
    if (JSON.stringify(data.bounds) !== JSON.stringify(walkCell(pin).bounds)) return null;
    return data;
  });
}

async function readBundle(row: Pick<Area,"file"|"hash">, signal: AbortSignal) {
  if (row.file!==inspection.file && !/^(?:(?:paths-)?[A-Z]{2}|local|support)-[a-f0-9]{12}\.bin$/.test(row.file)) throw Error("Invalid bundle");
  const response = await fetch("/walk-areas/" + row.file, {signal, credentials:"omit"});
  if (!response.ok) throw Error("Unavailable");
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
  if (hex !== row.hash) throw Error("Mismatched data");
  if (row.file===inspection.file) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

async function readArea(row: Area, signal: AbortSignal): Promise<AccessIndex> {
  const index = await readBundle(row,signal);
  if (index.snapshot !== row.snapshot || index.code !== row.code ||
      JSON.stringify(index.boxes) !== JSON.stringify(row.boxes)) throw Error("Mismatched area");
  return index;
}

export async function walkingPoints(origin: Coordinate, destination: Coordinate, signal: AbortSignal,
  previous?: WalkingPoints): Promise<WalkingPoints> {
  const cache = new Map<string, Promise<AccessIndex | null>>();
  const once = (id: string, load: () => Promise<AccessIndex | null>) => {
    if (!cache.has(id)) cache.set(id, load());
    return cache.get(id)!;
  };
  let catalog: Promise<{rows: Area[]}> | undefined;
  let surveys: Promise<Survey[] | null> | undefined;
  let paths: Promise<{support:Support[]} | null> | undefined;
  const trails = new Map<string,Promise<Footpaths | null>>();
  let extra:Promise<InspectionFile|null>|undefined;
  const inspect=async(pin:Coordinate,index:AccessIndex,references:PinReferences|null):Promise<Match>=>{
    const review=reviewArea(pin,index);
    if(references)return {covered:true,references,review};
    if(!inspectionNearby(pin) || signal.aborted)return {covered:true};
    extra??=readBundle(inspection,signal).catch(()=>null);
    const data=await extra;
    const result=data && !signal.aborted ? inspectPin(pin,data) : {};
    return result.references ? {covered:true,...result,review} : {covered:true,...result};
  };
  const match = async (pin: Coordinate, existing?: Match): Promise<Match> => {
    if (existing?.covered) return existing;
    if (!isValidCoordinate(pin)) return uncovered;
    try {
      let data: AccessIndex | null;
      let region: Area | undefined;
      if (previous) {
        const { x,y } = walkCell(pin);
        data = await once(x + ":" + y, () => liveArea(pin, signal));
      } else if (inBounds(pin, ACCESS_PILOT.bounds)) {
        data = await once("pilot", async () => {
          const r = await fetch(ACCESS_PILOT.path, {signal, credentials:"omit"});
          const payload = r.ok ? await r.json() : null;
          return payload?.snapshot === ACCESS_PILOT.snapshot ? payload : null;
        });
      } else {
        catalog ??= fetch("/walk-areas/catalog.json", {signal, credentials:"omit"}).then(r=>r.json());
        const rows = (await catalog).rows.filter(r => r.boxes.some(b => inBounds(pin,b)));
        if (rows.length !== 1) return uncovered;
        const row = rows[0];
        region = row;
        const area = await once(row.file, () => readArea(row, signal));
        data = area && { ...area, bounds: row.boxes.find(b => inBounds(pin,b))! };
      }
      if (!data || !inBounds(pin, data.bounds)) return uncovered;
      const age = Date.now() - Date.parse(data.snapshot);
      if (!Number.isFinite(age) || age < 0 || age > 90 * 86400000) return uncovered;
      const option = accessPoint(pin,data);
      const original = { covered:true, ...(option ? {option} : {}) };
      if (option && (option.kind !== "sidewalk" || !region ||
          !data.footprints.some(b => b.line.some(([x,y]) => x === option.target.longitude && y === option.target.latitude)))) {
        return original;
      }
      const area = !previous && local.areas.find(a=>inBounds(pin,a.bounds as AccessIndex["bounds"]));
      if (option && area) return original;
      if (area) {
        try {
          surveys ??= readBundle(local,signal).catch(()=>null);
          if (area.lines) paths ??= readBundle(local.support,signal).catch(()=>null);
          const [inventory,ways] = await Promise.all([surveys,paths]);
          if (!inventory) return { covered:true };
          const support = ways?.support.find(r=>r.code===area.code);
          const survey=localSidewalk(pin,data,inventory,Date.now(),support);
          if(survey.option || survey.evidence) return {covered:true,...survey};
          return await inspect(pin,data,pinReferences(pin,data,undefined));
        } catch { /* A missing survey does not invalidate the regional map. */ }
        return {covered:true};
      }
      if (region) {
        const entry=footpaths.find(f=>f.code===region.code && f.baseHash===region.hash);
        if (!entry) return original;
        if (!trails.has(entry.code)) trails.set(entry.code,readBundle(entry,signal).catch(()=>null));
        const network=await trails.get(entry.code);
        if (network?.code===entry.code && network.snapshot===data.snapshot) {
          if (option) {
            const end = walkApproach(pin,data,network);
            return end?.kind === "sidewalk" && end.sidewalk === option.sidewalk &&
              end.target.longitude === option.target.longitude && end.target.latitude === option.target.latitude
              ? {covered:true,option:end} : original;
          }
          const path=footpathMatch(pin,data,network);
          const match=path.context || path.option ? path : recoverSidewalk(pin,data,network);
          if (match.context==="entry" || match.context==="door") {
            const refs=pinReferences(pin,data,network);
            if (refs?.doors?.length) return {covered:true,...match,references:refs};
          }
          if(match.context || match.option) return {covered:true,...match};
          const approach = walkApproach(pin,data,network);
          if (approach) return {covered:true,option:approach};
          return await inspect(pin,data,pinReferences(pin,data,network));
        }
      }
      return original;
    } catch { return uncovered; }
  };
  const start = await match(origin, previous?.origin);
  const end = signal.aborted ? uncovered : await match(destination, previous?.destination);
  return { origin:start, destination:end };
}
