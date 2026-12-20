# ADR-050: Connected footpaths, not additional sidewalk or entrance claims

Keep ADR-047 through ADR-049 and ordinary pin routing. Only matched regional files
with no previous target and no municipal window can use the supplemental graph.
No query is sent to a new provider by the client. A second, same-state ODbL
file is bound to the original digest and date. Check SHA-256, age and bounds;
ignore corrupt or unavailable supplements. No changes to routing policy.

Build ground-level unclassified footway segments from the existing regional
extracts. Reject restricted, crossing, barrier, vehicle, stair, indoor, door
and elevated transitions. Propagate distances from the indexed sidewalk
nodes over shared node IDs. Nearness alone does not join a network. The
120 m limit is an evidence budget, not an accuracy or access guarantee.
Reject competing distinct projections, including parallel returns on one way,
and mapped obstructions. Only an explicit checkbox may change the requested
coordinate. A path is never labeled an entrance or a sidewalk.

A single mapped main door on the containing eligible building, a pedestrian
area, or a line closer than 3 m is context only. Nearby NPS trail geometry
may corroborate proximity, never an open trail or the existence of a sidewalk.
Do not infer access from transit entrances. No location tracking, Mapbox
health probes, new automated routing requests or saved routing responses.

Offline refresh:
- Use the same external OSM cache and dated regional files as ADR-048.
  Run node --import tsx scripts/build-footpaths.ts ../access20 and review
  file sizes, inventories and removals before packaging. OSM contributions
  and ODbL download links are on /coverage and /data-sources.
- Run node --import tsx scripts/build-park-trails.ts ../national22 against
  independent USGS National Transportation Dataset Trails extracts:
  WGS84 intersects envelopes (95/110000 degrees latitude, corrected for
  longitude), up to ten public reference points per multipart query.
  Require geometry and object ID sets to match, no partial responses.
  External trails-N.json inputs contain url, checked (UTC), ids (reference
  IDs with endpoint suffix) and features with geometry.paths and attributes.
  Only federal NPS pedestrian land trails with no negative season flag are
  retained. No confirmation of operating hours or seasonal access.
- After building: node --import tsx scripts/verify-walk-areas.ts dist/client
  writes a CSV when passed a second argument. Count options and context
  separately: the CSV UNKNOWN means no optional target, not missing evidence.
  Tests cover matched and stale data, regional corruption, mismatched topology,
  obstacles, ambiguous bends, disconnected paths and no automatic pin changes.
