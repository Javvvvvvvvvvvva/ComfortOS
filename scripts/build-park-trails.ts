import { readFileSync,readdirSync,writeFileSync } from "node:fs";
import { join } from "node:path";

type Trail = {
  attributes: {objectid:number; sourceoriginator:string; trailtype:string; hikerpedestrian:string;
    seasonopen:string; sourceeditdate:number; motorcycle?:string };
  geometry:{ paths:number[][][] };
};
const url="https://cartowfs.nationalmap.gov/arcgis/rest/services/transportation/FeatureServer/8";
const dir=process.argv[2];
const checked=new Set<string>(),ids=new Set<string>();
const trails=new Map<number,object>();
for(const file of readdirSync(dir).filter(s=>/^trails-\d+\.json$/.test(s)).sort()) {
  const sample=JSON.parse(readFileSync(join(dir,file),"utf8"));
  if (sample.url!==url || !Number.isFinite(Date.parse(sample.checked))) throw Error(file);
  for(const id of sample.ids) {
    if (ids.has(id)) throw Error("Duplicate window");
    ids.add(id);
  }
  checked.add(sample.checked);
  for(const {attributes:a,geometry} of sample.features as Trail[]) {
    if(a.sourceoriginator!=="National Park Service" || a.hikerpedestrian!=="Yes" ||
      a.trailtype!=="Terra Trail" || a.seasonopen==="No" || a.motorcycle==="Yes") continue;
    const paths=geometry.paths.map(path=>path.map(([x,y])=>{
      if (!(x>=-180 && x<=180 && y>=-90 && y<=90)) throw Error(file);
      return [+x.toFixed(7),+y.toFixed(7)];
    }));
    trails.set(a.objectid,{id:a.objectid,edited:a.sourceeditdate,paths});
  }
}
if (ids.size!==253 || !trails.size) throw Error("Unreviewed coverage");
const output={url,checked:[...checked].sort()[0],trails:[...trails.values()]};
writeFileSync("config/data-regions/park-trails.json",JSON.stringify(output)+"\n");
console.log({windows:ids.size,lines:trails.size});
