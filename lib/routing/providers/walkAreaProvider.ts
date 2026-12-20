import { isValidCoordinate } from "@/lib/geo/validation";
import { buildIndex, type StreetExtract } from "../indexPedestrianWays";
import type { AccessIndex } from "../pedestrianAccess";

const provider = "https://ovp.dresel.systems/api-na/interpreter";
const maxBytes = 3_000_000;

export function normalizeWalkArea(raw: unknown, bounds: AccessIndex["bounds"], now: number) {
  const payload = raw as {
    osm3s?: {timestamp_osm_base?:string}; remark?:string;
    elements?: { type:string; id:number; lat:number; lon:number; nodes:number[]; tags?:Record<string,string> }[];
  };
  const snapshot = payload?.osm3s?.timestamp_osm_base ?? "";
  const age = now - Date.parse(snapshot);
  if (payload?.remark || !Array.isArray(payload?.elements) || !payload.elements.length ||
      payload.elements.length > 30000 || !Number.isFinite(age) || age < 0 || age > 90*86400000) return null;
  const nodes: StreetExtract["nodes"] = {};
  const ways: StreetExtract["ways"] = {};
  for (const item of payload.elements) {
    if (!Number.isSafeInteger(item?.id) || item.id < 1) return null;
    const t = item.tags ?? {};
    if (item.type === "way") {
      if (!Array.isArray(item.nodes) || item.nodes.length < 2 ||
          item.nodes.some(n => !Number.isSafeInteger(n) || n <= 0) || ways[item.id]) return null;
      ways[item.id] = { n:item.nodes, t };
    } else if (item.type === "node") {
      if (!isValidCoordinate({longitude:item.lon,latitude:item.lat}) || nodes[item.id]) return null;
      nodes[item.id] = {p:[item.lon,item.lat], t};
    } else return null;
  }
  const streets = Object.values(ways);
  if (!streets.length || streets.some(w => w.n.some(k => !nodes[k]))) return null;
  return buildIndex({nodes,ways,snapshot,sha:""}, bounds);
}

export async function queryWalkArea(bounds: AccessIndex["bounds"], signal: AbortSignal) {
  const [w,s,e,n] = bounds;
  const latPad = 140 / 110000, lngPad = latPad / Math.cos(n * Math.PI/180);
  const box = [s-latPad,w-lngPad,n+latPad,e+lngPad].map(x=>x.toFixed(6)).join(",");
  const query = '[out:json][timeout:8];way[~"^(building|highway|barrier|railway|water|waterway|natural)$"~"."](' +
    box + ');(._;>;);out body qt;';
  // Never forward caller headers, exact coordinates or credentials.
  const r = await fetch(provider + "?data=" + encodeURIComponent(query), {
    signal, redirect:"error", cache:"no-store",
    headers: {"User-Agent":"Ahhway/1.0 (+https://ahhway.com; optional walking area)"},
  });
  if (!r.ok || !r.body || Number(r.headers.get("content-length")) > maxBytes) {
    await r.body?.cancel();
    return null;
  }
  const reader = r.body.getReader(), decoder = new TextDecoder();
  let text = "", size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(chunk.value, {stream:true});
  }
  return normalizeWalkArea(JSON.parse(text + decoder.decode()), bounds, Date.now());
}
