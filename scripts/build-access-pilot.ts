import { readFileSync, writeFileSync } from "node:fs";
import { ACCESS_PILOT } from "../lib/routing/accessPilot";
import type { AccessIndex } from "../lib/routing/pedestrianAccess";
import { buildIndex, type StreetExtract } from "../lib/routing/indexPedestrianWays";

const source: StreetExtract = JSON.parse(readFileSync(process.argv[2], "utf8"));
if (source.snapshot !== ACCESS_PILOT.snapshot ||
    source.sha !== "6107bf2b1cc841f2ac4f0caae512ce32879475596d48e65376be5f6cccaa9698") {
  throw Error("Unexpected street extract");
}
const index: AccessIndex = buildIndex(source, ACCESS_PILOT.bounds);
const file = JSON.stringify({ attribution: "© OpenStreetMap contributors, ODbL 1.0",
  license: "https://opendatacommons.org/licenses/odbl/1-0/", ...index });
writeFileSync("public" + ACCESS_PILOT.path, file + "\n");
console.log({ sidewalks: index.walks.length, links: index.links.length, bytes: Buffer.byteLength(file) });
