# ADR-049: Independent local sidewalk evidence

Keep ADR-047/048, default pins, route scoring, and the offline regional index.
No live agency fallback. Search of statewide catalogs is not point coverage.
The supplement covers only the rectangles in config/data-regions/local-download.json.
The inventory download and OSM support file are separate and have distinct
licenses; credit and link both on /data-sources. Only eligible optional
targets leave the browser on a user-submitted route. Do not use door,
elevator, station or building locations as evidence of public connectivity.

The state file must pass its original checks first. Never replace an
existing option. On a miss inside one survey, verify the supplement digest
and the 90-day retrieval cutoff. The survey date is not a survey of current
conditions: vintages include 2014 and 2015. Polygon interior (odd ring
parity), distance below 3 m and unlinked lines are informational only.
Ambiguous containment, boundary contact within 5 cm, ambiguous projections,
obstacles, restricted features and expired or missing files must not create
an option. A line must pass the existing 3-35 m, competition and obstruction
checks with the original map still in the candidate set. Require one
independent unrestricted OSM footway within 3 m at the target and at 4 m
along the survey in both directions. This veto avoids promoting an isolated
line that may instead route to a service road. Not evidence of a join, door,
side used, opening hours, or a way to reduce the original pin offset.
Retain the separate requested endpoint miss and original gap in the UI.

Offline refresh (no Mapbox inputs):

1. Use only listed agency layer URLs, public reference points and approved
   terms. For each window, request a WGS84 intersects envelope +/-105/110000
   degrees latitude, divided by cos(latitude) for longitude. Require WGS84
   geometries, no transfer limits, and matching object IDs using returnIdsOnly.
   Stop on changed schema, status, license, vintage, truncation or new sources.
   Cache outside source as KEY_REFERENCE_END.json with key, source (layer URL),
   checked (UTC), point {code,x,y} and features {attributes,geometry}[].
   Use the same external OSM extracts as the regional files; input hashes
   and snapshots must agree. Keep the inner +/-45 m window (60 m guard).
2. Run node --import tsx scripts/build-local-sidewalks.ts ../city21/layers ../access20
   then the normal production build. Compare the catalog with the reviewed
   window list and remove superseded files before publishing.
3. Run node --import tsx scripts/verify-walk-areas.ts dist/client ../city21/checked.csv
   against the original pairs. Review evidence separately from target counts.
   Run npm test, npm run typecheck, npm run lint and npm run smoke:worker.
   Do not automate requests to the routing provider or store provider results.
