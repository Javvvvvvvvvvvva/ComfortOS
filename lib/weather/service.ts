import type { Coordinate } from "@/lib/geo/types";
import { assertValidCoordinate } from "@/lib/geo/validation";
import { weatherBundleMatchesCoordinate } from "@/lib/weather/location";
import { freshObservation, observationAge, OBSERVATION_TTL_MS, FORECAST_TOLERANCE_MS } from "./freshness";
import { WEATHER_NORMALIZATION_VERSION } from "@/lib/comfort/modelVersion";
import type {
  WeatherBundle,
  WeatherDataQuality,
  WeatherForecastPoint,
  WeatherProvider,
} from "@/lib/weather/types";

export class WeatherService {
  private readonly cache = new Map<string, { expiresAt: number; value: Omit<WeatherBundle, "coordinate"> }>();

  constructor(
    private readonly provider: WeatherProvider,
    private readonly ttlMs = 5 * 60 * 1000,
  ) {}

  async getWeatherBundle(coordinate: Coordinate): Promise<WeatherBundle> {
    assertValidCoordinate(coordinate, "Weather coordinate");

    // Match NWS query precision. Shared observations and station distances must
    // not contain the first caller's exact location.
    const point = {
      latitude: Number(coordinate.latitude.toFixed(4)),
      longitude: Number(coordinate.longitude.toFixed(4)),
    };
    const key = `${point.latitude},${point.longitude}`;
    const now = Date.now();
    for (const [id, item] of this.cache) {
      if (item.expiresAt <= now) this.cache.delete(id);
    }
    const cached = this.cache.get(key);
    if (cached) {
      const { current, quality } = cached.value;
      const cachedAge = quality?.currentObservationAgeMinutes;
      const age = observationAge(current, now) ?? (cachedAge == null ? null :
        cachedAge + (now - Date.parse(cached.value.updatedAt)) / 60_000);
      return {
        ...cached.value,
        coordinate: { ...coordinate },
        current: current && freshObservation(current, now) ? { ...current, observationAgeMinutes: age } : null,
        quality: quality && { ...quality, currentObservationAgeMinutes: age,
          currentObservationFresh: freshObservation(current, now) },
      };
    }

    const [currentResult, forecastResult, alertResult] = await Promise.allSettled([
      this.provider.getCurrentWeather(point),
      this.provider.getHourlyForecast(point),
      this.provider.getActiveAlerts(point),
    ]);

    if (currentResult.status === "rejected" && forecastResult.status === "rejected") {
      throw currentResult.reason instanceof Error
        ? currentResult.reason
        : new Error("Live conditions unavailable.");
    }

    const received = Date.now();
    const observed = currentResult.status === "fulfilled" ? currentResult.value : null;
    const age = observationAge(observed, received);
    const current = observed && freshObservation(observed, received)
      ? { ...observed, observationAgeMinutes: age } : null;
    const forecast = forecastResult.status === "fulfilled"
      ? forecastResult.value.filter(point => Date.parse(point.timestamp) >= received - FORECAST_TOLERANCE_MS)
      : [];
    const alertsAvailable = alertResult.status === "fulfilled";
    const bundle: Omit<WeatherBundle, "coordinate"> = {
      normalizationVersion: WEATHER_NORMALIZATION_VERSION,
      current,
      hourlyForecast: forecast,
      alerts: alertResult.status === "fulfilled" ? alertResult.value : [],
      source: "National Weather Service",
      updatedAt: new Date().toISOString(),
      quality: summarizeWeatherDataQuality(observed, forecast, received, alertsAvailable),
    };

    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value!);
    const retryMs = !current || !Number.isFinite(current.temperatureC) ||
      !alertsAvailable || !forecast.length ? 60_000 : this.ttlMs;
    const expiresAt = Math.min(received + this.ttlMs, received + retryMs,
      current ? Date.parse(current.timestamp) + OBSERVATION_TTL_MS : Infinity);
    this.cache.set(key, { expiresAt, value: bundle });
    return { ...bundle, coordinate: { ...coordinate } };
  }
}

export async function resolveCoordinateScopedWeather(
  weatherService: Pick<WeatherService, "getWeatherBundle">,
  coordinate: Coordinate,
  suppliedBundle?: WeatherBundle,
): Promise<{
  bundle: WeatherBundle;
  source: "request-bundle" | "provider-fetch";
  suppliedBundleAccepted: boolean;
}> {
  assertValidCoordinate(coordinate, "Weather coordinate");
  if (
    suppliedBundle &&
    weatherBundleMatchesCoordinate(suppliedBundle.coordinate, coordinate)
  ) {
    return {
      bundle: suppliedBundle,
      source: "request-bundle",
      suppliedBundleAccepted: true,
    };
  }
  return {
    bundle: await weatherService.getWeatherBundle(coordinate),
    source: "provider-fetch",
    suppliedBundleAccepted: false,
  };
}

function summarizeWeatherDataQuality(
  current: WeatherBundle["current"],
  forecast: WeatherForecastPoint[],
  now: number,
  alertsAvailable: boolean,
): WeatherDataQuality {
  return {
    alertsAvailable,
    currentObservationAgeMinutes: observationAge(current, now),
    currentObservationFresh: freshObservation(current, now),
    currentObservationStationDistanceMeters:
      current?.observationStationDistanceMeters ?? null,
    forecastPointCount: forecast.length,
    humidityCoverage: coverage(forecast, (point) => point.relativeHumidity),
    cloudCoverCoverage: coverage(forecast, (point) => point.cloudCover),
    windCoverage: coverage(forecast, (point) => point.windSpeedMps),
    snowfallCoverage: coverage(forecast, (point) => point.snowfallMmPerHour),
    iceAccumulationCoverage: coverage(
      forecast,
      (point) => point.iceAccumulationMmPerHour,
    ),
  };
}

function coverage(
  points: WeatherForecastPoint[],
  selector: (point: WeatherForecastPoint) => number | null | undefined,
) {
  if (points.length === 0) return 0;
  return (
    points.filter((point) => {
      const value = selector(point);
      return typeof value === "number" && Number.isFinite(value);
    }).length / points.length
  );
}
