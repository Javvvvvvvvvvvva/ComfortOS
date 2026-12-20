# ADR-058: Inspect the unwalked start gap without moving the pin

For original starts with unresolved approach references, use the existing
integrity-checked OSM footprint extract. Keep the gap outside every route.
The temporary straight line is for local geometry tests only; never draw it
as a walk, send it to a provider, record it or include it in travel times.

Use the current walk's first point and the same pin, both in the same bounds,
within 100 m and 90 days of the snapshot. Require both ends outside a closed
ring and a strict interior interval of at least 0.5 m (noise guard, not an
accuracy estimate). Neither a shared edge nor a tangent is sufficient.
Warn and highlight an outline only while relevant. Exclude crossings from
the optional ADR-057 proximity offer before choosing the best remaining
walk. Never change fastest, comfort, explicit starts or the route line.
No positive match is a clearance: outlines can include canopies, and there
may be gates or unrecorded barriers. Access remains unknown.

## Checks on public reference pins, 2026-12-20 UTC

- Maui: [state roads only](https://files.hawaii.gov/dbedt/op/gis/data/sidewalks_and_paths_state.pdf),
  no sidewalk record within 130 m of the pin. OSM 289971325 is a service way
  46.52 m away, not proof of access. Its nearest projection crosses outline
  192796207. Separate footway 290018589 is 117.36 m away. The
  [venue guide](https://mauiarts.org/site-map) does not establish a public
  path from this pin. No county roof data used for navigation.
- Sioux Falls: [city sidewalk inventory](https://gis.siouxfalls.gov/arcgis/rest/services/Data/Transportation/MapServer/13)
  has four projections closer than the previous 47.46 m start gap.
  SW-33908, SW-33907 and SW-84243 (37.12, 37.28, 38.47 m) intersect OSM
  outline 715529182 and separately the city's [footprint](https://www.arcgis.com/home/item.html?id=3ca4a96b2f5847fdbac6568c6dc20ee3)
  181216. SW-33906 (42.35 m) does not; the
  [surface layer](https://gis.siouxfalls.gov/arcgis/rest/services/Data/Engineering/MapServer/6)
  shows driveway portions, not a continuous public walk. The park boundary
  is not an entrance. City of Sioux Falls, CC BY 4.0; city checks were
  offline comparisons only, not routing inputs.
- OSM extract 2026-12-18, (c) OpenStreetMap contributors, ODbL 1.0.
  Run node --import tsx --test tests/gapReview.test.ts tests/routeDisplay.test.ts
  and node --import tsx scripts/verify-walk-areas.ts dist/client.
  Projected road points are independent checks, not live provider responses.
  Keep the ADR-055 map-only and ADR-056 explicit meeting point limits.
