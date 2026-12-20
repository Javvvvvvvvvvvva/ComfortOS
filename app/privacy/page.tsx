import type { Metadata } from "next";
import Link from "next/link";
import { PolicyPage, PolicySection } from "@/components/PolicyPage";
import { PUBLIC_PRODUCT_NAME } from "@/lib/brand";
import { privacyContact } from "@/lib/health/privacyContact";

export const metadata: Metadata = {
  title: `Privacy | ${PUBLIC_PRODUCT_NAME}`,
  description: `How ${PUBLIC_PRODUCT_NAME} handles location, search, route, and weather data.`,
};

export default function PrivacyPage() {
  const contact = privacyContact();
  return (
    <PolicyPage
      eyebrow="Privacy notice"
      updated="December 20, 2026"
      title="Location and map privacy"
      summary={`${PUBLIC_PRODUCT_NAME} is an independently operated, free walking planner without advertising. Viewing the map makes network requests even if you never share your GPS position.`}
    >
      <PolicySection title="Information used">
        <p>
          When you search or calculate a route, {PUBLIC_PRODUCT_NAME} processes search text, selected
          places, map positions, route endpoints, and the time of the request. A one-time
          device location is optional. We ask before requesting a position from your browser,
          even if you previously granted permission. We do not track you in the background.
          Search terms or a destination can reveal sensitive information. See our{" "}
          <Link href="/health-privacy">consumer health data privacy policy</Link>.
        </p>
      </PolicySection>
      <PolicySection title="Where requests go">
        <p>Walking points are matched on your device. Regional files are requested from
          our site by state, including mapped footpaths. Selected areas can also load shared sidewalk and footway files.
          Some areas also use a shared map file for sidewalk, step and water checks.
          File URLs contain no pin or search term. No request goes to a city or state GIS service.
          Optional venue meeting points are matched locally. If selected, that point replaces
          your start for weather and walking requests.
          Optional visitor links open external websites only when selected. Those sites receive
          your browser request, including your IP address, but not your pins or search text from us.</p>
        {process.env.WALK_AREA_LOOKUP === "approved" && <p>
          If you opt into a nearby
          sidewalk check outside those files, our server sends a map area around a grid cell
          (0.005 degrees) to <a href="https://ovp.dresel.systems/faq.html">Dresel Systems</a> in Germany.
          The area may reveal your neighborhood. Dresel logs the query area, time and server IP
          for 14 days. The lookup does not include your name, exact pin or search text. We cache public
          map data for up to one hour. Skip the check to use regular routing.
        </p>}
        <p>
          Mapbox receives search text, a session identifier and an optional search area
          rounded to two decimal places through our server. Selecting a pin sends a point
          to Mapbox for a place name. Using the device location button does not request a
          street address. Route requests include precise trip points and may
          include additional waypoints. Your browser requests street tiles from Mapbox
          directly. This reveals network information, including your IP address, and the map
          area in view. Mapbox collects and uses data under its{" "}
          <a href="https://www.mapbox.com/legal/product-terms">Product Terms</a>,{" "}
          <a href="https://www.mapbox.com/legal/dpa">Data Processing Addendum</a> and{" "}
          <a href="https://www.mapbox.com/legal/privacy">Privacy Policy</a>.
        </p>
        <p>
          The National Weather Service receives a coordinate rounded to four decimal
          places, which can still identify a small area. Weather refreshes for the selected
          start while the planner is visible. It does not request your device position again.
          Reset stops these updates. Our building data
          service receives queries covering the route area. With 3D on, our server may
          also request a coarse grid around the visible map center. This can still reveal
          an area you are viewing. 2D stops new 3D requests. Hosting and network providers
          may process IP addresses, request URLs, times and browser information.
        </p>
      </PolicySection>
      <PolicySection title="Storage and logs">
        <p>
          We do not maintain user accounts, saved routes, search history or location profiles.
          Current route state stays in device or browser memory for the active session.
          Weather and station lookups are reused for up to five minutes by rounded area.
          Each in-memory cache holds up to 128 areas and prunes expired entries on
          subsequent requests. The shared forecast does not keep your exact input point.
          Our private diagnostic log holds up to 128 recent service events. It records
          a random request reference, service, time, response status, duration, counts,
          availability flags and failure categories. New events replace older ones.
          It does not store IP addresses, search text, coordinates, or route geometry.
          We do not sell personal information or use it for advertising.
          To limit abusive request volume, the service stores a short-lived counter keyed by
          a salted one-way hash of the network address supplied by its hosting provider. The
          application does not store the raw address in that counter, and expired windows are
          periodically deleted.
        </p>
      </PolicySection>
      <PolicySection title="Provider retention">
        <p>
          External providers process data under their own terms and retention policies.
          {PUBLIC_PRODUCT_NAME} does not use temporary Mapbox Search Box results to build a permanent
          places database.
        </p>
      </PolicySection>
      <PolicySection title="Your choices">
        <p>
          You can deny location permission and select both route points through search or the
          map. To withdraw location permission, turn it off in your browser or device
          settings. Reset clears the current trip, search and location from this view.
          It cannot recall data already sent to providers. You can still plan a trip
          without sharing your device location.
        </p>
      </PolicySection>
      <PolicySection title="Questions and requests">
        <p>
          {contact ? <>Email the Ahhway operator at <a href={`mailto:${contact}`}>{contact}</a>{" "}
            to ask about your data, request access, correction or deletion, or appeal
            a decision. You can also ask to withdraw consent. Include only the
            information needed to identify your request. We may ask for limited verification before taking action.</>
            : <>Use <Link href="/support">support</Link> only for general questions.</>}{" "}
          Public issues are visible to others. Do not post personal details, addresses,
          routes, contact information or screenshots there.
        </p>
        {contact && (
          <p>
            Porkbun forwards incoming messages to the operator’s Gmail inbox. Your email
            address, message and attachments are processed to handle your request.
            The individual operator replies from a personal Gmail address.
            The operator deletes inquiry emails and attachments within 30 days after
            resolving the request unless retention is legally required. This timeline does
            not control external providers’ backups or security logs. Do not send passwords, identity
            documents or a precise location.
          </p>
        )}
      </PolicySection>
    </PolicyPage>
  );
}
