# ADR-052: Nearby map references do not change a route

Keep ADR-047 through ADR-051 authoritative. Never send map reference
coordinates, nearby linework or inferred connectors to a directions service.
A map-only result is still an UNKNOWN walking connection. Leave the app's
original or manually chosen points, comparisons and exposure time unchanged.

For unresolved pins, show nearby sidewalk and footway fragments on inspection
and adjustment. Do not infer crossings or public entrances. Preserve separate
parts, including clipped loops. The 65 m inspection range is independent
of the 35 m target limit. Treat federal trail lines as an inventory only:
no occupancy, public permission, live status, numeric gaps or routing targets.
No runtime request leaves the site for these inventories. The optional live
Overpass adapter stays off. Keep OSM credit and separate source attribution.

Show only a straight-line distance to local map linework in the pin editor.
Suppress it outside the comparison window, with obstructions or uncertain
connectivity, or when capped. Competing projections are ambiguous. An offset
is never evidence that the route follows a sidewalk. No provider response
or trip data belongs in the inventory.

Inputs: TIGERweb Transportation/8 MTFCC S1710 (2026), NPS public geographic
trails and visitor points, and the existing regional OSM extracts. At build
time query 100 m half-width windows around unresolved public reference points
in groups of eight. Check IDs before accepting geometry; reject truncation,
missing data and unexplained IDs. Keep raw responses outside source. The field
keys are fixture ID with :origin or :destination, checked is UTC, source the
layer URL and features the WGS84 response. Do not include POIs as entrances.
Filter existing park trails and retain nearby reference parts only. Neither
the 90-day retrieval check nor overlap establishes survey accuracy or
independent sources. Re-evaluate source conditions before refreshing.

    node --import tsx scripts/build-walk-references.ts ../tiger24 ../nps24
    node --import tsx scripts/verify-walk-areas.ts dist/client ../tally24.csv ../ref24.csv

Compare tally with the previous release; do not combine reference-only rows
with selectable targets. Use real human submissions only for live Directions.
