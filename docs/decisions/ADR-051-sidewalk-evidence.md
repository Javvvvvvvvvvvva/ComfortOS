# ADR-051: Optional sidewalk evidence after unresolved matches

Keep the earlier choices and municipal survey windows authoritative. For
remaining misses only, use additional topology from the same signed-off OSM
snapshot. No new data service, per-pin lookup, extra route, or ranking change.
The ADR-050 build, digest checks, expiry and ODbL downloads still apply.

- Two ambiguous sidewalk projections may identify a nearby mapped corner.
  Never turn their common vertex into a target: a live validation missed
  the selected corner beyond the off-target threshold. Require every
  competitor there, within 10 m of its projection and less than 4 m farther
  than the nearest projection. Never join ways just because they touch.
- A detached tagged sidewalk needs a clean shared-node leg to a previously
  indexed sidewalk through one mapped marked/signal crossing on a road.
  Reject conflicting roads, private or grade-separated links, and loop
  ambiguity. Never put an endpoint at the crossing or prescribe that leg.
- Keep the 3 to 35 m target window, obstacle and competing-line checks,
  explicit opt-in, off-target warnings, and original pin gap reporting.
  Nearby lines and a single generic entrance on a qualifying footprint
  are context only. A mapped connection is not confirmation of access.
- Inspecting a pin moves the map without changing the pin or requesting
  directions. Do not add the gap to walking time or infer a path across it.

Run the ADR-050 checks plus tests/sidewalkRecovery.test.ts. Separate
in-memory request construction from user-initiated live validation. Do not
send the reference suite to the navigation provider or retain responses.
