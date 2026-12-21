# Ahhway v30 | Mobile web checks

[Back to the case study](../../README.md) · [Open the public app](https://ahhway.com/)

**20 December 2026 UTC** · v30 · The browser checks used a separate build of the [v30 source](https://github.com/Javvvvvvvvvvvva/ComfortOS/tree/f83cc265eaf13d2a38b4bffb880361e95549f275). Type checking, lint, all 393 tests, the build, worker smoke test and offline walking data checks were repeated on the public source checkout. See the [v32 report](V32_MOBILE_VALIDATION.md) for the current release.

## Browser results

The interactive checks used the actual web entry page in clean browser contexts on macOS. Mobile profiles supplied a mobile user agent, CSS viewport and touch input at 2x capture scale. These are **browser tests**, not physical phone, iOS Simulator, Android Emulator or native app runs.

| Browser profile | Portrait / landscape (CSS px) | Result |
| :--- | :--- | :--- |
| iPhone 15 · WebKit | 393 × 659 / 659 × 393 | Two pins, route, 3D and 2D views, explanation and reset passed. |
| iPhone SE · WebKit | 320 × 568 / 568 × 320 | Same flow passed. Full extent prompted zoom for 3D. Buildings appeared after keyboard zoom. |
| Pixel 7 · Chrome | 412 × 839 / 839 × 412 | Same flow passed. Landscape switched to a side panel. |
| Desktop · Chrome | 1440 × 880 | Route, both map modes, explanation and reset passed. |

No horizontal page overflow in the sampled states. The smallest phone truncates the card summary in portrait. In short landscape views, the map shrinks and details may require scrolling. The SE profile hides the on-map zoom buttons. A double-tap attempt selected a point rather than proving touch zoom; reverse lookup was unavailable in that fixture. Pinch zoom is unverified.

[![Pixel 7 landscape browser profile with map and route information side by side](../assets/v30/extra-pixel-wide.png)](../assets/v30/extra-pixel-wide.png)

<details>
<summary>Small-screen detail: iPhone SE profile after keyboard zoom</summary>
<br>
<img src="../assets/v30/extra-small-zoom.png" width="320" alt="Close-up of 3D buildings around the green route in the iPhone SE browser profile">
</details>

## What was tested

1. Start with a clean session. Cancel the location dialog, then simulate denial of a one-time request. No location call occurred before consent. Manual search remained usable.
2. Select Seattle Central Library and Pike Place Market from the test search results. Activate **Find the nicer way**. Check the walking and comparison responses, map canvas, two markers, route line and single fastest card.
3. Switch map modes, expand **Why this one?**, resize to landscape, rotate back and choose **Change** then **Reset trip**. Confirm the search field is clear and the previous result is gone.
4. Check the offline page after an online visit. Chrome's Pixel profile displayed **You are between signals.** on offline refresh. WebKit's offline switch produced a transport error; a separate iPhone 15 run shut down the local origin instead and verified the service worker served the same offline message. This is not offline routing.

The separate v30 build passed `npm run typecheck`, `npm run lint`, `npm run build` and **393/393** tests via `npm test`. The build emitted source-map warnings. Browser automation used Playwright 1.59.1 with WebKit build 2251 and Playwright 1.62.1 with Chrome 159. These checks did not exercise the production host or confirm live provider availability.

## Capture method

- **Unmodified v30 UI**, compiled with the supported custom basemap option. The screenshots are browser captures, not design mockups. Local test adapters supplied the search choices, route, forecast and map data. The app's walking and comparison handlers ran locally.
- **Open geometry:** Seattle map and building shapes rendered locally from [OpenFreeMap](https://openfreemap.org/quick_start/) vector tiles (20261214_190122_pt), © [OpenMapTiles](https://openmaptiles.org/), data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Building heights are for illustration, not surveyed measurements.
- **One comparison input:** a walk computed from the OpenStreetMap pedestrian network, about 961 m at 1.34 m/s. The displayed 12 minutes is an estimate, not a live Mapbox result. No second path was supplied to force a comparison.
- **Controlled forecast:** cloudy, 52 °F, southerly wind at 6 mph, 65% relative humidity. No overhead cover feed. The shade, comfort and confidence values illustrate the interface, not current conditions or verified sidewalk exposure.

The temporary screenshot harness is not part of the application. To manually exercise the public flow, follow steps 1–3 using public places. On the live site, search results, available alternatives, map style, forecast and times may differ.

## Original pin checks

A **separate, earlier user-initiated** v30 check used live Mapbox walking responses through the local app. Each case received seven HTTP 200 responses across baseline routing and comparison. The start gaps were unchanged from v29. The UI warned about approximately 47 m in both cases. No Directions calls were made by the automated screenshot suite.

| Public test pair | Start / end gap | Hypothetical straight connector overlap |
| :--- | ---: | ---: |
| Maui Arts & Cultural Center to Queen Ka'ahumanu Center | 46.50 / 6.81 m | 13.34 m · [OSM footprint 192796207](https://www.openstreetmap.org/way/192796207) |
| Falls Park test pin to Washington Pavilion | 47.46 / 1.78 m | 16.27 m · [OSM footprint 715529182](https://www.openstreetmap.org/way/715529182) |

The gaps compare selected pins with returned walking endpoints. The overlap checks a hypothetical straight segment against mapped geometry. Neither is GPS error, a survey of access, or proof that someone can or cannot walk through a building. No raw provider responses are included here.

## Still unverified

- Physical iPhone Safari and Android Chrome, including hardware graphics, keyboard and safe areas.
- Home-screen installation, standalone relaunch, actual OS location prompts, GPS accuracy and touch pinch zoom.
- Real street conditions, step-free access, entrance opening hours and sidewalk-specific shade.

[Product overview](../../README.md) · [Public data sources](https://ahhway.com/data-sources)
