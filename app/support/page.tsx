import type { Metadata } from "next";
import Link from "next/link";
import { PolicyPage, PolicySection } from "@/components/PolicyPage";
import { PUBLIC_PRODUCT_NAME } from "@/lib/brand";
import { privacyContact } from "@/lib/health/privacyContact";

export const metadata: Metadata = {
  title: `Support | ${PUBLIC_PRODUCT_NAME}`,
  description: `Get help or report route and place-data issues in ${PUBLIC_PRODUCT_NAME}.`,
};

export default function SupportPage() {
  const contact = privacyContact();
  const supportUrl =
    process.env.NEXT_PUBLIC_SUPPORT_URL?.trim() ||
    "https://github.com/Javvvvvvvvvvvva/ComfortOS/issues/new";

  return (
    <PolicyPage
      eyebrow="Support"
      updated="December 19, 2026"
      title="Report a route or data problem"
      summary="Include the city, approximate area, time, and what looked wrong. Do not send precise home locations, access tokens, or other sensitive information."
    >
      {contact && (
        <PolicySection title="Privacy requests">
          <p>
            Email <a href={`mailto:${contact}`}>{contact}</a> instead of posting a public
            issue. See our <Link href="/privacy">privacy notice</Link> for details.
          </p>
        </PolicySection>
      )}
      <PolicySection title="Public support">
        <p>
          <Link className="policy-contact" href={supportUrl}>
            Open the {PUBLIC_PRODUCT_NAME} support channel
          </Link>
        </p>
      </PolicySection>
      <PolicySection title="Place listing corrections">
        <p>
          {PUBLIC_PRODUCT_NAME} displays temporary Mapbox place-search results. Report an incorrect result
          here and, when appropriate, submit the business correction to the upstream mapping
          provider as well.
        </p>
      </PolicySection>
      <PolicySection title="Weather and urgent conditions">
        <p>
          {PUBLIC_PRODUCT_NAME} support cannot provide emergency or weather-safety assistance. Follow
          official alerts and local emergency services for urgent conditions.
        </p>
      </PolicySection>
    </PolicyPage>
  );
}
