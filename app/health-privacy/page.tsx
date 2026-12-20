import { PolicyPage, PolicySection } from "@/components/PolicyPage";
import { privacyContact } from "@/lib/health/privacyContact";

export const metadata = { title: "Consumer health data privacy | Ahhway" };

export default function HealthPrivacyPage() {
  const contact = privacyContact();
  return (
    <PolicyPage
      eyebrow="Ahhway"
      updated="December 19, 2026"
      title="Consumer health data privacy"
      summary="A search for a clinic or a route to a pharmacy could reveal that you are seeking care. A nearby public intersection can be a more private destination."
    >
      <PolicySection title="What a trip can reveal">
        <p>
          We process what you type as you search, places you select, street map areas,
          trip points, request times and an optional precise device location. These come
          from you, your browser and mapping providers. We use them to show the map,
          find places, plan walks and compare estimated outdoor conditions. We do not
          build medical profiles, track visits to health facilities or sell this data.
        </p>
      </PolicySection>
      <PolicySection title="Who receives information">
        <p>
          Mapbox receives search text, map areas and points for mapping, search and routes.
          In 3D mode our building service can also receive the approximate map area.
          {process.env.WALK_AREA_LOOKUP === "approved" && <>If you choose a nearby sidewalk check,
            Dresel Systems in Germany receives a grid area that could reveal a neighborhood
            and logs it for 14 days. This is optional. </>}
          The National Weather Service receives a rounded point. Our building service
          receives route areas. Hosting and network providers process requests and
          network information. We do not share this information with corporate affiliates
          or advertisers. We keep no trip history in an account.
        </p>
        <p>
          Do not include medical records in an inquiry. Porkbun forwards email to the
          individual operator’s Gmail inbox. The operator deletes inquiries and attachments
          within 30 days after resolution unless retention is legally required.
        </p>
      </PolicySection>
      <PolicySection title="Your choices and rights">
        <p>
          Reset clears the trip on this device. You can turn off location in browser
          settings. To confirm processing, request access or deletion, ask who received
          data, withdraw consent for collection or sharing, or appeal a refusal,{" "}
          {contact ? <>email <a href={`mailto:${contact}`}>{contact}</a></>
            : <>use our <a href="/support">support page</a> to ask for a private channel</>}.
          No account is needed. We may request limited information to verify a request.
          Replies come from a personal Gmail address. To appeal, identify the decision
          and ask us to review it. Do not post private information publicly.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
