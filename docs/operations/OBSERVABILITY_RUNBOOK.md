# ComfortOS Observability Runbook

Updated: 2026-12-19 (v16). Owner: Ahhway individual operator.

## Runtime Contract

ComfortOS emits one-line JSON server events with service, environment, release, request ID,
provider mode, bounded latency, success state, and non-location counts. The sanitizer rejects
credentials, authorization values, cookies, precise coordinates, origins, and destinations.

Production configuration must set:

```dotenv
COMFORTOS_ENVIRONMENT=production
APP_VERSION=<immutable-release-id>
OBSERVABILITY_PROVIDER=<platform-log-and-metrics-provider>
OBSERVABILITY_ALERTS_CONFIGURED=true
```

`OBSERVABILITY_ALERTS_CONFIGURED=true` is release evidence, not a feature flag. Set it only
after the dashboards, destinations, and incident owner below have been verified.

Public geocoding, weather, walking, and Comfort endpoints enforce atomic D1 fixed-window
limits at the Worker entry point and retain the in-process limiter as defense in depth. The
D1 key contains a salted hash rather than the raw client address. Production readiness
requires the `cloudflare-d1` provider, its hosted secret, and a live response-header probe.

## Private diagnostic journal

If the hosted log viewer is missing samples, inspect only the service_events
table through owner-authorized Sites database tools. This is an independent
bounded journal, not a public endpoint. Read all pages (25 per page; up to
128 entries), sort by occurred_ms and match the server-issued trace to the
response's X-Request-Id only in memory. No user hash or location is needed.
Export only aggregate measurements. No matches, a full time window that
extends beyond the oldest of 128 entries, or incomplete pages are not
evidence of recovery. An idle site can retain entries until displaced.

For weather, fastest_route and comfort_route, separate validation, no-route
and throttled outcomes from upstream failures. Do not count readiness or
live_health as user traffic. Provider rejections on a single comparison are
not separate app failures. Null measurements are unknown. Cross-check against
platform logs when available; do not sum the same request twice. Timings
stop at the response headers; the journal write runs after the response.
On journal errors, the original response is preserved and the platform
receives a bounded journal_write_failed event. If the database itself is
down, use external availability checks and never declare the journal healthy.

## Required Signals

| Signal | Source event or endpoint | Initial alert |
| --- | --- | --- |
| Fastest routing failures | `fastest_route_failed` | >5% over 5 minutes |
| Managed routing authorization | routing failure category | any sustained 401/403 |
| Routing quota/rate limit | routing failure category | any 429 burst; provider quota at 80% |
| Comfort failures | `comfort_route_failed` | >5% over 10 minutes |
| Comfort timeout | client timeout event / total latency | >2% over 10 minutes |
| Comfort p95 latency | `comfort_route_complete.latencyMs` | >10 seconds over 15 minutes |
| Weather failures | `weather_failed` | >10% over 10 minutes |
| Building service | `/api/health/live` and service `/health` | two consecutive failures |
| Covered-feature service | `/api/health/live` when required | one failed release probe |
| Basemap | direct browser and provider dashboard | operator verifies allowed origins, status and usage |
| Edge rate limiting | D1 errors and response headers | any sustained fail-closed 503 burst |
| Full readiness | `/api/health` | any production `not-ready` after deploy |

Tune thresholds only from measured beta traffic. Do not remove alerts merely to make a release
gate pass.

## Dashboards

For the private journal, pass a complete, trace-deduplicated read with identifiers
removed as JSON lines on stdin to `node --import tsx scripts/service-summary.mjs`.
Keep the input in memory only. Discard the result if pagination failed or a request
was double counted. The three hour views separate traffic from the short alert windows.
No precise location, region, climate or search labels are retained in the journal;
these dimensions are unavailable there. Existing provider dashboards remain separate.
Hourly checks are sampled; short incidents between checks can be missed. A truncated
window, missing service, expired sample or null flag cannot establish recovery.

In sites-journal-hourly mode, two latest successful weather responses within 10 minutes
with observation_fresh=0 indicate delayed observations. A most recent explicit
alerts_available=0 indicates loss of advisory coverage, not clear weather. Recheck
before notifying the owner, and require an explicit new positive sample on the same
signal to close it. Never simulate an outage in production or mail a visitor.

Maintain separate Fastest and Comfort views. At minimum, chart request count, success rate,
p50/p95/max latency, provider mode, candidate count, managed routing request count, limited-data
rate, building region, and selected climate context. Do not add raw query text or coordinates as
labels, dimensions, breadcrumbs, or log fields.

## Public Availability Smoke

The GitHub public workflow is paused. Do not dispatch the legacy version. The
candidate's `npm run smoke:public` checks the home page, manifest, service worker,
51 unique jurisdictions including DC, and configuration-only readiness without
provider traffic. A release hold exits nonzero even if availability is intact.

The separate hourly owner watch is sampling, not continuous error monitoring.
Send no new synthetic Directions, search or tile probes. Use owner-only alerts,
deduplicate on the affected service and verify recovery with fresh positive
evidence for the same service. Verify Gmail delivery independently of job status.
Compare direct tile activity to the provider dashboard, not edge counters.
For one environment/release, provide redacted JSON lines to
`npm run --silent check:alerts`. Exit 1 means warnings, 2 means invalid or
insufficient samples and 0 requires samples for all three services. Missing
data or a late sample cannot resolve an incident. Count upstream 401/403
and 429 bursts separately by meter; do not add them to route failure counts.

For the new candidate, match the server-generated X-Request-Id of a no-store
GET /api/health to one readiness_checked event in the same release, status
and time window. Compare in memory, retain only totals. The published v13 has no
such heartbeat. A match verifies that path to the log sink only; it does not
verify provider traffic, alert delivery, or readiness. A missing, stale,
truncated or mismatched sample is inconclusive. Do not page on the established
pre-approval 503 or count heartbeats in business-traffic success rates.

PRIVACY_INBOX_VERIFIED enables the public forwarding address only after a
real external message arrives. PRIVACY_REPLY_VERIFIED requires confirmation
from the other mailbox, not Gmail's Sent label. Neither setting authorizes
LEGAL_REVIEW_APPROVED or an unapproved change to the sender's identity.

A failed workflow is an availability signal, not a replacement for centralized runtime error
monitoring. Keep `OBSERVABILITY_ALERTS_CONFIGURED=false` until server-event dashboards, alert
delivery, and an incident owner have separate production evidence.

## Release Verification

1. Deploy the release to staging with an immutable `APP_VERSION`.
2. Confirm `/api/health` is ready for the declared capability profile.
3. Run `npm run smoke:worker` after the managed build. Protected live checks can
   verify NWS, buildings and optional cover. A null managed check returns
   unverified, not proof of an outage or of recovery. Require separate
   human-initiated routing, search and tile evidence for the approved origins.
4. Generate one synthetic provider failure and one Comfort timeout alert.
5. Confirm the alert reaches the monitored destination and names the incident owner.
6. Inspect raw events to ensure no token, query, address, or precise coordinate appears.
7. Record dashboard and alert evidence in the release checklist.

## Incident Priorities

- P0: credential exposure, incorrect cross-region data, or a route presented from fabricated
  environmental input.
- P1: Fastest unavailable, official alerts suppressed, widespread basemap failure, or required
  capability service unavailable.
- P2: Comfort analysis degradation while Fastest remains available and the UI reports limited
  data honestly.

When a capability service is unreliable, disable its claim and preserve Fastest rather than
silently substituting public demos, fixtures, or another region's data.
