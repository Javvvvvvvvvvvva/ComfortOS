import { createConfiguredRoutingProvider } from "@/lib/routing/providers/configuredRoutingProvider";
import { createConfiguredGeocodingProvider } from "@/lib/geocoding/providers/configuredGeocodingProvider";
import { publicMapToken } from "@/lib/map/tilePolicy";
import { privacyContact } from "@/lib/health/privacyContact";

export type ReadinessSubsystem = {
  configured: boolean;
  productionReady: boolean;
  required: boolean;
  mode: string;
};

export type MvpReadiness = {
  status: "ready" | "not-ready";
  checksAreLive: false;
  subsystems: {
    routing: ReadinessSubsystem;
    weather: ReadinessSubsystem;
    buildings: ReadinessSubsystem;
    coveredFeatures: ReadinessSubsystem;
    geocoding: ReadinessSubsystem;
    basemap: ReadinessSubsystem;
    rateLimiting: ReadinessSubsystem;
    legal: ReadinessSubsystem;
    observability: ReadinessSubsystem;
  };
};

export function evaluateMvpReadiness(
  env: NodeJS.ProcessEnv = process.env,
): MvpReadiness {
  const routing = evaluateRouting(env);
  const weatherUserAgent = env.WEATHER_USER_AGENT?.trim() ?? "";
  const weather = {
    configured: weatherUserAgent.length > 0,
    productionReady:
      weatherUserAgent.length > 0 &&
      !/replace-with|example\.com|stage 1/i.test(weatherUserAgent) &&
      /https?:\/\/|[^\s@]+@[^\s@]+\.[^\s@]+/.test(weatherUserAgent),
    required: true,
    mode: "nws",
  };
  const buildingMode = env.BUILDING_PROVIDER ?? "overpass";
  const buildingServiceUrl = env.BUILDING_QUERY_SERVICE_URL ?? "";
  const buildings = {
    configured:
      (buildingMode === "http-overture" || buildingMode === "building-query-service") &&
      isHttpUrl(buildingServiceUrl),
    productionReady:
      (buildingMode === "http-overture" || buildingMode === "building-query-service") &&
      isProductionUrl(buildingServiceUrl) &&
      Boolean(env.BUILDING_QUERY_SERVICE_TOKEN?.trim()),
    required: true,
    mode: buildingMode,
  };
  const requestedCover = env.COVERED_FEATURE_PROVIDER;
  const coveredMode = requestedCover === "covered-query-service" || requestedCover === "static-osm"
    ? requestedCover : "disabled";
  const rainCoverRequired = env.REQUIRE_RAIN_COVER === "true";
  const coveredServiceReady =
    coveredMode === "covered-query-service" &&
    isProductionUrl(env.COVERED_FEATURE_QUERY_SERVICE_URL ?? "") &&
    Boolean(env.COVERED_FEATURE_QUERY_SERVICE_TOKEN?.trim());
  const coveredFeatures = {
    configured:
      (coveredMode === "static-osm" && Boolean(env.COVERED_FEATURE_STATIC_GEOJSON)) ||
      coveredServiceReady,
    productionReady: !rainCoverRequired || coveredServiceReady,
    required: rainCoverRequired,
    mode: coveredMode,
  };
  const geocoding = evaluateGeocoding(env);
  const basemapMode = env.NEXT_PUBLIC_BASEMAP_PROVIDER ?? "osm-community";
  const tileUrl = env.NEXT_PUBLIC_MAP_TILE_URL_TEMPLATE ??
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const managedMapboxReady =
    basemapMode === "mapbox-managed" && Boolean(publicMapToken(env));
  const customBasemapReady =
    basemapMode === "custom" &&
    isProductionUrl(tileUrl) &&
    !/tile\.openstreetmap\.org/i.test(tileUrl);
  const basemap = {
    configured: basemapMode === "mapbox-managed" ? managedMapboxReady : isHttpUrl(tileUrl),
    productionReady: managedMapboxReady || customBasemapReady,
    required: true,
    mode: basemapMode === "mapbox-managed"
      ? managedMapboxReady ? "mapbox-managed" : "browser-token-unverified"
      : /tile\.openstreetmap\.org/i.test(tileUrl)
        ? "public-community"
        : basemapMode,
  };
  const rateLimitProvider = env.DISTRIBUTED_RATE_LIMIT_PROVIDER?.trim() ?? "in-memory";
  const rateLimiting = {
    configured:
      rateLimitProvider === "cloudflare-d1" &&
      Boolean(env.RATE_LIMIT_HASH_SALT?.trim()),
    productionReady:
      rateLimitProvider === "cloudflare-d1" &&
      (env.RATE_LIMIT_HASH_SALT?.trim().length ?? 0) >= 16,
    required: true,
    mode: rateLimitProvider,
  };
  const supportUrl = env.NEXT_PUBLIC_SUPPORT_URL?.trim() ?? "";
  const legalReviewApproved = env.LEGAL_REVIEW_APPROVED === "true";
  const hasInbox = privacyContact(env) !== null;
  const replyVerified = env.PRIVACY_REPLY_VERIFIED === "true";
  const legal = {
    configured: Boolean(supportUrl) && hasInbox && env.LEGAL_REVIEW_APPROVED !== undefined,
    productionReady: hasInbox && replyVerified && isProductionUrl(supportUrl) && legalReviewApproved,
    required: true,
    mode: !legalReviewApproved ? "review-pending" : !hasInbox ? "contact-pending"
      : !replyVerified ? "reply-pending" : "review-approved",
  };
  const observabilityProvider = env.OBSERVABILITY_PROVIDER?.trim() || "console";
  const alertsConfigured = env.OBSERVABILITY_ALERTS_CONFIGURED === "true";
  const observability = {
    configured: observabilityProvider !== "console",
    productionReady: observabilityProvider !== "console" && alertsConfigured,
    required: true,
    mode: observabilityProvider,
  };

  const subsystems = {
    routing,
    weather,
    buildings,
    coveredFeatures,
    geocoding,
    basemap,
    rateLimiting,
    legal,
    observability,
  };
  const ready = Object.values(subsystems).every((subsystem) => subsystem.productionReady);

  return {
    status: ready ? "ready" : "not-ready",
    checksAreLive: false,
    subsystems,
  };
}

function evaluateGeocoding(env: NodeJS.ProcessEnv): ReadinessSubsystem {
  try {
    const configured = createConfiguredGeocodingProvider(env);
    return {
      configured: true,
      productionReady:
        configured.metadata.productionEligible &&
        configured.metadata.mode !== "public-demo",
      required: true,
      mode: configured.mode,
    };
  } catch {
    return {
      configured: false,
      productionReady: false,
      required: true,
      mode: env.GEOCODING_PROVIDER ?? "unconfigured",
    };
  }
}

function evaluateRouting(env: NodeJS.ProcessEnv): ReadinessSubsystem {
  try {
    const configured = createConfiguredRoutingProvider(env);
    return {
      configured: true,
      productionReady:
        configured.metadata.productionEligible &&
        configured.metadata.mode !== "public-demo",
      required: true,
      mode: configured.mode,
    };
  } catch {
    return {
      configured: false,
      productionReady: false,
      required: true,
      mode: env.ROUTING_PROVIDER ?? "unconfigured",
    };
  }
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function isProductionUrl(value: string) {
  if (!isHttpUrl(value)) return false;
  const { hostname, protocol, username, password } = new URL(value);
  return protocol === "https:" && !username && !password &&
    !/^(?:localhost\.?|127\..*|0\.0\.0\.0|\[::1\])$/i.test(hostname);
}
