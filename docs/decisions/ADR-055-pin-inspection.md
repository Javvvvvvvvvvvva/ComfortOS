# ADR-055: Last-resort inspection for unresolved walking points

Keep all ADR-047–054 routing, access, privacy and opt-in rules. A missing
connection remains unknown. Do not convert a facility address, area outline,
stair, mixed path, nearby fragment or water boundary into a target. The
existing 306 sample endpoint classifications must match v26 exactly.

An optional SHA-256 checked, shared file supplies inspection geometry only
when existing matches and references are empty. Do not send a user pin to
a third party. A regional or municipal read failure is not a reason to
substitute this data. Limit to one nearby window (40 m), original clipped
pieces within 120 m, and 90 days after the oldest source snapshot/retrieval.
Do not calculate a pin gap or generate Directions from these previews.
Show DC polygons with holes as filled surfaces, never connected lines.
Restrict the water reminder to conservative disks within Census polygons;
a bridge can be over water and absence of a reminder is not a clearance.
Visitor links require a unique reviewed name and nearby coordinate and
are not evidence of a gate. They expire independently after 90 days.
Only a user click opens an external page without a referrer.

Offline procedure, public landmark fixtures only:
- Compare the v26 tally, references and contextual evidence to isolate
  the 29 endpoints without evidence. Read only overlapping max-zoom
  Overture 2026-12-16.0 transportation PMTiles within 123 m half-width
  envelopes. Retain segments within 120 m in an external inventory:
  url, checked, output [{id: pair + ":" + end,code,x,y,rows:[{meta}]}].
  Source records are OSM, not independent votes. Use IDs to get OSM
  vertices, not tile geometry. No partial joining or approximate snap.
- Query TIGERweb Hydro/MapServer/1 by WGS84 multipoints (groups of six).
  Compare object ID sets with returnIdsOnly. Save each batch as
  {keys,checked,url,features}. Review updated sources and terms each run.
  Use the ADR-049 surveys and the HDOT 2022 sidewalk lines with matching
  IDs and source metadata. Recheck visitor pages and credits at refresh.
- node --import tsx scripts/build-inspection.ts ../transport27/inventory.json ../access20 ../hydro27 ../city21/layers
- node --import tsx scripts/verify-walk-areas.ts dist/client ../tally27.csv ../ref27.csv
- Check same-site files, all tests and two user-submitted live original-pin
  cases. No automated Directions traffic or storage of raw provider results.
