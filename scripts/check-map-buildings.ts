import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { HttpBuildingProvider } from "@/lib/environment/buildings/providers/httpBuildingProvider";
import { MINNEAPOLIS_CENTER } from "@/lib/geo/types";
import { compactBuildings, viewCell } from "@/lib/map/buildingView";
import { listUsJurisdictionCoverage } from "@/lib/regions/usStates";

const url = process.env.BUILDING_QUERY_SERVICE_URL;
if (!url || !process.env.BUILDING_QUERY_SERVICE_TOKEN || new URL(url).protocol !== "https:")
  throw new Error("Configure the existing building service.");
const provider = new HttpBuildingProvider({
  baseUrl: url, authToken: process.env.BUILDING_QUERY_SERVICE_TOKEN,
  fetchImpl: (input, init) => fetch(input, {...init, redirect:"error"}),
});
const fixtures = new Map(readdirSync("fixtures/routes").filter(f => /stage-10-[45]-routes.json$/.test(f)).map(f => {
  const [first] = JSON.parse(readFileSync("fixtures/routes/" + f, "utf8"));
  return [first.id.slice(0, 2).toUpperCase(), first.origin];
}));
const codes = process.argv.slice(2);
if (!codes.length) throw new Error("Specify jurisdiction codes or --all for 51 read-only samples.");
const targets = codes.includes("--all") ? listUsJurisdictionCoverage().map(j => j.code) : codes;
for (const code of targets) {
  const center = code === "MN" ? MINNEAPOLIS_CENTER : fixtures.get(code);
  if (!center) throw new Error("Public reference point missing.");
  const {bounds} = viewCell(center);
  const start = Date.now();
  try {
    const records = await provider.getBuildings(bounds);
    const view = compactBuildings(records, bounds);
    const json = JSON.stringify(view);
    const version = (await provider.getMetadataForBounds(bounds))?.datasetVersion;
    console.log(JSON.stringify({code, ms: Date.now() - start, records: records.length,
      blocks: view.blocks.length, derived: view.blocks.filter(b => b.estimated).length,
      partial: view.partial, bytes: json.length, pinned: version?.includes("2026-08-19")}));
    if (!view.blocks.length) process.exitCode = 1;
    if (code === "MN" && process.env.PREPARE_INITIAL_VIEW === "1" && view.blocks.length &&
        version?.includes("2026-08-19")) writeFileSync("public/buildings-20260819.json", json);
  } catch {
    console.log(JSON.stringify({code, unavailable:true, ms:Date.now() - start}));
    process.exitCode = 1;
  }
}
