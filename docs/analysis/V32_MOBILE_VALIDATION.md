# Ahhway v32 | Two locations, one small screen

[Back to the portfolio](../../README.md) · [Open Ahhway](https://ahhway.com/) · [Earlier walking checks](V30_MOBILE_VALIDATION.md#original-pin-checks)

**20 December 2026 UTC · Seattle Central Library to Pike Place Market.** A controlled test placed the selected origin approximately 37 m from the first point of a walking route. The goal was to preserve both locations without drawing an unverified connection or hiding the green route under map credits.

## What changed

On narrow maps, v31 reserved a 44 px strip for credits. The logo and feedback link stay visible. The initial copyright links collapse after five seconds; the information button opens [map credits](../../components/MapCredits.tsx) over the controls instead of the route.

In v32, [the display rule](../../lib/map/routeDisplay.ts) uses projected screen distance. Below 23 CSS pixels the map draws a double ring at the walk start. Once grouped, the markers separate at 26 pixels to prevent flicker. The filled dot marks the walk start; the hollow ring marks the selected pin. Neither coordinate is changed. [Map integration](../../components/ComfortMap.tsx) · [Regression tests](../../tests/routeDisplay.test.ts)

<table>
  <tr>
    <td width="33%"><strong>Smallest screen</strong><br><sub>iPhone SE · 320 px</sub></td>
    <td width="33%"><strong>Credits open</strong><br><sub>iPhone 15 · 393 px</sub></td>
    <td width="33%"><strong>Adjust start</strong><br><sub>Pixel 7 · 412 px</sub></td>
  </tr>
  <tr>
    <td valign="top"><img src="../assets/v32/se-route.png" width="100%" alt="Grouped orange start with the green walk and red destination visible above the credits"></td>
    <td valign="top"><img src="../assets/v32/iphone-credits.png" width="100%" alt="Map credits sheet open below the walking map"></td>
    <td valign="top"><img src="../assets/v32/pixel-adjust.png" width="100%" alt="The start editor zooms to the walk start and the original pin without drawing a connector"></td>
  </tr>
</table>

## Browser checks

| Profile | Portrait viewport | Start separation in the editor | Result |
| :--- | ---: | ---: | :--- |
| iPhone SE · WebKit | 320 × 568 | 133 px | Grouped on overview, separate on edit |
| iPhone 15 · WebKit | 393 × 659 | 243 px | Grouped on overview, separate on edit |
| Pixel 5 · Chrome | 360 × 640 | 218 px | Grouped on overview, separate on edit |
| Pixel 7 · Chrome | 412 × 839 | 367 px | Grouped on overview, separate on edit |

All four profiles covered startup, route result, 2D view, open credits, details, landscape, start adjustment, cancellation, trip editing and reset. Pixel 7 also covered zoom in and out. The final 42 mobile captures had no overlap between the map credits and route markers. Nine desktop views were also checked. These counts describe screen states, not independent trips.

An initial Pixel capture caught the loading notice. The rerun waited for it to clear. A small wheel movement did not separate the markers. A separate test zooming around the start brought both points into view, 33.8 px apart, then grouped them again on zoom out.

[![Landscape layout with the walking map on the left and a route card on the right](../assets/v32/pixel-landscape.png)](../assets/v32/pixel-landscape.png)

## Source checks

These results describe the [v32 snapshot](https://github.com/Javvvvvvvvvvvva/ComfortOS/tree/a2cc9ae544d1237bc7404584ab339c4fbdd97d3d#verify-v32-without-live-provider-calls). The three lint findings below were resolved in [v33](../../README.md#verify-v33-without-live-provider-calls).

| Check | Result |
| :--- | :--- |
| TypeScript and automated tests | Passed, 396 tests, none skipped |
| Managed-map build and local Worker smoke | Passed with build-time source map warnings; zero live Mapbox probes |
| Offline walking files | 153 pairs, 306 pins in 51 jurisdictions; 50 optional targets, 256 unknown |
| ESLint | Two accessibility errors on the backdrop click handler and one image optimization warning in [MapCredits.tsx](../../components/MapCredits.tsx). The close button, Escape and focus return were exercised separately. |

## Capture conditions

The screenshots are browser captures of v32 with local test inputs, not physical device screenshots or live Directions responses. The map used open Seattle tiles and building geometry; the managed attribution controls remained visible. The 12-minute estimate comes from one OpenStreetMap walking route, about 961 m at 1.34 m/s. A test forecast supplied 52 °F and cloudy conditions. The offset was deliberate, not a measurement of provider accuracy or a verified entrance.

For a manual check with your own providers, choose two public places. If the returned walk starts away from your pin, zoom around the start or select **Adjust start**. Verify that **Cancel** preserves the walk and **Reset trip** removes the markers. A live route need not reproduce the example gap.

Physical iPhone and Android devices, GPS, native apps, live provider availability and pedestrian access were outside this test. No private route data or provider responses are included.

**Capture data:** [OpenFreeMap](https://openfreemap.org/) · © [OpenMapTiles](https://openmaptiles.org/) · © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). [Production sources](https://ahhway.com/data-sources)
