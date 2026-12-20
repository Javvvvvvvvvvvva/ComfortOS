# ADR-054: Optional path between junctions and door inspection

Retain ADRs 047–053: original pin by default, local surveys first, digest-checked
regional bundle and snapshot checks, no additional live lookup. The path
supplement is SHA-256 bound to the base index and uses the same OSM data
and downloadable ODbL terms. No new trip data or provider cache.

Where the prior sidewalk graph has no witness, a path-only choice may be
offered in the interior of an unbroken ground-level footway between two
junctions. Each needs at least three distinct adjacent node IDs after
filtering. Skip loops, access restrictions, shared road transitions, gaps,
ambiguous projections, intersections with obstacles and the first and last
3 m around junctions. Keep the 120 m section budget, 3–35 m pin range,
explicit selection and 3 m off-target warning. This is not a sidewalk,
a route to the pin, evidence of legal access, a closure check or a claim
that the routing graph reaches it. No national availability claim.

Inspecting a pin may show mapped main or generic doors of its single
eligible footprint within 35 m. Never turn one into a new door target.
When possible, show the shortest mapped trace to an indexed sidewalk
(up to 120 m along shared nodes, not across walls or via stairs). Flag
branching steps. With multiple doors, display all eligible markers and
omit the individual offsets. Even for one door the straight pin offset
and door-to-sidewalk trace are distinct, not added walk time.

If the original 65 m inspection is empty, other ground-level mapped paths
may be shown as shared-path context. For a matched regional supplement
only, allow a last, separately labelled inspection out to 120 m. No extra
requests, municipal overrides, outer federal lines, numeric route gaps
or optional targets from the extended area or shared paths.

Rebuild and audit with ADR-050. In the tally UNKNOWN still means no
selectable option. References CSV excludes context-only rows; mapped-doors
and wider diagnostics overlap other counts. Compare against previous tally
and test both changed destinations via human-submitted Directions, never
by sending the bulk suite. Map fit is not an on-site access inspection.
