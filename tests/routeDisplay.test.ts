import assert from "node:assert/strict";
import test from "node:test";
import { closerWalk, displayedWalks, groupStartPin, labelPin, pinTradeoff, routeEndpoints, routeLines } from "@/lib/map/routeDisplay";
import { endpointOffsets } from "@/lib/routing/endpointFit";
import { selectComfortRouteComparison } from "@/lib/comfort-routing/selector";
import type { LineStringGeometry } from "@/lib/geo/types";

const line: LineStringGeometry = {
  type: "LineString",
  coordinates: [[0, 0], [0.0004, 0.0001], [0.0006, -0.0002], [0.001, 0]],
};
const start = { latitude: 0, longitude: 0 };
const finish = { latitude: 0, longitude: 0.001 };

function option(id: string, a: number, b: number, seconds: number) {
  const geometry: LineStringGeometry = { type: "LineString",
    coordinates: [[0, a / 111195], [0.0005, 0], [0.001, b / 111195]] };
  return { id, route: { id, geometry, distanceMeters: 130, durationSeconds: seconds, sourceRouteIndex: 0 },
    status: "partial" as const, routeOverlapRatio: 0 };
}
const original = option("original", 15, 7, 100);

test("reject misleading pin bonuses before choosing a remaining walk, not the recommendation",()=>{
  const across=option("across",8,1,103);
  const around=option("around",9,6,105);
  around.route.geometry.coordinates[0]=[9/111195,0];
  const comparison=selectComfortRouteComparison({candidates:[original,across,around]});
  const before=structuredClone(comparison);
  const checked={pin:start,snapshot:new Date().toISOString(),bounds:[-1,-1,1,1] as [number,number,number,number],
    footprints:[{id:5,line:[[-.0001,.00002],[.0001,.00002],[.0001,.00006],[-.0001,.00006],[-.0001,.00002]] as [number,number][]}]};
  assert.equal(closerWalk(comparison,start,finish)?.candidate.id,"across");
  assert.equal(closerWalk(comparison,start,finish,{},checked)?.candidate.id,"around");
  const only={...comparison,candidates:[],pinAlternative:comparison.candidates.find(c=>c.id==="across")};
  assert.equal(closerWalk(only,start,finish)?.candidate.id,"across");
  assert.equal(closerWalk(only,start,finish,{},checked),null);
  assert.deepEqual(comparison,before);
});

test("explicit entrance comparison protects the original pins as well as the selected targets",()=>{
  const selected={destination:{kind:"entrance" as const,door:1,sidewalk:2,meters:20,
    target:{...finish,latitude:20/111195}}};
  const comparison=selectComfortRouteComparison({candidates:[
    original,option("worse-original",15,20,101),option("both",5,7,103),
  ]});
  const fit=closerWalk(comparison,start,finish,selected);
  assert.equal(fit?.candidate.id,"both");
  assert.ok(fit && "selectedTargets" in fit);
  assert.equal(comparison.comfort.id,"original");
  assert.equal(closerWalk({...comparison,candidates:comparison.candidates.filter(c=>c.id!=="both")},
    start,finish,selected),null);
});

test("15 m / 7 m: offer the best whole walk without changing either pin or the recommendation", () => {
  const comparison = selectComfortRouteComparison({candidates: [
    original, option("near", 5, 6, 105), option("better", 3, 1, 109),
    option("detour", 0, 0, 150), option("other side worse", 0, 7.1, 103),
  ]});
  const before = structuredClone(comparison);
  const result = closerWalk(comparison, start, finish);
  assert.equal(result?.candidate.id, "better");
  assert.equal(Math.round(result!.reduction), 18);
  assert.deepEqual(displayedWalks(comparison, result?.candidate).map(c => c.id), ["original", "better"]);
  assert.deepEqual(comparison, before);
  assert.equal(comparison.comfort.id, "original");
  assert.equal(comparison.fastest.id, "original");
});

test("do not join different walks, trade gaps, or suggest sub-threshold differences", () => {
  const comparison = selectComfortRouteComparison({candidates: [original, option("a", 1, 7.01, 101),
    option("b", 15.01, 0, 102), option("noise", 10.2, 7, 103)]});
  assert.equal(closerWalk(comparison, start, finish), null);
  assert.equal(closerWalk(comparison, null, finish), null);
  assert.equal(closerWalk(null, start, finish), null);
  assert.equal(displayedWalks(comparison, undefined).length, 1);
  assert.equal(endpointOffsets({...line, coordinates: []}, start, finish), null);
  assert.equal(endpointOffsets({...line, coordinates: [[0, 91], [0, 0]]}, start, finish), null);
});

