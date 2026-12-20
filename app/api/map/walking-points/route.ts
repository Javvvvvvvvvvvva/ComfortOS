import { checkRequestRateLimit } from "@/lib/api/rateLimit";
import { getUsStateCatalog } from "@/lib/regions/usStates";
import { inBounds } from "@/lib/routing/pedestrianAccess";
import { queryWalkArea } from "@/lib/routing/providers/walkAreaProvider";
import { walkCell } from "@/lib/routing/walkAreas";

// Only anonymous public geometry; no trip pair, GPS fix, user ID or results journal.
const cache = new Map<string, { expires:number; json:string }>();
let busy = false;
let cooldown = 0;

export async function POST(request: Request) {
  if (process.env.WALK_AREA_LOOKUP !== "approved") return new Response(null,{status:404});
  const limit = checkRequestRateLimit(request, { scope:"walking-points",limit:6,windowMs:60000 });
  const headers = { ...limit.headers, "Cache-Control":"private, no-store", "Content-Type":"application/json" };
  const reply = (status:number, json:string|null = null) => new Response(json,{status,headers});
  if (!limit.allowed) return reply(429);
  if (request.headers.get("content-type") !== "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      Number(request.headers.get("content-length")) > 80) return reply(400);
  const reader = request.body?.getReader();
  if (!reader) return reply(400);
  let raw = "";
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    if (raw.length + next.value.length > 80) {
      await reader.cancel();
      return reply(400);
    }
    raw += new TextDecoder().decode(next.value);
  }
  let input;
  try { input = JSON.parse(raw); } catch { return reply(400); }
  if (!Number.isSafeInteger(input?.x) || !Number.isSafeInteger(input?.y) ||
      Object.keys(input).length !== 2 || input.y < 18*200 || input.y > 72*200 ||
      Math.abs(input.x) > 180*200 || input.x > -65*200 && input.x < 170*200) return reply(400);
  const {center,bounds} = walkCell({ longitude:input.x / 200, latitude:input.y / 200 });
  if (!getUsStateCatalog().jurisdictions.some(j => inBounds(center,j.bbox))) return reply(204);
  const key = input.x + ":" + input.y;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return reply(200,hit.json);
  if (busy || cooldown > Date.now()) return reply(503);
  busy = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);
  try {
    const area = await queryWalkArea(bounds, controller.signal);
    if (!area) throw Error("Unavailable");
    const json = JSON.stringify({ ...area, attribution:"© OpenStreetMap contributors, ODbL 1.0",
      license:"https://opendatacommons.org/licenses/odbl/1-0/" });
    if (json.length > 1200000) return reply(204);
    if (cache.size >= 6) cache.delete(cache.keys().next().value!);
    cache.set(key,{ expires:Date.now() + 3600000,json });
    return reply(200,json);
  } catch {
    cooldown = Date.now() + 60000;
    return reply(503);
  } finally {
    busy = false;
    clearTimeout(timer);
  }
}
