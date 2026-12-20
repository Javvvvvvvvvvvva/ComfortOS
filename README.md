<p align="center">
  <a href="https://ahhway.com/"><img src="public/brand/ahhway-mark.png" width="80" height="80" alt="Ahhway home"></a>
</p>
<h1 align="center">Ahhway</h1>
<p align="center">
  <strong>Take the nicer walk.</strong><br>
  A walking planner that weighs a few extra minutes against sun, rain, wind and cold.
</p>
<p align="center">
  <a href="https://ahhway.com/"><strong>Open Ahhway</strong></a> &nbsp; · &nbsp;
  <a href="#one-walk-four-departure-times">Routing case study</a> &nbsp; · &nbsp;
  <a href="docs/analysis/V30_MOBILE_VALIDATION.md">Mobile tests</a> &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a>
</p>

[![Ahhway v30: a green walk from Seattle Central Library to Pike Place Market on a 3D street map, with route details and uncertainty in a side panel](docs/assets/v30/desktop-return.png)](https://ahhway.com/)

*Seattle Central Library to Pike Place Market · v30 web app · Controlled local capture with open map data and a test forecast. The live map, weather and route can differ.*

**Designed and built by [@Javvvvvvvvvvvva](https://github.com/Javvvvvvvvvvvva).** I started Ahhway with a question: would I walk one block farther to spend less time in the sun? I built the map interface, the route comparison engine and the pipeline that makes building geometry usable during a search.

**Ahhway** is the public web app. **ComfortOS** is the engine and the name of this repository. This is the **v30 source**, including the web app, routing and weather services, 3D map, public walking datasets, build tools and tests. Production credentials and private infrastructure are not included.

## One walk, four departure times

**Phoenix · Arizona Center to Heritage Square.** The endpoints stayed fixed. I changed the departure conditions and compared the fastest path with a detour. The afternoon result was worth showing. By late day, the fastest walk already offered the same modeled shade.

| Controlled scenario | Fastest route in shade | Selected route in shade | Choice |
| :--- | ---: | ---: | :--- |
| Extreme afternoon heat | 0.0% | **35.5%** | Alternate corridor |
| Hot afternoon | 0.0% | **35.7%** | Alternate corridor |
| Late day | 47.1% | 47.1% | Fastest |
| Night | No direct sun | No direct sun | Fastest |

These are **route-line estimates** from an earlier [three-city routing benchmark, §16](docs/analysis/STAGE_9_6_MANAGED_ROUTING_VALIDATION.md), not measured shade on a specific sidewalk. For the benchmark's subsequent wind-unit correction, see the [readiness audit](docs/analysis/STAGE_10_MVP_READINESS_AUDIT.md).

## On a phone

The map stays visible while you inspect the recommendation. Tap **Why this one?** to see the evidence behind it. In this Seattle run, only one candidate could be evaluated, so Ahhway kept the fastest walk.

<table>
  <tr>
    <td width="33%" valign="top"><strong>01 · See the route</strong><br><sub>iPhone 15 profile · WebKit</sub></td>
    <td width="33%" valign="top"><strong>02 · Switch to 2D</strong><br><sub>Pixel 7 profile · Chrome</sub></td>
    <td width="33%" valign="top"><strong>03 · Check the evidence</strong><br><sub>Pixel 7 profile · Chrome</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="docs/assets/v30/iphone-route.png" width="100%" alt="Seattle route on a tilted map with both endpoint markers and a 12-minute walking card"></td>
    <td valign="top"><img src="docs/assets/v30/pixel-flat.png" width="100%" alt="The same Seattle walking route in a flat street view"></td>
    <td valign="top"><img src="docs/assets/v30/pixel-why.png" width="100%" alt="Expanded explanation showing heat, rain, model confidence and unknown sidewalk shade"></td>
  </tr>
</table>

**Try it:** open [ahhway.com](https://ahhway.com/), search for two public places and select **Find the nicer way**. Location access is optional. Ahhway is a pre-walk planner, not a background navigation service.

[Mobile validation and landscape screenshots](docs/analysis/V30_MOBILE_VALIDATION.md) · Captured in browser profiles, not on physical phones.

## The 47 meters I left off the map

A place pin can sit inside a building while walking directions begin at a nearby street. Drawing a straight line to close that gap would make the route look complete. In two v30 tests, that line would have crossed a mapped building footprint.

| Original pin test | Pin to route start | Route end to pin | Straight connector inside mapped footprint |
| :--- | ---: | ---: | ---: |
| Kahului, Hawaii | 46.50 m | 6.81 m | 13.34 m |
| Sioux Falls, South Dakota | 47.46 m | 1.78 m | 16.27 m |

The live routing responses did **not** shrink those gaps. I kept the selected pin distinct from the walking endpoint and showed a warning instead. A footprint intersection is a reason to question a connection, not proof that an entrance is blocked. [Test method and limits](docs/analysis/V30_MOBILE_VALIDATION.md#original-pin-checks)

## How the engine decides

| Step | Engineering decision | Read the code |
| :--- | :--- | :--- |
| Find walks | Normalize provider responses and retain the fastest candidate as a baseline. | [Routing adapters](lib/routing/) |
| Model exposure | Combine walking time, sun position, building geometry and weather along each path. | [Environmental models](lib/environment/) |
| Measure uncertainty | Track completeness and confidence separately. Missing data cannot earn a perfect score. | [Comfort engine](lib/comfort/comfortEngine.ts) |
| Choose a route | Compare accumulated exposure cost, then check the detour policy. Keep the fastest route when evidence is insufficient. | [Selector](lib/comfort-routing/selector.ts) · [Policy](lib/comfort-routing/policy.ts) |
| Explain the choice | Keep estimates and limitations visible alongside travel time. | [Explanations](lib/comfort-routing/explanations.ts) · [UI](components/) |

**Stack:** TypeScript, React, MapLibre GL, Three.js, Mapbox Walking, National Weather Service, Turf, SunCalc, Overture Maps and Cloudflare R2.

### What I measured

| Evidence | Result | Scope |
| :--- | :--- | :--- |
| [Managed walking benchmark](docs/analysis/STAGE_9_6_MANAGED_ROUTING_VALIDATION.md) | **272 / 272** comparisons completed | Phoenix, Seattle and Minneapolis; routing completion, not recommendation accuracy |
| [Building archive](docs/analysis/STAGE_11_NATIONWIDE_DATA_ACTIVATION.md) | **186,043,651** building features in **20,758** partitions | Manifests for 50 states and DC; not proof of sidewalk coverage |
| [v30 release checks](docs/analysis/V30_MOBILE_VALIDATION.md) | **393 / 393** automated tests passed | Public source checkout, plus browser checks on a separate v30 build for three mobile profiles |

A forecast cannot confirm ice, snow clearance or whether a covered path is open. Building shadows do not establish which side of the street someone will walk on. Ahhway estimates comfort, not safety or accessibility.

## Run locally

Use Node.js **22.13+** and npm. The managed providers and national building archive are separate services, not bundled demo data.

```bash
git clone https://github.com/Javvvvvvvvvvvva/ComfortOS.git
cd ComfortOS
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Configure your own providers using [.env.example](.env.example) before using live search, routing or weather. Keep private credentials on the server. For managed maps, use a separate, origin-restricted public browser token. Never commit your local settings.

### Verify v30 without live provider calls

From a fresh checkout with dependencies installed, run:

```bash
npm run typecheck
npm run lint
npm test
npm run release:audit-secrets
npm run build
node --import tsx scripts/smoke-built-worker.mjs
node --import tsx scripts/verify-walk-areas.ts dist/client
```

The worker check uses test providers. The walking data check reads the bundled files for 153 public route pairs across 51 jurisdictions. In the release run, 50 of 306 pins had an optional nearby target and 256 remained unknown. A target is not a verified entrance. See [how v30 checks gaps](docs/decisions/ADR-058-original-gap-review.md).

[Architecture](docs/architecture/ARCHITECTURE_SPEC_V1.md) · [Design](docs/design/DESIGN_GUIDELINES.md) · [Decision records](docs/decisions/README.md) · [Why a PWA](docs/decisions/ADR-036-pwa-first-public-release.md) · [Tests](tests/)

---

**Capture credits:** [OpenFreeMap](https://openfreemap.org/) · © [OpenMapTiles](https://openmaptiles.org/) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The local gallery uses a custom basemap. See [live data sources](https://ahhway.com/data-sources), [coverage](https://ahhway.com/coverage) and [privacy](https://ahhway.com/privacy) for the public app.
