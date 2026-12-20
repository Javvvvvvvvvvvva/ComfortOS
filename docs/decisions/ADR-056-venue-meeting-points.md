# ADR-056: Explicit starts by venue entrances

These two reviewed places are alternative meeting locations, not projections
onto a path. They can be farther than 35 m away. Keep ADR-046 through 055
unchanged for automatic matching. Do not add these locations to the 306-pin
sidewalk or confirmed door totals. Require a named search result, unique
normalized name, local distance cap, review within 90 days, original pin
retained, no existing option or water warning, and explicit opt-in. Do not
silently substitute the original if a selected location expires. The map
preview does not request Directions. Weather follows a selected meeting point.
Both routing requests share the submitted start; compare returned endpoints
to both references. A miss over 3 m stays off target. Do not time a connector.

Reviewed 2026-12-20 UTC, config/data-regions/venue-starts.json:

- [MACC](https://mauiarts.org/site-map): main gates beside the box office,
  distinct from gallery entry and private service drive. Approximate point
  on the outdoor pavement in front of the canopy, not inside the venue or
  in the parking aisle. Cross-check [Maui County, EagleView 2023](https://www.arcgis.com/home/item.html?id=6a51197f7a1945acb0b2a71e95b3426d)
  Web Mercator tile z21 x137008 y924071, near pixel (176,91). No imagery
  redistributed. No mapped door or connected sidewalk here in the dated
  OSM extract. Never use the county roof footprint layer for navigation.
- [City park layers](https://gis.siouxfalls.gov/arcgis/rest/services/Data/Park/MapServer):
  Falls Park P402 polygon 95 (8), west entrance signs 52993/52994 (3).
  Neither sign nor the park centroid is a target. The original test pin
  is outside the park, around 145 m from its boundary. Use the south-side
  [Sioux Falls sidewalk](https://gis.siouxfalls.gov/arcgis/rest/services/Data/Transportation/MapServer/13)
  SW-45995 endpoint shared with SW-45592/45593 ramps, rounded to 6 decimals
  (City of Sioux Falls, CC BY 4.0). OSM 577223966 meets foot-permitted
  shared ways 119403309/577223961 within 1 m. Not a visitor center door.
  Do not infer a crossing from the old pin across the railway.

Recheck official records, coordinate, source terms and public attribution
before refreshing. Verify via tests/venueStart.test.ts and the national
audit. Use human requests only for live routes; no saved provider responses.
