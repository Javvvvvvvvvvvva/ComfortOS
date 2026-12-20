import assert from "node:assert/strict";
import test from "node:test";
import type { BuildingProvider } from "@/lib/environment/buildings/types";
import { ShadeAnalysisService } from "@/lib/environment/shade/service";
import { WindAnalysisService } from "@/lib/environment/wind/windService";
import type { Coordinate } from "@/lib/geo/types";
import type { RouteResult } from "@/lib/routing/types";
import type { WeatherBundle } from "@/lib/weather/types";
import { deriveRegionCapabilities } from "@/lib/regions/capabilities";
import { evaluateMvpReadiness } from "@/lib/health/readiness";
import { sanitizeServerLogFields } from "@/lib/observability/serverLog";
import { enforceServerWeatherForPublicRequest } from "@/lib/comfort-routing/publicRequest";

const ORIGIN: Coordinate = { latitude: 44.9778, longitude: -93.265 };
const ROUTE: RouteResult = {
  geometry: {
    type: "LineString",
    coordinates: [
      [ORIGIN.longitude, ORIGIN.latitude],
      [ORIGIN.longitude + 0.001, ORIGIN.latitude],
    ],
  },
  distanceMeters: 80,
  durationSeconds: 60,
};
const BUILDINGS: BuildingProvider = {
  async getBuildings() {
    return [];
  },
};
const WEATHER: WeatherBundle = {
  coordinate: ORIGIN,
  current: null,
  hourlyForecast: [
    {
      timestamp: "2026-08-08T18:00:00.000Z",
      windSpeedMps: 4,
      windDirectionDeg: 270,
    },
  ],
  alerts: [],
  source: "fixture",
  updatedAt: "2026-08-08T18:00:00.000Z",
};

test("shade analysis omits debug collections when production comparison disables them", async () => {
  const service = new ShadeAnalysisService(BUILDINGS, 0);
  const result = await service.analyzeRouteShade({
    route: ROUTE,
    departureTime: "2026-08-08T18:00:00.000Z",
    includeDebug: false,
  });

  assert.equal(result.debug, undefined);
  assert.ok(result.segments.length > 0);
});

test("wind analysis omits debug collections when production comparison disables them", async () => {
  const service = new WindAnalysisService(BUILDINGS, undefined, undefined, 0);
  const result = await service.analyzeRouteWind({
    route: ROUTE,
    departureTime: "2026-08-08T18:00:00.000Z",
    weatherBundle: WEATHER,
    includeDebug: false,
  });

  assert.equal(result.debug, undefined);
  assert.ok(result.segments.length > 0);
});

test("standalone environmental analysis retains debug collections by default", async () => {
  const shadeService = new ShadeAnalysisService(BUILDINGS, 0);
  const windService = new WindAnalysisService(BUILDINGS, undefined, undefined, 0);
  const [shade, wind] = await Promise.all([
    shadeService.analyzeRouteShade({
      route: ROUTE,
      departureTime: "2026-08-08T18:00:00.000Z",
    }),
    windService.analyzeRouteWind({
      route: ROUTE,
      departureTime: "2026-08-08T18:00:00.000Z",
      weatherBundle: WEATHER,
    }),
  ]);

  assert.ok(shade.debug);
  assert.ok(wind.debug);
});

test("region capabilities distinguish unsupported, partial, and ready inputs", () => {
  const capabilities = deriveRegionCapabilities({
    routingReady: true,
    weatherAvailable: true,
    buildingsAvailable: false,
    analyzedCandidateCount: 3,
    shadeAvailableCount: 0,
    windAvailableCount: 0,
    rainAvailableCount: 3,
    rainCoverProviderAvailable: true,
    rainCoverConsumerEligible: false,
    snowAvailableCount: 0,
    snowConsumerEligible: false,
    heatAvailableCount: 2,
    heatConsumerEligible: false,
  });

  assert.equal(capabilities.routing, "ready");
  assert.equal(capabilities.buildings, "unavailable");
  assert.equal(capabilities.rainCover, "partial");
  assert.equal(capabilities.heat, "partial");
});

test("structured server logs drop secrets and precise location fields", () => {
  const sanitized = sanitizeServerLogFields({
    requestId: "request-1",
    provider: "managed",
    accessToken: "do-not-log",
    latitude: 44.9,
    destination: "do-not-log",
  });

  assert.deepEqual(sanitized, {
    requestId: "request-1",
    provider: "managed",
  });
});

test("public route comparison enforces server weather at route origin", () => {
  const untrustedWeather: WeatherBundle = {
    ...WEATHER,
    coordinate: { latitude: 33.4484, longitude: -112.074 },
  };
  const request = enforceServerWeatherForPublicRequest({
    origin: ORIGIN,
    destination: { latitude: 44.9815, longitude: -93.2512 },
    departureTime: "2026-08-08T18:00:00.000Z",
    weatherCoordinate: untrustedWeather.coordinate,
    weatherBundle: untrustedWeather,
  });

  assert.deepEqual(request.weatherCoordinate, ORIGIN);
  assert.equal(request.weatherBundle, undefined);
});

