// Offline build input; never send user points or depend on public Overpass at runtime.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { setTimeout as pause } from "node:timers/promises";
import { resolve } from "node:path";
import { regions } from "./access-regions.mjs";

const base = "https://ovp.dresel.systems/api-na/interpreter";
const out = resolve(process.argv[2]);
if (out.startsWith(process.cwd() + "/") || out === process.cwd()) throw Error("Use an external cache");
mkdirSync(out, { recursive: true, mode: 0o700 });
const allowed = new Set(("highway footway entrance door barrier kerb access foot locked location bicycle cycleway " +
  "sidewalk layer bridge tunnel indoor level building crossing opening_hours oneway:foot conveying area " +
  "construction disused railway ford private natural water waterway landuse access:foot").split(" "));
const requested = process.argv.slice(3);
let errors = 0;
for (const {code, areas} of regions()) {
  if (requested.length && !requested.includes(code)) continue;
  const file = resolve(out, code + ".json.gz");
  if (existsSync(file)) continue;
  const boxes = areas.map(({fetchBounds:[w,s,e,n]}) => "(" + [s,w,n,e].join(",") + ")");
  const ways = [...new Set(boxes)].map(b => 'way[~"^(building|highway|barrier|railway|water|waterway|natural)$"~"."]' + b + ";").join("");
  const query = "[out:json][timeout:24];(" + ways + ");(._;>;);out body qt;";
  try {
    const r = await fetch(base + "?data=" + encodeURIComponent(query), {
      signal: AbortSignal.timeout(55000), redirect:"error",
      headers: { "User-Agent": "Ahhway/1.0 (+https://ahhway.com; public walking data review)" },
    });
    if (!r.ok) {
      if (r.status === 429 || r.status === 504) await pause(16000);
      throw Error("HTTP " + r.status);
    }
    const raw = await r.text();
    if (raw.length > 23000000 || !raw.trim().startsWith("{")) throw Error("Unexpected payload");
    const data = JSON.parse(raw);
    const snapshot = data.osm3s?.timestamp_osm_base;
    if (data.remark || !Number.isFinite(Date.parse(snapshot)) || !data.elements?.length) throw Error("Incomplete response");
    const nodes = {}, allWays = {};
    for (const el of data.elements) {
      const t = Object.fromEntries(Object.entries(el.tags ?? {}).filter(([k]) => allowed.has(k) || k.endsWith(":conditional")));
      if (el.type === "node") nodes[el.id] = { p: [el.lon,el.lat], t };
      if (el.type === "way") allWays[el.id] = { n: el.nodes, t };
    }
    if (!Object.keys(allWays).length || Object.values(allWays).some(w => w.n.some(k => !nodes[k]))) throw Error("Missing nodes");
    const sha = createHash("sha256").update(raw).digest("hex");
    const body = gzipSync(JSON.stringify({code, snapshot, sha, nodes, ways:allWays, areas, source:base}));
    writeFileSync(file, body, {flag:"wx",mode:0o600});
    console.log(code, snapshot, Object.keys(allWays).length, body.length);
    errors = 0;
  } catch (e) {
    console.error(code, String(e.message).slice(0,75), e.cause?.code ?? "");
    process.exitCode = 1;
    if (++errors >= 3) break;
  }
  await pause(1100);
}
