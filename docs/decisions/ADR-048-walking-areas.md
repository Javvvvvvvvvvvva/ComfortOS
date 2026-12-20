# ADR-048: Regional walking points

Preserve ADR-047, the Minneapolis index, and unmodified default walking routes.
The new snapshot uses six public reference points in each of the 50 states
and DC. Use only inner rectangles (270 m nominal half-width); fetch an extra
145 m on each side for the topology and obstacle checks. The data does not
describe every street in a state. A count of sidewalk ways includes the
buffer. The OSM December 18 snapshot is licensed under ODbL 1.0. The
derived gzip JSON files and SHA-256 catalog are linked on /coverage.

The same building, main door, ground-level footway and sidewalk must share
nodes. Explicit building access remains mandatory for door targets. With
missing access, at most offer the sidewalk-side junction of an unambiguous
mapped path; do not imply permission or include that path in walking time.
Private, restricted, residential, parking and nonpedestrian ways are not
valid door connections. Geometry is an estimate; field accessibility,
closures and door hours are not verified.

Offline preparation (external cache; do not put raw inputs in source):

    node scripts/fetch-walk-areas.mjs ../access20
    node --import tsx scripts/build-walk-areas.ts ../access20
    node --import tsx scripts/verify-walk-areas.ts dist/client ../access20/checked-build.csv

Run the final check after building. Use an empty cache for a new release.
Refresh before the 90-day cutoff, inspect changes, remove superseded bundles
and retest. The 153 reference pairs are data tests, not 153 Directions calls.
Existing pins, not addresses or device locations, are the comparison baseline.

The optional live adapter is off by default on both client and server.
Only enable WALK_AREA_LOOKUP after verifying provider capacity, operator
approval and IP/header behavior at the hosted boundary. No automatic live
fallback. The separate opt-in uses a fixed 0.005 degree cell, a 140 m
buffer, a 3 MB ceiling, timeouts and an in-memory cache of up to six areas.
Provider: https://ovp.dresel.systems/faq.html (Germany, 14 day query log).
Do not use the public server for full-country downloads or continuous bulk
requests. No Mapbox health probes, additional route requests or storage of
Mapbox responses.
