# ADR-044 | Public map delivery and privacy

2026-12-19. Supersedes ADR-023 for managed tiles and
automated health checks. No permission, account or legal sign-off is implied.

The [Mapbox Product Terms](https://www.mapbox.com/legal/product-terms)
(2026-10-20, sections 1.4, 1.9, 1.11, 2.7, 2.8 and 2.10) require review
against the account's order. Do not proxy tiles, store navigation results,
or run Mapbox health requests. Managed tiles go directly to Mapbox. Only a
separate URL-restricted, minimal-scope public browser credential may be
rendered. Test both entry points and the referrer policy through a real
human interaction. Requests from other origins must not receive a server
credential or fall back to an unauthorized proxy. Direct usage is outside
the Worker limiter and requires provider-side billing review. The browser
key is public; configuration checks do not verify its allowed URLs.

The account's web tile credential allows only the canonical HTTPS website.
For top-level browser navigation to the exhibition alias, the candidate
redirects the root to the canonical map without forwarding the query.
The custom domain, publication audience, alias, API endpoints and policy
page URLs are unchanged. Never extend the allowlist to a shared wildcard.

This v13 follow-up does not introduce a demo, 3D or navigation. It requires
a separate one-time decision before requesting browser geolocation and a
fresh planner on Reset to discard GPS, viewport, late responses and search
session state. The owner chose a free, ad-free, non-selling individual service.
Forwarded requests are answered privately by personal Gmail. Delete messages
and attachments within 30 days of resolution unless required by law; this
is a manual operator obligation, not an automatic Gmail retention rule.

The owner approved publication of the notices and limited patch on 2026-12-19.
Browser GPS does not initiate reverse geocoding. Search proximity is rounded
to two decimals. One-time GPS and explicit user-selected map pins remain
distinct. The private D1 service_events journal supplements platform logs
with at most 128 non-location operational events; it has no public reader.
Journal availability and alert delivery require separate production evidence.

The managed routing status is configuration-only. Live provider checks for
Mapbox remain unverified, not a success. Public availability and release
approval are separate. Do not mark privacy contact, legal approval or alert
delivery verified without evidence. Review the operator identity, laws,
notices and consents, provider agreements, retention, attribution, release
licenses and ability to respond privately. Do not reuse pending settings
to activate new data feeds. No routing policy, national coverage, billing,
or changes to core datasets are implied by this decision.