test("public comparison cannot expand the app's provider budget or override ranking", () => {
  const input = {
    origin: ORIGIN, destination: { latitude: 44.9815, longitude: -93.2512 },
    departureTime: "2026-08-08T18:00:00.000Z",
    generationPolicy: { maxCandidateAttempts: 30, maxConcurrentCandidateRequests: 20,
      maxEnvironmentAnalyzedCandidates: 40, offsetDistancesMeters: [1,2,3] },
    policy: { maxExtraDurationSeconds: 2000 },
  };
  const result = enforceServerWeatherForPublicRequest(input);
  assert.deepEqual(result.generationPolicy, {
    maxCandidateAttempts: 4, maxConcurrentCandidateRequests: 3,
    maxEnvironmentAnalyzedCandidates: 5, adaptiveAttempts: false,
  });
  assert.equal(result.policy, undefined);
  const low = enforceServerWeatherForPublicRequest({ ...input, generationMode: "provider-only",
    generationPolicy: { maxCandidateAttempts: 0, maxConcurrentCandidateRequests: 1 } });
  assert.equal(low.generationPolicy?.maxCandidateAttempts, 0);
  assert.equal(low.generationPolicy?.maxConcurrentCandidateRequests, 1);
  assert.equal(low.generationMode, "provider-only");
});

test("readiness reports public demos and local stores as not production ready", () => {
  const readiness = evaluateMvpReadiness({
    NODE_ENV: "development",
    ROUTING_PROVIDER: "mapbox-managed",
    MAPBOX_ACCESS_TOKEN: "pk.test.token",
    WEATHER_USER_AGENT: "ComfortOS Stage 1 (contact: replace-with-project-contact)",
    BUILDING_PROVIDER: "http-overture",
    BUILDING_QUERY_SERVICE_URL: "http://127.0.0.1:8787",
    GEOCODING_BASE_URL: "https://photon.komoot.io",
    NEXT_PUBLIC_MAP_TILE_URL_TEMPLATE: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  });

  assert.equal(readiness.status, "not-ready");
  assert.equal(readiness.subsystems.routing.productionReady, true);
  assert.equal(readiness.subsystems.buildings.productionReady, false);
  assert.equal(readiness.subsystems.geocoding.productionReady, false);
  assert.equal(readiness.subsystems.basemap.productionReady, false);
});

test("readiness accepts configured managed POI geocoding", () => {
  const readiness = evaluateMvpReadiness({
    NODE_ENV: "test",
    GEOCODING_PROVIDER: "mapbox-managed",
    MAPBOX_ACCESS_TOKEN: "pk.test.mapbox-token",
  });

  assert.equal(readiness.subsystems.geocoding.configured, true);
  assert.equal(readiness.subsystems.geocoding.productionReady, true);
  assert.equal(readiness.subsystems.geocoding.mode, "mapbox-managed");
});

test("readiness accepts a managed Phoenix-primary provider set without rain-cover claims", () => {
  const readiness = evaluateMvpReadiness({
    NODE_ENV: "production",
    ROUTING_PROVIDER: "mapbox-managed",
    GEOCODING_PROVIDER: "mapbox-managed",
    MAPBOX_ACCESS_TOKEN: "pk.test.mapbox-token",
    NEXT_PUBLIC_BASEMAP_PROVIDER: "mapbox-managed",
    MAPBOX_BROWSER_TILES_VERIFIED: "true",
    MAPBOX_BROWSER_TILE_TOKEN: "pk.test.public-only",
    WEATHER_USER_AGENT: "ComfortOS/1.0 (https://github.com/Javvvvvvvvvvvva/ComfortOS)",
    BUILDING_PROVIDER: "building-query-service",
    BUILDING_QUERY_SERVICE_URL: "https://environment.example.com",
    BUILDING_QUERY_SERVICE_TOKEN: "private-service-token",
    REQUIRE_RAIN_COVER: "false",
    COVERED_FEATURE_PROVIDER: "disabled",
    NEXT_PUBLIC_SUPPORT_URL: "https://github.com/Javvvvvvvvvvvva/ComfortOS/issues",
    DISTRIBUTED_RATE_LIMIT_PROVIDER: "cloudflare-d1",
    RATE_LIMIT_HASH_SALT: "test-only-hash-salt",
    LEGAL_REVIEW_APPROVED: "true",
    PRIVACY_INBOX_VERIFIED: "true",
    PRIVACY_REPLY_VERIFIED: "true",
    OBSERVABILITY_PROVIDER: "cloudflare",
    OBSERVABILITY_ALERTS_CONFIGURED: "true",
  });

  assert.equal(readiness.status, "ready");
  assert.equal(readiness.subsystems.coveredFeatures.required, false);
  assert.equal(readiness.subsystems.coveredFeatures.productionReady, true);
  assert.equal(readiness.subsystems.basemap.mode, "mapbox-managed");
});

test("readiness requires the HTTP covered-feature service when rain cover is claimed", () => {
  const readiness = evaluateMvpReadiness({
    NODE_ENV: "test",
    REQUIRE_RAIN_COVER: "true",
    COVERED_FEATURE_PROVIDER: "disabled",
  });

  assert.equal(readiness.subsystems.coveredFeatures.required, true);
  assert.equal(readiness.subsystems.coveredFeatures.productionReady, false);
});
