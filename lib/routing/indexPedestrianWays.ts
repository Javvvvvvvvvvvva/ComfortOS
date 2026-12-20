import type { AccessIndex } from "./pedestrianAccess";

type Tags = Record<string, string>;
export type StreetExtract = {
  snapshot: string;
  sha: string;
  nodes: Record<number, { p: [number, number]; t: Tags }>;
  ways: Record<number, { n: number[]; t: Tags }>;
};
export function unrestricted(t: Tags) {
  return (!t.access || t.access === "yes" || t.access === "public") &&
    (!t.foot || t.foot === "yes" || t.foot === "designated") &&
    (!t.layer || t.layer === "0") && (!t.level || t.level === "0") &&
    !Object.keys(t).some(k => k.endsWith(":conditional")) &&
    !t.bridge && !t.tunnel && !t.indoor && !t.locked && !t.private &&
    !t.opening_hours && !t.construction && !t.disused && !t["oneway:foot"] &&
    !t.conveying && !t.ford && !t.railway && !t["access:foot"] &&
    !t.barrier && !t.cycleway && t.bicycle !== "designated" && t.location !== "underground";
}

export function buildIndex({ nodes, ways, snapshot }: StreetExtract, bounds: AccessIndex["bounds"]) {
  const index: AccessIndex = { snapshot, bounds, walks: [], obstacles: [], footprints: [], links: [], junctions: [] };
  const at = new Map<number, number[]>();
  const ids = Object.keys(ways).map(Number).filter(i => ways[i].n.length >= 2);
  const points = (list: number[]) => list.map(n => nodes[n].p);
  for (const i of ids) {
    for (const n of new Set(ways[i].n)) at.set(n, [...(at.get(n) ?? []), i]);
  }
  const adjacent = (n: number) => at.get(n) ?? [];
  const pavement = (i: number) => {
    const t = ways[i].t;
    return t.highway === "footway" && t.footway === "sidewalk" && !t.area &&
      unrestricted(t) && ways[i].n.every(n => {
        const { barrier, ...tags } = nodes[n].t;
        return (!barrier || barrier === "kerb") && unrestricted(tags);
      });
  };
  const clean = (n: number) => unrestricted(nodes[n].t) &&
    !nodes[n].t.crossing && !nodes[n].t.highway && !nodes[n].t.kerb;
  for (const id of ids) {
    const { t, n } = ways[id];
    const line = points(n);
    if (t.building && n.length >= 4 && n[0] === n.at(-1)) {
      index.footprints.push({ id, line });
    } else if (pavement(id) && n.some(k => adjacent(k).some(other => other !== id && pavement(other)))) {
      index.walks.push({ id, line });
      for (const k of n.filter(k => !clean(k))) {
        index.obstacles.push({ id, line: points([k, k]) });
      }
    } else if (t.highway !== "footway" || t.footway || !unrestricted(t)) {
      index.obstacles.push({ id, line });
    }
  }
  // Require the same OSM nodes, not proximity to a facade or a nearby street.
  const walks = new Set(index.walks.map(w => w.id));
  for (const footprint of index.footprints) {
    const b = ways[footprint.id];
    if (!unrestricted(b.t) || /^(parking|garage|garages|carport|roof|house|residential|apartments|dormitory|detached|service|gatehouse|shed|construction|private)$/.test(b.t.building)) continue;
    for (const door of new Set(b.n)) {
      if (!clean(door) || nodes[door].t.entrance !== "main") continue;
      for (const id of adjacent(door)) {
        const { t, n } = ways[id];
        if (t.highway !== "footway" || t.footway || t.area || !unrestricted(t)) continue;
        const path = n[0] === door ? n : n.slice().reverse();
        if (path[0] !== door || !path.every(clean)) continue;
        const junction = path.at(-1)!;
        if (path.some(k => adjacent(k).some(j => {
          const other = ways[j].t;
          return other.highway && other.highway !== "footway" || other.railway || other.barrier || other.footway === "crossing";
        }))) continue;
        const sidewalk = adjacent(junction).find(i => walks.has(i));
        if (!sidewalk) continue;
        const link = { id, building: footprint.id, door, sidewalk, line: points(path) };
        if (["public", "yes"].includes(b.t.access)) index.links.push(link);
        // A shared path is evidence for the SIDEWALK junction only, not public entry.
        else index.junctions!.push(link);
      }
    }
  }
  return index;
}
