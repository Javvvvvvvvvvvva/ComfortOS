# ADR-045: Optional, read-only building view

2026-12-19 (Central). The public walk planner can show Overture footprints
with their normalized heights using a lazy Three.js layer in MapLibre. It
is independent of the provider raster, navigation geometry and evaluation.
Route selection and timing never use the simplified display mesh.

The public initial view is a compact derivative of the active 2026-08-19.0
release. It uses the existing initial map center. Update the versioned asset
and its reference with the next dataset promotion. Credit OpenStreetMap
contributors and Overture Maps Foundation under ODbL; see /data-sources.

Map queries use a rounded center on a 0.005 degree grid, only at street scale,
after movement stops. The coarse cell can still reveal a location. The
server chooses a fixed envelope and enforces 12 requests/minute per client;
this is not a billing cap. Six public cells are cached in memory for up to
15 minutes; four in the current planner until Reset. Do not log coordinates.
On route comparison, reuse the existing provider data without a second
lookup. Omit absent heights and invalid geometry, distinguish floor estimates,
and limit work to 1,200 polygons and 24,000 vertices per view. Dense views
may be partial. No geometry is a claim about walkability or shade.

The walking line and its halo render after the 3D layer. No WebGL animation
loop runs on a stationary map. Constrained devices, reduced motion and data
saver default to flat; unavailable geometry or renderer errors leave the
street map and routing usable. The flat map itself still requires WebGL2.

Recheck with npm test, the built Worker smoke test, then a small read-only
public point sample via node --import tsx scripts/check-map-buildings.ts MN
(or --all for 51 building requests). Never use synthetic Mapbox requests.
The sample verifies data eligibility, not continuous height coverage.
