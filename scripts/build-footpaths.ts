import { readFileSync,writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync,gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { indexFootpaths } from "../lib/routing/indexFootpaths";
import catalog from "../public/walk-areas/catalog.json";

const digest=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const rows=[];
for(const {code,file,hash,snapshot} of catalog.rows) {
  const raw=JSON.parse(gunzipSync(readFileSync(join(process.argv[2],code+".json.gz"))).toString());
  const source=readFileSync("public/walk-areas/"+file);
  const index=JSON.parse(gunzipSync(source).toString());
  if (raw.code!==code || raw.snapshot!==snapshot || index.snapshot!==snapshot ||
    index.inputSha256!==raw.sha || digest(source)!==hash) throw Error("Wrong source: "+code);
  const paths=indexFootpaths(raw,index,code);
  const json=JSON.stringify({...paths,credit:catalog.attribution});
  const bytes=gzipSync(json,{level:9});
  if (json.length>3500000 || bytes.length>700000) throw Error("Oversized paths: "+code);
  const sha=digest(bytes);
  const name="paths-"+code+"-"+sha.slice(0,12)+".bin";
  writeFileSync("public/walk-areas/"+name,bytes);
  rows.push({code,file:name,hash:sha,baseHash:hash,bytes:bytes.length});
}
writeFileSync("config/data-regions/footpaths.json",JSON.stringify(rows,null,2)+"\n");
console.log({regions:rows.length,bytes:rows.reduce((s,r)=>s+r.bytes,0),max:Math.max(...rows.map(r=>r.bytes))});
