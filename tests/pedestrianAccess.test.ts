import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { ACCESS_PILOT } from "@/lib/routing/accessPilot";
import { accessPoint, routeTargets, type AccessIndex } from "@/lib/routing/pedestrianAccess";
import { buildIndex, type StreetExtract } from "@/lib/routing/indexPedestrianWays";
import { endpointOffsets } from "@/lib/routing/endpointFit";

const pin = { longitude: 0, latitude: 0 };
const time = Date.parse(ACCESS_PILOT.snapshot);
const bounds: AccessIndex["bounds"] = [-1,-1,1,1];
function streets(): StreetExtract {
  const nodes: StreetExtract["nodes"] = {};
  [[-5,-5],[5,-5],[5,0],[5,5],[-5,5],[20,0],[20,30],[20,-30]].forEach(([x,y], i) => {
    nodes[i] = { p: [x / 111195, y / 111195], t: {} };
  });
  nodes[2].t.entrance = "main";
  return { snapshot: ACCESS_PILOT.snapshot, sha: "", nodes, ways: {
    1: { n: [0,1,2,3,4,0], t: { building: "yes", access: "yes" } },
    2: { n: [2,5], t: { highway: "footway" } },
    3: { n: [5,6], t: { highway: "footway", footway: "sidewalk" } },
    4: { n: [7,5], t: { highway: "footway", footway: "sidewalk" } },
  } };
}

test("public building, ground-level main door and shared sidewalk node are all required", () => {
  const s = streets();
  const view = () => accessPoint(pin, buildIndex(s, bounds), time);
  assert.equal(view()?.kind, "entrance");
  assert.equal(view()?.door, 2);
  assert.equal(Math.round(view()!.meters), 5);
  s.nodes[8] = { p: s.nodes[5].p, t: {} };
  s.ways[2].n[1] = 8;
  assert.equal(view()?.kind, "sidewalk");
  assert.equal(Math.round(view()!.meters), 20);
  assert.equal(view()?.door, undefined);
});

test("access restrictions, ambiguous links and elevated paths never qualify as entrances", () => {
  for (const t of [{ layer: "1" }, { access: "private" }, { foot: "no" }, { indoor: "yes" },
    { opening_hours: "24/7" }, { "foot:conditional": "no @ (night)" }, { bicycle: "designated" }]) {
    const s = streets();
    Object.assign(s.ways[2].t, t);
    assert.equal(buildIndex(s, bounds).links.length, 0);
  }
  for (const field of ["service","emergency","exit","yes"]) {
    const s = streets();
    s.nodes[2].t.entrance = field;
    assert.equal(buildIndex(s, bounds).links.length, 0);
  }
  const s = streets();
  s.ways[5] = s.ways[2];
  assert.equal(accessPoint(pin, buildIndex(s, bounds), time), null);
  delete s.ways[1].t.access;
  assert.equal(buildIndex(s, bounds).links.length, 0);
});

test("no nearest-road substitution for disconnected, restricted or ambiguous sidewalks", () => {
  const s = streets();
  delete s.ways[2];
  for (const value of ["cycleway","service","motorway","path"]) {
    s.ways[3].t.highway = value;
    assert.equal(accessPoint(pin, buildIndex(s, bounds), time), null);
  }
  s.ways[3].t.highway = "footway";
  s.nodes[5].t.access = "private";
  assert.equal(accessPoint(pin, buildIndex(s, bounds), time), null);
  delete s.nodes[5].t.access;
  const idx = buildIndex(s, bounds);
  idx.walks.push({ id: 99, line: [[-0.00019,0],[-0.00019,0.001]] });
  assert.equal(accessPoint(pin, idx, time), null);
});

test("refuse nearby crossings, intervening streets, other buildings or gaps in coverage", () => {
  const s = streets();
  delete s.ways[2];
  const idx = buildIndex(s, bounds);
  assert.equal(accessPoint(pin, idx, time)?.kind, "sidewalk");
  assert.equal(accessPoint({ ...pin, latitude: 50 }, idx, time), null);
  assert.equal(accessPoint(pin, idx, time - 1), null);
  assert.equal(accessPoint(pin, idx, time + 91 * 86400000), null);
  idx.obstacles.push({ id: 6, line: [[0.0001,-0.001],[0.0001,0.001]] });
  assert.equal(accessPoint(pin, idx, time), null);
  idx.obstacles = [];
  idx.footprints.push({ id: 7, line: [[0.0001,-0.001],[0.0001,0.001],[0.00012,0],[0.0001,-0.001]] });
  assert.equal(accessPoint(pin, idx, time), null);
  s.nodes[5].t.highway = "crossing";
  assert.equal(accessPoint(pin, buildIndex(s, bounds), time), null);
});

test("choice is per endpoint; offsets still reference original pins and edits supersede only one", () => {
  const a = accessPoint(pin, buildIndex(streets(), bounds), time)!;
  const end = { latitude: 0, longitude: 0.001 };
  const b = { ...a, target: { ...end, longitude: 0.0009 } };
  assert.equal(routeTargets(pin, end, {}, null).start, pin);
  assert.equal(routeTargets(pin, end, { origin: a }, null).end, end);
  const { start, end: finish } = routeTargets(pin, end, { origin: a, destination: b }, null);
  const line = { type: "LineString" as const, coordinates: [[start!.longitude,0],[finish!.longitude,0]] as [number,number][] };
  assert.equal(Math.round(endpointOffsets(line, pin, end)!.start), 5);
  assert.equal(endpointOffsets(line, start!, finish!)!.start, 0);
  assert.deepEqual(routeTargets(pin, end, { origin: a, destination: b }, {origin: pin}),
    { start: pin, end: b.target, used: { destination: b } });
});

test("released street index identifies a public entrance separately from an unlinked sidewalk", () => {
  const idx: AccessIndex = JSON.parse(readFileSync("public" + ACCESS_PILOT.path, "utf8"));
  assert.equal(idx.snapshot, ACCESS_PILOT.snapshot);
  assert.deepEqual(idx.bounds, ACCESS_PILOT.bounds);
  const link = idx.links.find(l => l.door === 14069552056)!;
  const [longitude, latitude] = link.line[0];
  assert.equal(accessPoint({ longitude, latitude }, idx, time)?.kind, "entrance");
  assert.ok(idx.walks.some(w => w.id === link.sidewalk));
  assert.ok(idx.walks.length > 100);
});
