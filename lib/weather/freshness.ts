import type { WeatherBundle, WeatherSnapshot } from "./types";

export const OBSERVATION_TTL_MS = 45 * 60_000;
export const FUTURE_TOLERANCE_MS = 10 * 60_000;
export const FORECAST_TOLERANCE_MS = 90 * 60_000;

export function observationAge(snapshot: WeatherSnapshot | null, now: number) {
  if (!snapshot) return null;
  const elapsed = now - Date.parse(snapshot.timestamp);
  return Number.isFinite(elapsed) && elapsed >= -FUTURE_TOLERANCE_MS
    ? Math.max(0, elapsed / 60_000) : null;
}

export function freshObservation(snapshot: WeatherSnapshot | null, now: number) {
  const age = observationAge(snapshot, now);
  return age !== null && age * 60_000 <= OBSERVATION_TTL_MS;
}

export function displayWeather(bundle: WeatherBundle | null, now: number) {
  const current = bundle && freshObservation(bundle.current, now) ? bundle.current : null;
  const forecast = bundle?.hourlyForecast
    .filter(p => Number.isFinite(p.temperatureC) &&
      Math.abs(Date.parse(p.timestamp) - now) <= FORECAST_TOLERANCE_MS)
    .sort((a, b) => {
      // Prefer the active hourly period, not next hour's predictions near the hour.
      const rank = (timestamp: string) => {
        const elapsed = now - Date.parse(timestamp);
        return elapsed >= 0 && elapsed < 3_600_000 ? 0 : Math.abs(elapsed) + 1;
      };
      return rank(a.timestamp) - rank(b.timestamp);
    })[0];
  const observed = current && Number.isFinite(current.temperatureC) ? current : null;
  return { current: observed, forecast, ageMinutes: observationAge(observed, now) };
}
