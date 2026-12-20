# ADR-057: Compare a walkway preference without relocating the origin

For enhanced requests without via points, use the existing supplemental
alternatives request to try a walkway preference when the first walking
endpoint misses the requested start by more than 35 m. This threshold matches
the normal access search window; it does not establish public access. The
[Directions preference](https://docs.mapbox.com/api/navigation/directions/)
does not guarantee a different snap. Do not force radiuses, query twice,
change either input or override an explicit operator preference.

This trades the ordinary supplemental alternatives for a pin-only comparison
on affected Mapbox requests. The first walk and normal corridor attempts are
unchanged. Keep this pool out of environmental ranking. Check at least 5 m
start improvement and no end regression against the first walk, then apply
ADR-046 against the recommended walk. A more distant end, a failed request,
an excessive detour or unchanged endpoints is not a reason to retry.
Equal duration and distance alone do not establish equal endpoints.

Do not count an ADR-056 meeting point as an improvement to the original pin.
Report the remaining straight-line distance separately; omit unverified
connectors from the line and travel time. Keep provider geometry transient.
Use simulated responses for automation and real human submissions only for
live validation. Do not infer physical accuracy from an endpoint offset.
