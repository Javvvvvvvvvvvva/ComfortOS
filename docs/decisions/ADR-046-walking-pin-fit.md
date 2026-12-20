# ADR-046: Walking route endpoints and pin edits

The first and last points of a returned walk are not necessarily the user's
pins. Keep the provider geometry, times, environmental analysis and ranking
intact. Do not draw or time an unverified straight-line connection.

Use the unrounded great-circle distances between each pin and its matching
endpoint, not distance to the middle of the line. If either gap on the
recommended walk is at least 5 m, surface at most one complete walk from the
same request that reduces the sum by at least 5 m, worsens neither endpoint
and passes the existing detour limits. Prefer a smaller worst gap, then time
for ties. These are presentation thresholds, not access guarantees.

An otherwise duplicate walk can differ at its endpoints. Preserve it only
as an optional pinAlternative outside the ranked candidates, explicitly
without assessed comfort. No additional provider queries or analysis slots.
Never splice routes, force radiuses or substitute a POI for a dropped pin.

Editing a pin is a change of meeting point, not a reduction against an
unchanged target. Zoom to the original pin and the walk endpoint in a flat
view. Draft points stay in the current planner. A user can tap the map or
choose the displayed endpoint. Only explicit Update route submits the
changes. Cancel or a failed request preserves the previous walk. On success
show the last change separately, recalculate both gaps and restore the map
preference. Do not write selected locations or provider results to the log.