test("a changed meeting point is not an improvement relative to the original pin", () => {
  const geometry = original.route.geometry;
  const pins = routeEndpoints(geometry, start, finish);
  assert.equal(pins.origin?.gapMeters, 15);
  assert.equal(pins.destination?.gapMeters, 7);
  const edited = endpointOffsets(geometry, pins.origin!.point, finish);
  assert.equal(edited?.start, 0);
  assert.equal(Math.round(edited!.end), 7);
  assert.equal(routeEndpoints(geometry, start, finish).origin?.gapMeters, 15);
});

test("pin alternatives show small detours even if the main labels round to the same minute and mile", () => {
  const a = option("a", 33, 13, 157.88);
  const b = option("b", 14, 7, 176.70);
  a.route.distanceMeters = 211.55;
  b.route.distanceMeters = 236.78;
  const [first, second] = selectComfortRouteComparison({candidates:[a,b]}).candidates;
  assert.equal(pinTradeoff(second, first), "+19 sec / +25 m");
  assert.equal(pinTradeoff(first, second), "-19 sec / -25 m");
  assert.equal(pinTradeoff(first, first), "");
});

test("a late reverse label cannot move, replace or resurrect a map pin", () => {
  const pin = { id: "pin", name: "Selected point", coordinate: start };
  const nearby = { id: "other", name: "Library", coordinate: finish };
  const labeled = labelPin(pin, pin, nearby);
  assert.equal(labeled?.name, "Near Library");
  assert.equal(labeled?.coordinate, start);
  assert.equal(labeled?.id, pin.id);
  const next = { ...pin };
  assert.equal(labelPin(next, pin, nearby), next);
  assert.equal(labelPin(null, pin, nearby), null);
});

test("filled markers meet the rendered line; gaps are measured without extending it", () => {
  const before = structuredClone(line);
  const ends = routeEndpoints(line, { ...start, latitude: -0.0005 }, { ...finish, latitude: 0.0002 });
  assert.deepEqual(ends.origin, { point: start, gapMeters: 56 });
  assert.deepEqual(ends.destination, { point: finish, gapMeters: 22 });
  assert.deepEqual(routeLines(line, [])[0].geometry, before);
  assert.deepEqual(line, before);
});

test("a crowded start groups by projected distance, not by the gap in meters", () => {
  const start = { x: 90, y: 140 };
  assert.equal(groupStartPin(start, start, false), true);
  assert.equal(groupStartPin(start, { x: 87, y: 136 }, false), true);
  assert.equal(groupStartPin(start, { x: 106, y: 156 }, false), true);
  assert.equal(groupStartPin(start, { x: 70, y: 120 }, true), false);
});

test("zooming through the start marker threshold does not repeatedly toggle the pin", () => {
  let grouped = false;
  const states = [30, 23, 22.9, 23, 25.9, 26, 25, 22].map(x => {
    grouped = groupStartPin({ x: 0, y: 0 }, { x, y: 0 }, grouped);
    return grouped;
  });
  assert.deepEqual(states, [false, false, true, true, true, false, false, true]);
});

test("a small displacement, exact match and reset create no extra pin", () => {
  const ends = routeEndpoints(line, { ...start, latitude: 0.00004 }, finish);
  assert.equal(ends.origin?.gapMeters, null);
  assert.deepEqual(ends.origin?.point, start);
  assert.equal(ends.destination?.gapMeters, null);
  assert.equal(routeEndpoints(line, { ...start, latitude: 0.000046 }, finish).origin?.gapMeters, 5);
  assert.deepEqual(routeEndpoints(null, start, finish), {origin: null, destination: null});
  assert.deepEqual(routeLines(null, []), []);
});

test("switching routes keeps shared sections and each turn of the selected line on top", () => {
  const alternate = { ...line, coordinates: [...line.coordinates].reverse() };
  const candidates = [
    { id: "a", role: "fastest" as const, selected: true, geometry: line },
    { id: "b", role: "comfort" as const, selected: false, geometry: alternate },
  ];
  const result = routeLines(line, candidates);
  assert.deepEqual(result.map(r => r.properties.selected), [false, true]);
  assert.equal(result[1].geometry, line);
  assert.equal(result[0].geometry, alternate);
  const switched = routeLines(alternate, candidates.map(c => ({...c, selected: !c.selected})));
  assert.equal(switched.at(-1)?.geometry, alternate);
  assert.equal(routeEndpoints(alternate, start, finish).origin?.gapMeters, 111);
  assert.equal(candidates[0].geometry, line);
});
