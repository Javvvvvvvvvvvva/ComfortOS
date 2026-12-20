# ADR-047: Optional pedestrian targets

Keep the original pins. Use a local index only within its inner coverage
rectangle, for up to 90 days after its snapshot. Missing or ambiguous data
leaves ordinary walking directions in place. This pilot is not a national
accessibility, sidewalk or building entrance database.

An entrance requires a main node of the containing explicitly public building
and a ground-level pedestrian way sharing nodes with that door and a mapped
sidewalk. Do not join ways by proximity. Otherwise a nearby mapped sidewalk
may be a separate target, not proof of a connection. Reject competing projections
within 4 m of the nearest distance unless they coincide within 2 m. Reject
projections under 3 m or over 35 m away and screen for mapped obstructions.
These are selection heuristics, not surveying accuracy or permission. Unmapped
barriers, temporary closures, indoor travel, complex multipolygons, property
boundaries and grade changes are not resolved.

Each checkbox changes only the requested endpoint, on explicit submission.
Use those points for both fastest and comparison; ordinary pin alternatives
are not promoted when the reference points differ. Report original pin gap
and distance to requested target separately. Above 3 m flag off-target;
even zero separation does not identify the sidewalk actually used. Neither
add unverified gaps to time nor draw, log or persist inferred connectors.

## Rebuild

Source: [Geofabrik Minnesota](https://download.geofabrik.de/north-america/us/minnesota.html),
minnesota-261219.osm.pbf, 2026-12-19 21:20:56 UTC. The build checks SHA-256
and snapshot metadata. Keep inputs outside the checkout; use Python 3.11+
with osmium 4.4.0. The public artifact contains no trip data, address labels
or provider responses. Credit © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

```
python scripts/extract-pedestrian-pilot.py ../minnesota-261219.osm.pbf ../streets.json
node --import tsx scripts/build-access-pilot.ts ../streets.json
node --import tsx --test tests/pedestrianAccess.test.ts
```
