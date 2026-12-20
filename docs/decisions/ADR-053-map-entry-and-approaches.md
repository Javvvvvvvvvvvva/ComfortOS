# ADR-053: Canonical map, approach selection and NWS latency

Keep the exhibition URL and the canonical tile origin. For the exhibition
root only, use a fixed document redirect and a browser fallback before map
startup. An embedded page can present a direct link. No query, fragment,
tile proxy, authorization change, or new domain. Test the fixed URL with
the built Worker and a local pair of substitute addresses. Public browser
verification still requires a successful publication.

Preserve ADRs 046-052. The supplemental OSM bundles can distinguish a sidewalk
terminating at a single mapped main door from a public entrance. No new door
access or hours are assumed. A different kind of target is an interior point
of a separately mapped pedestrian way in a pedestrian area, between shared
pedestrian nodes. The area outline is never a target. This is not a sidewalk
or a guarantee that the original pin is accessible. Use the same age, opt-in,
competitor and obstruction rules. Fail closed on missing evidence. Rebuild
with the ADR-050 command. Check both endpoint categories in the national audit.

For explicit choices only, also compare existing complete route options against
the requested targets, with the same minimum total improvement and no regression
at either original pin or either selected point. Keep the default environmental
ranking untouched. Show misses over 3 m even with small original offsets.

Both server entry points reuse rounded NWS data for at most five minutes on
a warm worker. After the initial valid walk, overlap the weather lookup with
candidate generation; elapsed stages are not additive. For alerts and shared
point metadata, retry one transient failure within the original 3.5 s deadline,
not denied, rate-limited or Retry-After responses. Missing weather never
becomes a current observation. Refresh partial bundles after one minute.
No new provider, stored trip, background location or automatic Directions call.
