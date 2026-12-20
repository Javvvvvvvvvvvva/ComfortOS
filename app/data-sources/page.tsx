import type { Metadata } from "next";
import { PolicyPage, PolicySection } from "@/components/PolicyPage";
import { ENGINE_NAME, PUBLIC_PRODUCT_NAME } from "@/lib/brand";
import { getActiveEnvironmentRelease } from "@/lib/regions/usStates";
import sources from "@/config/data-regions/local-sidewalks.json";
import local from "@/config/data-regions/local-download.json";
import parks from "@/config/data-regions/park-trails.json";
import references from "@/config/data-regions/walk-references.json";
import inspection from "@/config/data-regions/inspection.json";

export const metadata: Metadata = {
  title: `Data Sources | ${PUBLIC_PRODUCT_NAME}`,
  description: `Data sources and model boundaries used by ${PUBLIC_PRODUCT_NAME}.`,
};

export default function DataSourcesPage() {
  const release = getActiveEnvironmentRelease();
  return (
    <PolicyPage
      eyebrow="Data attribution"
      updated="December 20, 2026"
      title="What powers each route comparison"
      summary={`${PUBLIC_PRODUCT_NAME} keeps provider data behind normalized interfaces and distinguishes observations from deterministic exposure estimates.`}
    >
      <PolicySection title="Maps, places, and routes">
        <p>
          Mapbox supplies managed place search, walking route candidates, and web map tiles.
          See <a href="https://www.mapbox.com/about/maps/">Mapbox</a> and{" "}
          <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors (ODbL)</a>.
          See our <a href="/privacy">privacy notice</a> for details on map requests.
        </p>
        <p>
          Optional walking points use public map extracts near selected landmarks in all 50 states
          and D.C., plus a downtown Minneapolis December 19, 2026{" "}
          <a href="https://download.geofabrik.de/north-america/us/minnesota.html">Geofabrik</a> extract,
          © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.
          The <a href="/walk-access-20261219.json" download>derived street index</a> is available under{" "}
          <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>.
          See the <a href="/walk-areas/catalog.json">dated coverage catalog</a> and{" "}
          <a href="/coverage">regional files</a> from <a href="https://ovp.dresel.systems/">Dresel Overpass</a>.
          Matching runs on your device. Selected points go to Mapbox for routing.
          A selectable main entrance has a footpath to a sidewalk. A sidewalk alone has no confirmed
          door connection. A sidewalk junction is the sidewalk end of a mapped path from a door.
          A sidewalk beside a main door ends at the same mapped point, not inside the building.
          None verifies permission, opening hours, step-free access or the
          route taken. A route more than 3 m from a target is marked off target.
        </p>
      </PolicySection>
      <PolicySection title="Optional meeting points">
        <p id="meeting-points">
          Choosing one changes the start of your walk. The original pin stays visible.
          Distances to pins and meeting points are straight lines, not a route between them.
          Opening hours, the exact gate, and access from your pin are unverified.
        </p>
        <p>
          Maui Arts &amp; Cultural Center: approximate outdoor walk by the box office,
          based on the <a href="https://mauiarts.org/site-map" rel="noreferrer">venue diagram</a> and
          {" "}<a href="https://www.arcgis.com/home/item.html?id=6a51197f7a1945acb0b2a71e95b3426d" rel="noreferrer">
            Maui County imagery (EagleView, 2023)</a>. Not a surveyed door or mapped sidewalk connection.
        </p>
        <p>
          Falls Park: west entrance sidewalk on the south side of the drive.
          City of Sioux Falls <a href="#walk-d0aaec3">Sidewalks</a> (SW-45995, rounded endpoint,
          {" "}<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>),
          checked against the <a href="https://gis.siouxfalls.gov/arcgis/rest/services/Data/Park/MapServer" rel="noreferrer">
            city park map</a>. A shared trail meets the sidewalk. Both locations reviewed December 20, 2026.
        </p>
      </PolicySection>
      <PolicySection title="Footpaths and park trails">
        <p id="walk-footpaths">
          A footpath is not necessarily a sidewalk. In selected areas a nearby path can be
          chosen if mapped ground-level paths share nodes with a sidewalk within 120 m along
          the network. A path between junctions is a separate option on a continuous footway
          up to 120 m long between two mapped pedestrian branches. It may have no mapped sidewalk
          or entrance connection. Neither option verifies the gap to your pin, permission,
          hours, closures or step-free access.
          A plaza path is a separately mapped pedestrian line inside a pedestrian area between
          two pedestrian junctions. It is not a sidewalk or a building entrance.
          Other nearby paths, plaza outlines and doors without a verified link are informational only.
          A shared corner alone is informational. Your original pin stays in place.
          A sidewalk connected to the network by a marked or signalized crossing on the map
          can be offered as an optional point. The target is on the sidewalk,
          not in the crossing. A mapped crossing does not verify access or conditions on site.
          See <a href="/coverage">footpath files</a>, © OpenStreetMap contributors, ODbL 1.0.
        </p>
        <p>
          Park trail context also uses selected U.S. National Park Service pedestrian lines
          from <a href={parks.url}>USGS The National Map, Trails</a> (retrieved {parks.checked.slice(0,10)} UTC).
          Nearby lines may differ. The inventory does not indicate that a trail is open.
          These lines never change a route or designate a building entrance.
        </p>
      </PolicySection>
      <PolicySection title="Nearby paths">
        <p id="pin-references">
          At selected pins, blue dashes show mapped sidewalks and purple dots show footpaths
          from © OpenStreetMap contributors, ODbL 1.0. Pink markers are mapped doors on the
          building containing the pin. A door offset is straight-line distance. A path length
          follows mapped footways from the door to a sidewalk, not from your pin. Steps may
          be nearby. Neither is added to the trip or a guarantee of public access.
          Brown dashes show other mapped paths (which can be shared) from OpenStreetMap or trails from
          {" "}<a href={references.sources.census}>U.S. Census Bureau TIGERweb walkways (S1710)</a>
          {" "}or <a href={references.sources.nps}>National Park Service park trails</a>
          {" "}(retrieved {references.checked.slice(0,10)} UTC). These are partial map
          extracts, not directions. Open status, crossings and access are unverified.
        </p>
        <p>Where no nearby line or door is available, the wider map may show OpenStreetMap
          lines 65 to 120 m away for orientation only. These are never routing targets.
          Distances to map lines are straight-line estimates, not connections.
          Nearby paths never move pins, change walking times or generate extra routing requests.
          No personal locations are sent to either agency.</p>
      </PolicySection>
      <PolicySection title="Pin checks">
        <p>At some starts, an orange outline marks a mapped building between your pin and
          the start of the walk (© OpenStreetMap contributors, ODbL 1.0). A footprint may
          include a roof or passage. It does not prove a blockage, and an unmarked gap
          does not establish access. These gaps are not included in walking times.</p>
        <p id="inspection">
          Blue lines show sidewalk records. Blue shading shows mapped sidewalk areas, not
          walking directions. Purple dots are mapped footpaths and rust marks indicate steps.
          These partial records are for orientation only, not evidence of access, a usable
          entrance or an accessible route. They do not change travel times or move pins.
        </p>
        <p>
          <a href={"/walk-areas/"+inspection.file} download>Inspection data</a> checked {inspection.checked.slice(0,10)} UTC.
          Includes clipped sidewalk inventories from Alaska DOT&amp;PF, Sioux Falls and DC
          (credits and terms below) and the{" "}
          <a href={inspection.stateUrl}>Hawaiʻi DOT 2022 sidewalk inventory</a>,
          Highways Division, Mandli Communications and Hawaiʻi Statewide GIS Program
          {" "}<a href="https://www.arcgis.com/home/item.html?id=64862814fa024a1f9e841c98319ee978">(source terms)</a>.
          Older records may be incomplete or out of date.
        </p>
        <p>Selected fragments were located with{" "}
          <a href="https://docs.overturemaps.org/attribution/">Overture Maps Foundation</a>
          {" "}transportation data (2026-12-16) and clipped from © OpenStreetMap contributors,
          ODbL 1.0. These are not independent confirmations.
          Water checks use <a href={inspection.waterUrl}>U.S. Census Bureau TIGERweb areal hydrography</a>
          {" "}(2026) in selected areas only. Water beneath a bridge can also trigger a check.
          No notice does not mean a route is clear.
        </p>
        <p>Visitor links are matched by place name and location. They are separate from the map
          records and are not confirmation of a specific entrance or current opening hours.</p>
      </PolicySection>
      <PolicySection title="Local sidewalk inventories">
        <p>
          Selected public areas only. These <a href={"/walk-areas/"+local.file} download>local extracts</a>
          {" "}are filtered, reprojected and rounded by Ahhway. Dates below are retrieval dates (UTC),
          not inspections. A pin near a line or inside a mapped area does not verify a door, a
          safe crossing or public access. Optional targets also require a nearby
          <a href={"/walk-areas/"+local.support.file} download> mapped footway</a>
          {" "}(© OpenStreetMap contributors, ODbL 1.0). Unconfirmed links leave pins unchanged.
          These sources receive no pin or route requests from this feature.
        </p>
        <ul>
          {Object.entries(sources).map(([key, source])=>(
            <li id={"walk-"+key} key={key}>
              {source.credit}: <a href={source.link}>{source.title}</a>
              {" · "}{local.areas.find(a=>a.key===key)?.snapshot.slice(0,10)}
              {" · "}<a href={source.terms}>{source.license}</a>
            </li>
          ))}
        </ul>
        <p>
          Data supplied as is, without warranty of accuracy, completeness, currency, fitness
          or availability. Not a survey, legal record or statement of current conditions.
          Use at your own risk. No agency endorses this adaptation or assumes responsibility
          for its use. Source limitations and credits apply to each respective extract.
        </p>
      </PolicySection>
      <PolicySection title="Weather and alerts">
        <p>
          Current conditions, hourly forecasts, and official alerts come from the United
          States National Weather Service. Alerts are presented separately from ordinary
          Comfort recommendations.
        </p>
      </PolicySection>
      <PolicySection title="Coverage geography">
        <p>
          The nationwide coverage catalog uses the United States Census Bureau&apos;s 2025
          state cartographic boundary file. Overture building data is deployed across all 50
          states and D.C.; route-level feature availability and confidence still vary with the
          local source data.
        </p>
      </PolicySection>
      <PolicySection title="Buildings and covered features">
        <p>
          Building data © OpenStreetMap contributors and Overture Maps Foundation.
          {" "}Overture Buildings {release?.release ?? "(release unavailable)"} is licensed under
          the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</a>.
          We select local footprints and use available height information to estimate
          exposure. Missing data does not establish sun, shade or rain protection.
          The 3D map shows a bounded selection of these footprints. Warm gray buildings
          use floor-count estimates, cool gray uses supplied heights. Buildings without
          usable heights are omitted. Shapes and lighting are illustrative, not a
          measurement of shade, entrances or pedestrian access.
        </p>
        <p>
          The <a href="https://docs.overturemaps.org/attribution/#buildings">Overture source list</a>
          {" "}includes Microsoft Global ML Building Footprints, USGS 3DEP, Esri Community
          Maps contributors and Google Open Buildings. See the source list for individual
          credits and licenses, including <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Sources vary by area.
        </p>
      </PolicySection>
      <PolicySection title="Comfort estimates">
        <p>
          {ENGINE_NAME} calculates solar position, building shade, urban wind exposure, rain
          exposure, and heat exposure with deterministic models. These outputs estimate
          relative route conditions and do not certify that a route is safe.
        </p>
      </PolicySection>
      <PolicySection title="Attribution">
        <p>
          Mapbox, OpenStreetMap contributors, Overture Maps, the National Weather Service,
          and the United States Census Bureau retain ownership and attribution rights in
          their respective data and services.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
